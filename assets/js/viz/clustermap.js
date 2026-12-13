// The cluster map: an isometric, animated picture of the simulated cluster. Nodes are platforms,
// pods are cubes coloured by status, the control plane sits at the back, Services and Ingresses
// float in front and glowing links show who talks to whom. update(state, changes) re-renders and
// replays the changes (who created, scheduled, started or deleted what, and where requests went).
import { h, scaled } from '../dom.js';

// ---------- SVG and isometric helpers ----------
const NS = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs = {}, ...kids) => {
  const el = document.createElementNS(NS, tag);
  Object.entries(attrs).forEach(([k, v]) => { if (v != null && v !== false) el.setAttribute(k, v); });
  kids.flat().forEach((k) => k != null && el.append(typeof k === 'string' ? document.createTextNode(k) : k));
  return el;
};
const UNIT = 26; // px per world unit
const C30 = Math.cos(Math.PI / 6);
const iso = (x, y, z = 0) => [(x - y) * C30 * UNIT, ((x + y) * 0.5 - z) * UNIT];
const pts = (list) => list.map(([x, y, z]) => iso(x, y, z).map((n) => n.toFixed(1)).join(',')).join(' ');

/** An isometric box at the origin: top, front-left and front-right faces. */
const box = (w, d, hgt, cls) => svg('g', { class: cls },
  svg('polygon', { class: 'f-left', points: pts([[0, d, 0], [w, d, 0], [w, d, hgt], [0, d, hgt]]) }),
  svg('polygon', { class: 'f-right', points: pts([[w, 0, 0], [w, d, 0], [w, d, hgt], [w, 0, hgt]]) }),
  svg('polygon', { class: 'f-top', points: pts([[0, 0, hgt], [w, 0, hgt], [w, d, hgt], [0, d, hgt]]) }));

const place = (el, x, y, z = 0) => { const [sx, sy] = iso(x, y, z); el.style.transform = `translate(${sx}px, ${sy}px)`; el.dataset.sx = sx; el.dataset.sy = sy; return el; };
const xy = (el) => [Number(el.dataset.sx), Number(el.dataset.sy)];

// ---------- layout constants ----------
const POD = 1.05; // pod slot
const CUBE = 0.7;
const COLS = 4;
const PAD = 0.45;
const PLATFORM_H = 0.32;
const NODE_GAP = 1.6;
const SYSTEM_NS = new Set(['kube-system', 'kube-public', 'kube-node-lease', 'ingress-nginx', 'local-path-storage']);
const APP_COLORS = ['#326ce5', '#e5732f', '#8b5cf6', '#0ea5a4', '#d946ef', '#ca8a04', '#2563eb', '#16a34a'];

const statusClass = (p) => {
  if (p.terminating) return 'terminating';
  if (p.status === 'Completed') return 'done';
  if (/BackOff|Err|Error|OOMKilled|ConfigError|Failed|Evicted/.test(p.status)) return 'crash';
  if (p.status === 'Running') return p.ready ? 'ready' : 'running';
  if (p.status === 'Pending' || !p.node) return 'pending';
  return 'creating';
};

const hashColor = (name, palette) => {
  let x = 0;
  for (const ch of String(name)) x = (x * 31 + ch.charCodeAt(0)) >>> 0;
  return palette[x % palette.length];
};

// ---------- the map ----------
/**
 * opts: { height, compact, onPick(kind, name, ns) }
 * Returns { el, update(state, changes), highlight(pred), clear() }.
 */
