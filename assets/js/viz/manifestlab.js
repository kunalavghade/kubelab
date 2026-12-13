// A live manifest editor linked to the cluster map: edit YAML, Apply, watch the cluster
// converge. The line under the cursor is explained and the pods it controls light up.
import { h, escapeHtml } from '../dom.js';
import { createEngine } from '../sim/engine.js';
import { createClusterMap } from './clustermap.js';

// What each field means, keyed by its path with list indexes removed.
const FIELD_HELP = {
  apiVersion: 'Which version of the Kubernetes API understands this object.',
  kind: 'The type of object: Deployment, Service, Pod…',
  'metadata.name': 'The object\'s name — unique within its namespace.',
  'metadata.labels': 'Tags on the object itself.',
  'spec.replicas': 'How many identical pods to keep running. Change it and Apply: the Deployment adds or removes pods.',
  'spec.selector': 'Which pods this object owns or sends traffic to — matched by labels.',
  'spec.selector.matchLabels': 'Pods with these labels belong to this Deployment.',
  'spec.strategy': 'How pods are replaced during an update.',
  'spec.strategy.rollingUpdate.maxSurge': 'How many extra pods may exist during a rollout.',
  'spec.strategy.rollingUpdate.maxUnavailable': 'How many pods may be missing during a rollout.',
  'spec.template': 'The pod template: every pod is created from it. Changing it starts a rolling update.',
  'spec.template.metadata.labels': 'Labels every pod gets — they must match the selector.',
  'spec.template.spec.containers': 'The containers inside each pod.',
  'spec.template.spec.containers.name': 'The container\'s name inside the pod.',
  'spec.template.spec.containers.image': 'The image each pod runs. Change the tag and Apply to roll out a new version.',
  'spec.template.spec.containers.ports': 'Ports the container listens on (informational).',
  'spec.template.spec.containers.ports.containerPort': 'The port the app listens on inside the pod.',
  'spec.template.spec.containers.resources': 'CPU and memory requests (reserved) and limits (maximum).',
  'spec.template.spec.containers.readinessProbe': 'A health check: pods only get Service traffic while it passes.',
  'spec.type': 'How the Service is exposed: ClusterIP (inside only), NodePort or LoadBalancer.',
  'spec.ports': 'The ports the Service offers.',
  'spec.ports.port': 'The port clients call on the Service.',
  'spec.ports.targetPort': 'The port on the pods that traffic is forwarded to.',
  'spec.ports.nodePort': 'The port opened on every node (30000–32767).',
};

// Path of the YAML key on line i: walk up through less-indented parents.
const pathAt = (lines, i) => {
  const parts = [];
  let indent = Infinity;
  for (let j = i; j >= 0; j--) {
    const m = /^(\s*)(-\s+)?([\w.-]+):/.exec(lines[j]);
    if (!m) continue;
    const level = m[1].length + (m[2] ? m[2].length : 0);
    if (level >= indent) continue;
    parts.unshift(m[3]);
    indent = m[1].length;
    if (indent === 0) break;
  }
  return parts.join('.');
};