export const createClusterMap = ({ height = 420, compact = false, onPick = null } = {}) => {
  let showSystem = false, showNames = !compact, state = null, view = null, fitted = false, playing = Promise.resolve();
  const pods = new Map(); // key → { g, data }
  const appColor = new Map();

  // DOM
  const root = svg('svg', { class: 'cm-svg', role: 'img', 'aria-label': 'Live map of the cluster' });
  const defs = svg('defs', {},
    svg('filter', { id: 'cm-glow', x: '-50%', y: '-50%', width: '200%', height: '200%' }, svg('feGaussianBlur', { stdDeviation: 3, result: 'b' }), svg('feMerge', {}, svg('feMergeNode', { in: 'b' }), svg('feMergeNode', { in: 'SourceGraphic' }))),
    svg('pattern', { id: 'cm-hatch', width: 8, height: 8, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' }, svg('rect', { width: 8, height: 8, fill: '#fff7e6' }), svg('line', { x1: 0, y1: 0, x2: 0, y2: 8, stroke: '#f0b35b', 'stroke-width': 3 })),
    svg('marker', { id: 'cm-arrow', viewBox: '0 0 10 10', refX: 8, refY: 5, markerWidth: 6, markerHeight: 6, orient: 'auto-start-reverse' }, svg('path', { d: 'M0,0 L10,5 L0,10 z', class: 'cm-arrowhead' })));
  const layers = Object.fromEntries(['ground', 'platforms', 'wires', 'links', 'pods', 'badges', 'fx'].map((n) => [n, svg('g', { class: `cm-${n}` })]));
  root.append(defs, ...Object.values(layers));

  const tooltip = h('div', { class: 'cm-tip', hidden: true });
  const legend = h('div', { class: 'cm-legend' });
  const caption = h('div', { class: 'cm-caption', 'aria-live': 'polite' });
  const btn = (label, title, fn) => h('button', { type: 'button', class: 'cm-btn', title, 'aria-label': title, onclick: fn }, label);
  const sysBtn = btn('◎', 'Show system pods', () => { showSystem = !showSystem; sysBtn.classList.toggle('on', showSystem); fitted = false; render(state); });
  const namesBtn = btn('Aa', 'Show pod names', () => { showNames = !showNames; namesBtn.classList.toggle('on', showNames); render(state); });
  namesBtn.classList.toggle('on', showNames);
  const stage = h('div', { class: 'cm-stage', style: { height: `${height}px` } }, root, tooltip);
  const el = h('div', { class: `cm ${compact ? 'compact' : ''}` },
    h('div', { class: 'cm-bar' },
      h('span', { class: 'cm-title' }, '🗺 Live cluster map'),
      legend,
      h('span', { class: 'cm-spacer' }),
      sysBtn, namesBtn,
      btn('−', 'Zoom out', () => zoom(1.25)), btn('+', 'Zoom in', () => zoom(0.8)), btn('⤢', 'Fit to screen', () => fit()),
      btn('⛶', 'Full screen', () => (document.fullscreenElement ? document.exitFullscreen() : el.requestFullscreen?.()))),
    stage, caption);

  // ---------- camera: pan and zoom ----------
  const setView = (v) => { view = v; root.setAttribute('viewBox', `${v.x} ${v.y} ${v.w} ${v.h}`); };
  const fit = () => {
    const b = layers.platforms.getBBox ? unionBox() : null;
    if (!b || !b.width) return;
    const pad = 30;
    const aspect = stage.clientWidth / Math.max(1, stage.clientHeight) || 2;
    let w = b.width + pad * 2, hh = b.height + pad * 2;
    if (w / hh > aspect) hh = w / aspect; else w = hh * aspect;
    setView({ x: b.x + b.width / 2 - w / 2, y: b.y + b.height / 2 - hh / 2, w, h: hh });
    fitted = true;
  };
  const unionBox = () => {
    const boxes = [layers.platforms, layers.pods, layers.badges].map((g) => g.getBBox()).filter((b) => b.width);
    if (!boxes.length) return null;
    const x = Math.min(...boxes.map((b) => b.x)), y = Math.min(...boxes.map((b) => b.y));
    return { x, y, width: Math.max(...boxes.map((b) => b.x + b.width)) - x, height: Math.max(...boxes.map((b) => b.y + b.height)) - y };
  };
  const zoom = (f) => { if (!view) return; const cx = view.x + view.w / 2, cy = view.y + view.h / 2; setView({ x: cx - (view.w * f) / 2, y: cy - (view.h * f) / 2, w: view.w * f, h: view.h * f }); };
  let drag = null;
  root.addEventListener('pointerdown', (e) => { if (e.target.closest('.cm-pod, .cm-badge')) return; drag = { x: e.clientX, y: e.clientY, v: { ...view } }; root.setPointerCapture(e.pointerId); root.classList.add('grabbing'); });
  root.addEventListener('pointermove', (e) => {
    if (!drag || !view) return;
    const k = view.w / stage.clientWidth;
    setView({ ...drag.v, x: drag.v.x - (e.clientX - drag.x) * k, y: drag.v.y - (e.clientY - drag.y) * k });
  });
  root.addEventListener('pointerup', () => { drag = null; root.classList.remove('grabbing'); });
  root.addEventListener('wheel', (e) => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); zoom(e.deltaY > 0 ? 1.1 : 0.9); }, { passive: false });
  if (typeof ResizeObserver === 'function') new ResizeObserver(() => fitted && fit()).observe(stage);

  // ---------- tooltips and picking ----------
  const showTip = (e, html) => {
    tooltip.innerHTML = html;
    tooltip.hidden = false;
    const r = stage.getBoundingClientRect();
    tooltip.style.left = `${Math.min(r.width - 220, Math.max(4, e.clientX - r.left + 12))}px`;
    tooltip.style.top = `${Math.max(4, e.clientY - r.top + 12)}px`;
  };
  const hideTip = () => { tooltip.hidden = true; };
  const interactive = (g, tip, pick) => {
    g.addEventListener('pointerenter', (e) => showTip(e, tip()));
    g.addEventListener('pointermove', (e) => showTip(e, tip()));
    g.addEventListener('pointerleave', hideTip);
    if (pick) { g.addEventListener('click', pick); g.setAttribute('tabindex', '0'); g.addEventListener('keydown', (e) => { if (e.key === 'Enter') pick(); }); }
  };

  // ---------- layout ----------
  const visiblePods = (S) => S.pods.filter((p) => showSystem || !SYSTEM_NS.has(p.ns));
  const layout = (S, hold = new Set()) => {
    const nodes = S.nodes.map((n) => ({ ...n, pods: visiblePods(S).filter((p) => p.node === n.name && !hold.has(`${p.ns}/${p.name}`)) }));
    const workers = nodes.filter((n) => !n.controlPlane);
    const cpNode = nodes.find((n) => n.controlPlane);
    let t = 0;
    workers.forEach((n, i) => {
      n.w = COLS * POD + PAD * 2;
      n.d = Math.max(2, Math.ceil(Math.max(1, n.pods.length) / COLS)) * POD + PAD * 2;
      if (i) t += (workers[i - 1].w + n.d + NODE_GAP * 2) / 2;
      n.x = t; n.y = -t;
    });
    // The control plane sits behind the middle of the worker row.
    const mid = workers.length ? (workers[0].x + workers.at(-1).x) / 2 : 0;
    const cp = { w: 6.6, d: 7.6 };
    const k = (cp.w + cp.d + 4) / 2;
    Object.assign(cp, { x: mid - k + 1.5, y: -mid - k + 1.5, node: cpNode, pods: cpNode ? cpNode.pods : [] });
    const pending = visiblePods(S).filter((p) => !p.node || hold.has(`${p.ns}/${p.name}`));
    return { workers, cp, pending };
  };

  // ---------- rendering ----------
  const comps = {}; // control-plane parts: api, etcd, sched, cm, kubectl
  const nodeEls = new Map();

  const drawControlPlane = (cp) => {
    const g = svg('g', { class: 'cm-cp' });
    place(g, cp.x, cp.y);
    g.append(box(cp.w, cp.d, PLATFORM_H, 'cm-platform cp'));
    const label = svg('text', { class: 'cm-plabel', x: iso(0, cp.d, 0)[0] + 2, y: iso(0, cp.d, 0)[1] + 20 }, '🧠 control plane');
    g.append(label);
    // 2×2 blocks at the back (drawn back to front), the scheduling queue in front.
    const parts = [['api', 'API server', 0.5, 0.5, 1.6], ['etcd', 'etcd', 3.6, 0.5, 1.1], ['cm', 'controllers', 0.5, 2.7, 1.1], ['sched', 'scheduler', 3.6, 2.7, 1.1]];
    const labels = [];
    parts.forEach(([key, name, px, py, hgt]) => {
      const pg = svg('g', { class: `cm-comp ${key}` });
      place(pg, px, py, PLATFORM_H);
      pg.append(box(2.3, 1.6, hgt, 'cm-block'));
      g.append(pg);
      const [ax, ay] = iso(cp.x + px + 1.15, cp.y + py + 0.8, PLATFORM_H + hgt);
      comps[key] = { el: pg, x: ax, y: ay };
      const [lx, ly] = iso(px + 1.15, py + 0.8, PLATFORM_H + hgt);
      labels.push(svg('text', { class: 'cm-clabel', x: lx, y: ly - 7, 'text-anchor': 'middle' }, name));
      interactive(pg, () => COMP_TIPS[key], null);
    });
    // The scheduling queue: pods without a node wait here.
    const tray = svg('g', { class: 'cm-tray' });
    place(tray, 0.4, 4.9, PLATFORM_H);
    tray.append(svg('polygon', { class: 'cm-trayzone', points: pts([[0, 0, 0], [5.8, 0, 0], [5.8, 2.3, 0], [0, 2.3, 0]]) }));
    const [qx, qy] = iso(5.8, 0, 0);
    tray.append(svg('text', { class: 'cm-qlabel', x: qx - 4, y: qy + 14, 'text-anchor': 'end' }, 'waiting for a node'));
    g.append(tray, ...labels);
    return g;
  };

  const COMP_TIPS = {
    api: '<b>kube-apiserver</b><br>The front door. Every change — from you, a controller, the scheduler or a kubelet — goes through it and is stored in etcd.',
    etcd: '<b>etcd</b><br>The database: every object you create is saved here.',
    sched: '<b>kube-scheduler</b><br>Picks a node for every pod that does not have one yet.',
    cm: '<b>kube-controller-manager</b><br>Controllers that keep reality matching your spec: Deployments → ReplicaSets → Pods.',
    kubectl: '<b>kubectl (you)</b><br>Turns your commands into HTTPS requests to the API server.',
  };

  const drawNode = (n) => {
    const g = svg('g', { class: `cm-node ${n.ready ? '' : 'down'} ${n.cordoned ? 'cordoned' : ''}` });
    place(g, n.x, n.y);
    g.append(box(n.w, n.d, PLATFORM_H, 'cm-platform'));
    // slot grid on the top face
    const slots = svg('g', { class: 'cm-slots' });
    const rows = Math.round((n.d - PAD * 2) / POD);
    for (let r = 0; r < rows; r++) for (let c = 0; c < COLS; c++) {
      const x0 = PAD + c * POD + (POD - CUBE) / 2, y0 = PAD + r * POD + (POD - CUBE) / 2;
      slots.append(svg('polygon', { points: pts([[x0, y0, PLATFORM_H], [x0 + CUBE, y0, PLATFORM_H], [x0 + CUBE, y0 + CUBE, PLATFORM_H], [x0, y0 + CUBE, PLATFORM_H]]) }));
    }
    g.append(slots);
    const [lx, ly] = iso(0, n.d, 0);
    g.append(svg('text', { class: 'cm-plabel', x: lx + 4, y: ly + 18 }, `🖥 ${n.name}`));
    g.append(svg('text', { class: `cm-pstate ${n.ready ? (n.cordoned ? 'warn' : 'ok') : 'bad'}`, x: lx + 4, y: ly + 31 }, n.ready ? (n.cordoned ? 'cordoned · no new pods' : `Ready${n.taints.length ? ` · ⛔ ${n.taints[0].replace(/^node-role\.kubernetes\.io\//, '')}` : ''}`) : 'NotReady — kubelet silent'));
    const [kx, ky] = iso(n.x + n.w / 2, n.y, PLATFORM_H);
    nodeEls.set(n.name, { g, x: kx, y: ky, n });
    interactive(g, () => `<b>${n.name}</b> — ${n.ready ? 'Ready' : 'NotReady'}${n.cordoned ? ', cordoned' : ''}<br>${n.pods.length} pod${n.pods.length === 1 ? '' : 's'} shown${n.labels.length ? `<br><small>${n.labels.join(' · ')}</small>` : ''}`, onPick ? () => onPick('node', n.name) : null);
    return g;
  };

  const cubeFor = (p) => {
    const g = svg('g', { class: 'cm-pod' });
    const inner = svg('g', { class: 'cm-podbody' });
    const ring = svg('ellipse', { class: 'cm-ring', cx: iso(CUBE / 2, CUBE / 2, 0)[0], cy: iso(CUBE / 2, CUBE / 2, 0)[1], rx: CUBE * C30 * UNIT * 1.05, ry: CUBE * 0.5 * UNIT * 1.05 });
    const name = svg('text', { class: 'cm-podname', x: iso(CUBE, CUBE, 0)[0] - 2, y: iso(CUBE, CUBE, 0)[1] + 11, 'text-anchor': 'middle' });
    inner.append(ring, box(CUBE, CUBE, CUBE, 'cm-cube'), name);
    g.append(inner);
    return g;
  };

  const podTip = (p) => `<b>${p.name}</b><br>${p.status}${p.ready ? ' · ready' : ''}${p.restarts ? ` · ↻ ${p.restarts}` : ''}<br><small>ns ${p.ns}${p.node ? ` · on ${p.node}` : ' · not scheduled'}${p.ip ? ` · ${p.ip}` : ''}<br>${p.image}${p.ownerName ? ` · from ${p.ownerName}` : ''}</small>`;

  const updatePods = (L) => {
    const seen = new Set();
    const placeAt = (p, x, y, z) => {
      const key = `${p.ns}/${p.name}`;
      seen.add(key);
      let entry = pods.get(key);
      if (!entry) {
        const g = cubeFor(p);
        entry = { g, data: p };
        pods.set(key, entry);
        interactive(g, () => podTip(entry.data), onPick ? () => onPick('pod', entry.data.name, entry.data.ns) : null);
        g.style.transition = 'none';
        place(g, x, y, z);
        g.classList.add('enter');
        layers.pods.append(g);
        void g.getBoundingClientRect?.();
        g.style.transition = '';
        requestAnimationFrame(() => g.classList.remove('enter'));
      } else place(entry.g, x, y, z);
      entry.data = p;
      const app = p.app || p.ownerName || p.name;
      if (!appColor.has(app)) appColor.set(app, hashColor(app, APP_COLORS));
      entry.g.setAttribute('class', `cm-pod s-${statusClass(p)}`);
      entry.g.querySelector('.cm-ring').style.fill = appColor.get(app);
      entry.g.querySelector('.cm-podname').textContent = showNames ? p.name.replace(/^.*-(?=[a-z0-9]{5}$)/, '…') : '';
      entry.g.dataset.key = key;
      entry.g.dataset.app = app;
      const [sx, sy] = iso(x + CUBE / 2, y + CUBE / 2, z + CUBE);
      entry.top = [sx, sy];
    };
    L.workers.forEach((n) => n.pods.forEach((p, i) => placeAt(p, n.x + PAD + (i % COLS) * POD + (POD - CUBE) / 2, n.y + PAD + Math.floor(i / COLS) * POD + (POD - CUBE) / 2, PLATFORM_H)));
    L.cp.pods.forEach((p, i) => placeAt(p, L.cp.x + L.cp.w + 0.3 + Math.floor(i / 6) * POD, L.cp.y + 0.4 + (i % 6) * POD, 0));
    L.pending.forEach((p, i) => placeAt(p, L.cp.x + 0.7 + (i % 5) * POD * 1.1, L.cp.y + 5.15 + Math.floor(i / 5) * 0.95, PLATFORM_H));
    pods.forEach((entry, key) => {
      if (seen.has(key)) return;
      pods.delete(key);
      entry.g.classList.add('leave');
      setTimeout(() => entry.g.remove(), 600);
    });
  };

  // Services, Ingresses and the outside world are flat badges in front of the nodes.
  const badges = new Map();
  const drawBadges = (S, L) => {
    layers.badges.replaceChildren();
    layers.links.replaceChildren();
    badges.clear();
    const services = S.services.filter((s) => showSystem || !s.system);
    const bottom = Math.max(...L.workers.map((n) => iso(n.x + n.w, n.y + n.d, 0)[1]), 0);
    const left = Math.min(...L.workers.map((n) => iso(n.x, n.y + n.d, 0)[0]), 0);
    const right = Math.max(...L.workers.map((n) => iso(n.x + n.w, n.y, 0)[0]), 200);
    const badge = (key, x, y, label, sub, cls, tip, pick) => {
      const w = Math.max(84, Math.max(label.length, sub.length) * 6.6 + 22);
      const g = svg('g', { class: `cm-badge ${cls}`, transform: `translate(${x}, ${y})` },
        svg('rect', { x: -w / 2, y: -17, width: w, height: 34, rx: 9 }),
        svg('text', { class: 'cm-btitle', x: 0, y: -2, 'text-anchor': 'middle' }, label),
        svg('text', { class: 'cm-bsub', x: 0, y: 11, 'text-anchor': 'middle' }, sub));
      interactive(g, () => tip, pick);
      layers.badges.append(g);
      badges.set(key, { x, y, w });
      return g;
    };
    // Spread Service badges under the pods they select.
    const used = [];
    services.forEach((s, i) => {
      const tops = s.endpointPods.map((ep) => pods.get(ep.key)?.top).filter(Boolean);
      let x = tops.length ? tops.reduce((a, t) => a + t[0], 0) / tops.length : left + ((i + 1) * (right - left)) / (services.length + 1);
      while (used.some((u) => Math.abs(u - x) < 120)) x += 124;
      used.push(x);
      const key = `${s.ns}/${s.name}`;
      const sub = `${s.type}${s.nodePort ? ` :${s.nodePort}` : ''}${s.external ? ` ${s.external}` : ''} · ${s.endpoints} ready`;
      badge(key, x, bottom + 46, `🌐 svc/${s.name}`, sub, `svc ${s.endpoints ? '' : 'empty'}`,
        `<b>Service ${s.name}</b> (${s.type})<br>${s.clusterIP && s.clusterIP !== 'None' ? `ClusterIP ${s.clusterIP}:${s.port}` : 'headless'} → pods :${s.targetPort}<br><small>selects ${s.selector ? Object.entries(s.selector).map(([k, v]) => `${k}=${v}`).join(',') : '(no selector)'} · ${s.endpoints} ready endpoint${s.endpoints === 1 ? '' : 's'}</small>`,
        onPick ? () => onPick('service', s.name, s.ns) : null);
      s.endpointPods.forEach((ep) => {
        const top = pods.get(ep.key)?.top;
        if (!top) return;
        layers.links.append(svg('path', { class: `cm-link ${ep.ready ? 'live' : 'idle'}`, d: curve([x, bottom + 46 - 17], top), 'data-from': key, 'data-to': ep.key }));
      });
    });
    S.ingresses.forEach((ing, i) => {
      const targets = ing.backends.map((b) => badges.get(b)).filter(Boolean);
      const x = targets.length ? targets.reduce((a, b) => a + b.x, 0) / targets.length : (left + right) / 2 + i * 140;
      const key = `${ing.ns}/${ing.name}`;
      badge(key, x, bottom + 116, `🚪 ingress/${ing.name}`, ing.hosts.join(', '), 'ing', `<b>Ingress ${ing.name}</b><br>${ing.paths.map((p) => `${p.host}${p.path} → ${p.svc}`).join('<br>')}`, null);
      targets.forEach((tg) => layers.links.append(svg('path', { class: 'cm-link live ing', d: curve([x, bottom + 116 - 17], [tg.x, bottom + 46 + 17]) })));
    });
    const hostY = S.ingresses.length ? bottom + 116 : bottom + 46;
    badge('host', Math.min(left + 20, ...[...badges.values()].map((b) => b.x - b.w / 2 - 70)), hostY, '💻 you', 'curl · port-forward', 'host', '<b>Your laptop</b><br>Requests from curl start here.', null);
    // kubectl → API server
    const api = comps.api;
    if (api) {
      const [kx, ky] = [api.x - 210, api.y - 10];
      badge('kubectl', kx, ky, '⌨ kubectl', 'you type commands', 'kubectl', COMP_TIPS.kubectl, null);
      layers.wires.replaceChildren(
        svg('path', { class: 'cm-wire', d: `M${kx + 46},${ky} L${api.x - 20},${api.y}`, 'marker-end': 'url(#cm-arrow)' }),
        ...['etcd', 'sched', 'cm'].map((k) => svg('path', { class: 'cm-wire inner', d: curve([api.x, api.y], [comps[k].x, comps[k].y], 26) })),
        ...[...nodeEls.values()].map(({ x, y }) => svg('path', { class: 'cm-wire faint', d: curve([api.x, api.y + 10], [x, y], -10) })));
    }
  };

  const curve = ([x1, y1], [x2, y2], lift = 40) => `M${x1},${y1} Q${(x1 + x2) / 2},${Math.min(y1, y2) - lift} ${x2},${y2}`;

  const render = (S, { hold } = {}) => {
    if (!S) return;
    state = S;
    const L = layout(S, hold);
    layers.platforms.replaceChildren(drawControlPlane(L.cp));
    nodeEls.clear();
    L.workers.forEach((n) => layers.platforms.append(drawNode(n)));
    updatePods(L);
    drawBadges(S, L);
    const apps = [...new Set(visiblePods(S).map((p) => p.app || p.ownerName || p.name))].slice(0, 6);
    legend.replaceChildren(...apps.map((a) => h('span', {
      class: 'cm-key', onmouseenter: () => highlight((p) => (p.app || p.ownerName || p.name) === a), onmouseleave: () => highlight(null),
    }, h('i', { style: { background: appColor.get(a) || '#999' } }), a)));
    if (!fitted) fit();
  };

  // ---------- highlighting ----------
  const highlight = (pred) => {
    el.classList.toggle('focusing', !!pred);
    pods.forEach((entry) => entry.g.classList.toggle('hl', !!pred && pred(entry.data)));
  };

  // ---------- animation ----------
  /** Moves a glowing dot (and optional label) along an SVG path. */
  const pulse = (d, { cls = '', label = '', ms = 700 } = {}) => new Promise((resolve) => {
    const path = svg('path', { d, class: 'cm-trail' });
    const dot = svg('circle', { r: 5.5, class: `cm-dot ${cls}`, filter: 'url(#cm-glow)' });
    const text = label ? svg('text', { class: 'cm-dotlabel', 'text-anchor': 'middle' }, label) : null;
    layers.fx.append(path, dot, ...(text ? [text] : []));
    const len = path.getTotalLength?.() || 0;
    const dur = scaled(ms);
    const start = performance.now();
    const step = (now) => {
      const k = Math.min(1, (now - start) / dur);
      const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
      const p = len ? path.getPointAtLength(len * e) : { x: 0, y: 0 };
      dot.setAttribute('cx', p.x); dot.setAttribute('cy', p.y);
      if (text) { text.setAttribute('x', p.x); text.setAttribute('y', p.y - 10); }
      if (k < 1 && dot.isConnected) requestAnimationFrame(step);
      else { path.remove(); dot.remove(); text?.remove(); resolve(); }
    };
    requestAnimationFrame(step);
  });
  const flash = (x, y, cls, text = '') => {
    const g = svg('g', { class: `cm-flash ${cls}`, transform: `translate(${x},${y})` }, svg('circle', { r: 14 }), text ? svg('text', { y: -18, 'text-anchor': 'middle' }, text) : null);
    layers.fx.append(g);
    setTimeout(() => g.remove(), scaled(1100));
  };
  const say = (html) => { caption.innerHTML = html; };
  const at = (key) => comps[key] && [comps[key].x, comps[key].y];
  const glow = (key) => { const c = comps[key]?.el; if (!c) return; c.classList.remove('busy'); void c.getBoundingClientRect?.(); c.classList.add('busy'); };

  const ACTOR_TEXT = { user: 'You', controller: 'A controller', scheduler: 'The scheduler', kubelet: 'The kubelet' };

  /** Replays a batch of changes as a short story on the map, then shows the final state. */
  const play = async (S, { events = [], traffic = [] }) => {
    const relevant = events.filter((e) => showSystem || !SYSTEM_NS.has(e.ns));
    // A user's pod change is either a create, a delete, or the start of a graceful delete (Terminating).
    const userWrites = relevant.filter((e) => e.actor === 'user' && !(e.kind === 'Pod' && e.type === 'MODIFIED' && e.status !== 'Terminating'));
    const ctrlCreates = relevant.filter((e) => e.actor === 'controller' && e.type === 'ADDED');
    const binds = relevant.filter((e) => e.kind === 'Pod' && e.bound && e.actor === 'scheduler');
    const created = new Set(relevant.filter((e) => e.kind === 'Pod' && e.type === 'ADDED').map((e) => `${e.ns}/${e.name}`));
    const hold = new Set(binds.map((e) => `${e.ns}/${e.name}`).filter((k) => created.has(k)));
    const story = [];

    render(S, { hold });
    if (userWrites.length && at('api')) {
      const w = userWrites[0];
      const verb = w.type === 'DELETED' || w.status === 'Terminating' ? 'deleted' : w.type === 'ADDED' ? 'created' : 'changed';
      story.push(`<b>You</b> ${verb} ${w.kind} <b>${w.name}</b>${userWrites.length > 1 ? ` (+${userWrites.length - 1} more)` : ''}`);
      say(story.join(' → '));
      const k = badges.get('kubectl');
      if (k) await pulse(`M${k.x + 46},${k.y} L${comps.api.x - 20},${comps.api.y}`, { label: w.kind, ms: 650 });
      glow('api');
      await pulse(curve(at('api'), at('etcd'), 26), { cls: 'store', ms: 420 });
      glow('etcd');
    }
    if (ctrlCreates.length && at('cm')) {
      const kinds = [...new Set(ctrlCreates.map((e) => e.kind))];
      story.push(`<b>controllers</b> created ${kinds.map((k) => `${ctrlCreates.filter((e) => e.kind === k).length} ${k}${ctrlCreates.filter((e) => e.kind === k).length > 1 ? 's' : ''}`).join(', ')}`);
      say(story.join(' → '));
      await pulse(curve(at('api'), at('cm'), 26), { ms: 420 });
      glow('cm');
      await pulse(curve(at('cm'), at('api'), 26), { cls: 'ctrl', ms: 420 });
    }
    if (binds.length && at('sched')) {
      story.push(`<b>scheduler</b> placed ${binds.length} pod${binds.length > 1 ? 's' : ''}`);
      say(story.join(' → '));
      glow('sched');
      await pulse(curve(at('api'), at('sched'), 26), { ms: 380 });
      await Promise.all(binds.slice(0, 8).map((e) => {
        const n = nodeEls.get(e.node);
        return n ? pulse(curve(at('sched'), [n.x, n.y], 30), { cls: 'bind', label: '', ms: 650 }) : null;
      }));
      render(S); // pods leave the queue and land on their nodes
      await wait(scaled(450));
    } else render(S);
    const started = relevant.filter((e) => e.kind === 'Pod' && e.actor === 'kubelet' && /Running/.test(e.status || ''));
    if (started.length) {
      story.push(`<b>kubelets</b> started ${started.length} container${started.length > 1 ? 's' : ''}`);
      started.forEach((e) => { const n = nodeEls.get(e.node); if (n) flash(n.x, n.y, 'ok'); });
    }
    const crashed = relevant.filter((e) => e.kind === 'Pod' && /BackOff|Err|OOM/.test(e.status || ''));
    if (crashed.length) story.push(`<span class="bad">${crashed[0].name}: ${crashed[0].status}</span>`);
    const deleted = relevant.filter((e) => e.kind === 'Pod' && e.type === 'DELETED');
    if (deleted.length) story.push(`${deleted.length} pod${deleted.length > 1 ? 's' : ''} removed`);
    if (story.length) say(story.join(' → '));
    for (const t of traffic.slice(-3)) await playRequest(t);
  };

  const playRequest = async (t) => {
    const route = [];
    const fromPod = t.from.includes('/') ? pods.get(t.from)?.top : null;
    if (t.from === 'host' || t.from === 'forward') route.push([badges.get('host').x, badges.get('host').y - 17]);
    else if (fromPod) route.push(fromPod);
    t.hops.forEach((hp) => {
      if (hp.kind === 'ingress' && badges.get(hp.key)) route.push([badges.get(hp.key).x, badges.get(hp.key).y]);
      if (hp.kind === 'service' && badges.get(hp.key)) route.push([badges.get(hp.key).x, badges.get(hp.key).y]);
      if (hp.kind === 'pod' && pods.get(hp.key)) route.push(pods.get(hp.key).top);
    });
    if (route.length < 2) return;
    say(`🌐 request ${t.hops.map((hp) => `${hp.kind} <b>${hp.key.split('/').pop()}</b>`).join(' → ')}${t.ok ? ` → <span class="ok">${t.status}</span>` : ` → <span class="bad">${t.blocked ? 'blocked by NetworkPolicy' : t.error}</span>`}`);
    for (let i = 0; i < route.length - 1; i++) await pulse(curve(route[i], route[i + 1], 24), { cls: 'req', ms: 520 });
    const end = route.at(-1);
    flash(end[0], end[1], t.ok ? 'ok' : 'bad', t.ok ? String(t.status) : t.blocked ? '⛔' : '✕');
  };

  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  /** Render the new state, replaying what changed. Calls are queued so stories don't overlap. */
  const update = (S, changes = { events: [], traffic: [] }) => {
    playing = playing.then(() => play(S, changes)).catch((err) => { console.error('[cluster-map]', err); render(S); });
    return playing;
  };

  return { el, update, render: (S) => render(S), highlight, fit, say };
};