const paint = (text) => escapeHtml(text).split('\n').map((l) => l
  .replace(/^(\s*#.*)$/, '<span class="cm-y-c">$1</span>')
  .replace(/^(\s*-?\s*)([\w.-]+):/, '$1<span class="cm-y-k">$2</span>:')
  .replace(/:\s(\d+(\.\d+)?)$/, ': <span class="cm-y-n">$1</span>')).join('\n');

/** spec: { file, setup: [commands], title, intro } */
export const createManifestLab = (spec) => {
  const engine = createEngine({ print: (t, c) => log.push({ t, c }), html: () => {}, clear: () => {} });
  let log = [];
  const map = createClusterMap({ height: 380, compact: true });
  const original = engine.files.read(spec.file) || '';
  const pre = h('pre', { class: 'ml-paint', 'aria-hidden': 'true' });
  const area = h('textarea', { class: 'ml-text', spellcheck: 'false', 'aria-label': `Edit ${spec.file}` });
  const help = h('div', { class: 'ml-help' }, 'Click a line to see what it controls.');
  const output = h('div', { class: 'ml-out' });
  const sync = () => { pre.innerHTML = `${paint(area.value)}\n`; pre.scrollTop = area.scrollTop; pre.scrollLeft = area.scrollLeft; };

  const kindOf = (text) => /^kind:\s*(\w+)/m.exec(text)?.[1];
  const nameOf = (text) => /^metadata:\s*\n\s+name:\s*([\w.-]+)/m.exec(text)?.[1];
  const labelsOf = (text, key) => {
    const at = text.indexOf(`${key}:`);
    if (at < 0) return {};
    const block = text.slice(at).split('\n').slice(1);
    const base = (block[0] || '').search(/\S/);
    const out = {};
    for (const l of block) {
      if (!l.trim() || l.search(/\S/) < base) break;
      const m = /^\s*([\w./-]+):\s*(\S+)/.exec(l);
      if (m && l.search(/\S/) === base) out[m[1]] = m[2].replace(/['"]/g, '');
    }
    return out;
  };

  // Which pods does the field under the cursor control?
  const focusLine = () => {
    const lines = area.value.split('\n');
    const i = area.value.slice(0, area.selectionStart).split('\n').length - 1;
    const path = pathAt(lines, i);
    const kind = kindOf(area.value);
    const name = nameOf(area.value);
    const text = FIELD_HELP[path] || (path ? `<code>${escapeHtml(path)}</code>` : '');
    help.innerHTML = path ? `<b>${escapeHtml(path)}</b> — ${FIELD_HELP[path] ? escapeHtml(FIELD_HELP[path]) : 'part of the object\'s spec.'}` : 'Click a line to see what it controls.';
    void text;
    if (kind === 'Service') {
      const sel = labelsOf(area.value, 'selector');
      map.highlight(path.startsWith('spec') ? (p) => Object.entries(sel).every(([k, v]) => p.labels[k] === v) : null);
    } else if (kind === 'Deployment' && name) {
      const sel = labelsOf(area.value, 'matchLabels');
      const owned = (p) => (p.ownerName || '').startsWith(`${name}-`);
      map.highlight(/selector|labels/.test(path) && Object.keys(sel).length ? (p) => Object.entries(sel).every(([k, v]) => p.labels[k] === v) : path ? owned : null);
    }
  };

  const apply = () => {
    engine.files.write('edit.yaml', area.value);
    log = [];
    engine.execute('kubectl apply -f edit.yaml');
    output.replaceChildren(...log.map(({ t, c }) => h('div', { class: c === 'bad' ? 'bad' : '' }, t)));
    map.update(engine.state(), engine.drain());
    focusLine();
  };
  const tick = () => { engine.execute('sleep 10'); map.update(engine.state(), engine.drain()); };
  const reset = () => {
    area.value = original;
    sync();
    output.replaceChildren(h('div', { class: 'dim' }, 'Edit the YAML, then press Apply.'));
    focusLine();
  };

  area.addEventListener('input', sync);
  area.addEventListener('scroll', sync);
  ['click', 'keyup', 'focus'].forEach((ev) => area.addEventListener(ev, focusLine));
  area.addEventListener('blur', () => map.highlight(null));
  area.addEventListener('keydown', (e) => {
    if (e.key === 'Tab') { e.preventDefault(); area.setRangeText('  ', area.selectionStart, area.selectionEnd, 'end'); sync(); }
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); apply(); }
  });

  const el = h('section', { class: 'live-lab manifest-lab' },
    h('div', { class: 'live-lab-head' }, h('span', { class: 'scene-dot' }), h('b', {}, `📝 ${spec.title || `Edit ${spec.file} and watch the cluster`}`), h('span', { class: 'scene-tag' }, 'Live')),
    h('p', { class: 'live-lab-intro', html: spec.intro || 'Change a value — <code>replicas</code>, the image tag, a label — and press <b>Apply</b> (⌘/Ctrl+Enter). Click any line to see which pods it controls.' }),
    h('div', { class: 'live-lab-body' },
      map.el,
      h('div', { class: 'live-lab-grid ml-grid' },
        h('div', { class: 'ml-left' },
          h('div', { class: 'ml-editor' },
            h('div', { class: 'ml-tab' }, h('span', {}, `📄 ${spec.file}`), h('span', { class: 'cm-spacer' }),
              h('button', { type: 'button', class: 'btn btn-sm', onclick: reset }, '↺ Reset'),
              h('button', { type: 'button', class: 'btn btn-sm', onclick: tick, title: 'Let 10 seconds pass' }, '⏱ +10s'),
              h('button', { type: 'button', class: 'btn btn-sm btn-primary', onclick: apply }, '▶ Apply')),
            h('div', { class: 'ml-code' }, pre, area)),
          output),
        help)));

  engine.run(spec.setup || [], { silent: true });
  engine.drain();
  reset();
  queueMicrotask(() => map.render(engine.state()));
  return el;
};
