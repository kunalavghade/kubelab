// Command reference pages: #/commands (searchable index) and #/commands/<id> (detail + live lab).
import { h, escapeHtml, copyText, store, setPage } from './dom.js';
import { commandBlock } from './components.js';
import { createTerminal } from './terminal.js';
import { createStateView } from './stateview.js';
import { REFERENCE, REF_GROUPS, refById, entryFor, shortCmd } from './reference.js';
export { entryFor };
import { LESSONS } from './lessons/index.js';
import { lessonCommands, commandLessons, homeLesson, PATH_ORDER } from './sync.js';

const SUBCOMMAND = {
  create: 'Create a resource from a file or straight from the command line.', set: 'Change one field of a live object (image, env, resources…).', rollout: 'Manage the rollout of a Deployment, StatefulSet or DaemonSet.',
  config: 'Read or change your kubeconfig (clusters, users, contexts).', auth: 'Inspect authentication and authorization.', top: 'Show live CPU and memory usage (needs metrics-server).',
  certificate: 'Approve or deny certificate signing requests.', service: 'Create a Service of a given type.', secret: 'Create a Secret of a given type.',
  repo: 'Manage Helm chart repositories.', show: 'Show information about a chart.', get: 'Download information about a release.', search: 'Search for charts.',
};
const CLI_EXPLAIN = {
  kubectl: 'The Kubernetes CLI. It turns your command into HTTPS requests to the cluster\'s API server, which stores the change in etcd for controllers to act on.',
  helm: 'Helm, the Kubernetes package manager. It renders a chart\'s templates with your values and sends the resulting objects to the API server.',
};
const SHELL_EXPLAIN = { cat: 'Print a file in your project folder.', ls: 'List the files in your project folder (~/k8s).', echo: 'Print text — with > or >> it writes to a file.', curl: 'Send an HTTP request from your computer.', sed: 'Edit text — with -i it changes the file in place.', grep: 'Keep only lines matching a pattern.', base64: 'Encode or (with -d) decode base64 — how Secrets store values.', sleep: 'Wait. In the lab this lets simulated time pass.', sim: 'A simulator helper (not a real command).', openssl: 'Create keys and certificates.' };
// Flags every kubectl command accepts; entry-specific flags take precedence.
const GLOBAL_FLAGS = [
  ['-n, --namespace', 'NAME', 'Run the command in this namespace instead of your context\'s default one.'],
  ['-A, --all-namespaces', '', 'Look in every namespace (adds a NAMESPACE column).'],
  ['--context', 'NAME', 'Talk to the cluster in this kubeconfig context for just this command.'],
  ['--as', 'USER', 'Impersonate another user or service account — handy for testing RBAC.'],
  ['-o, --output', 'FORMAT', 'Output format: wide, yaml, json, name, jsonpath=…, custom-columns=…'],
  ['-l, --selector', 'SELECTOR', 'Only objects whose labels match, e.g. <code>app=web</code>.'],
  ['-f, --filename', 'FILE', 'Read the objects from this YAML/JSON file (or - for stdin).'],
  ['-w, --watch', '', 'Keep watching and print changes as they happen.'],
  ['--dry-run', 'client|server', 'Show what would happen without changing the cluster.'],
];

// Splits like a shell (quotes kept together) for display.
const words = (line) => (line.match(/"[^"]*"|'[^']*'|\$\([^)]*\)|\S+/g) || []);

const findFlag = (list, flag) => {
  const name = flag.split('=')[0];
  return list?.find(([names]) => names.split(/,\s*|\s*\/\s*/).map((n) => n.trim().split(/[ =]/)[0]).includes(name)) || null;
};
const flagInfo = (entry, flag) => findFlag(entry?.flags, flag) || findFlag(GLOBAL_FLAGS, flag);

/** Turns a command line into commandBlock parts, explaining every token from the reference. */
export const explainParts = (line) => {
  const all = words(line);
  const cliAt = all.findIndex((t) => CLI_EXPLAIN[t]);
  if (cliAt < 0) return [[line, SHELL_EXPLAIN[all[0]] || 'A shell command on your computer.', 'cli']];
  const prefix = all.slice(0, cliAt);
  const toks = all.slice(cliAt);
  const entry = entryFor(line);
  const subWords = entry ? (entry.cmd.split(" ").length - 1) : 1;
  const parts = [...(prefix.length ? [[prefix.join(' '), prefix[0] === 'echo' ? 'Produce text and pipe it into the next command.' : 'Runs first; its output is piped into the command after it.', 'cli']] : []), [toks[0], CLI_EXPLAIN[toks[0]], 'cli']];
  // The subcommand words may come after global flags: kubectl -n shop get pods.
  let i = 1, seen = 0;
  for (; i < toks.length && seen < subWords; i++) {
    const t = toks[i];
    if (t.startsWith('-')) {
      const g = findFlag(GLOBAL_FLAGS, t);
      const tok = g?.[1] && !t.includes('=') && toks[i + 1] ? `${t} ${toks[++i]}` : t;
      parts.push([tok, g ? g[2] : 'A global option.', 'flag']);
      continue;
    }
    seen++;
    parts.push([t, seen === subWords && entry ? entry.summary : SUBCOMMAND[t] || 'Subcommand.', 'sub']);
  }
  let argIdx = 0;
  for (; i < toks.length; i++) {
    const t = toks[i];
    if (t === '--') { parts.push([toks.slice(i + 1).join(' ') ? `-- ${toks.slice(i + 1).join(' ')}` : '--', 'Everything after <code>--</code> is the command (and its arguments) to run inside the container.', 'val']); break; }
    if (t.startsWith('$(')) { parts.push([t, `Command substitution: runs <code>${escapeHtml(t.slice(2, -1))}</code> first and puts its output here.`, 'val']); continue; }
    if (['|', '>', '>>', '<', '&&'].includes(t)) { parts.push([t, { '|': 'Pipe: send the output into the next command.', '>': 'Write the output to a file.', '>>': 'Append the output to a file.', '<': 'Read input from a file.', '&&': 'Run the next command only if this one succeeded.' }[t], 'cli']); continue; }
    if (t.startsWith('-') && t.length > 1) {
      let info = flagInfo(entry, t);
      if (!info && /^-[a-zA-Z]{2,}$/.test(t)) {
        const chars = t.slice(1).split('').map((ch) => flagInfo(entry, `-${ch}`));
        if (chars.every(Boolean)) { parts.push([t, chars.map((c) => `<code>${c[0].split(',')[0]}</code> ${c[2]}`).join('<br>'), 'flag']); continue; }
        if (/^-(it|ti)$/.test(t)) { parts.push([t, '<code>-i</code> keeps stdin open and <code>-t</code> allocates a terminal: an interactive session.', 'flag']); continue; }
      }
      const takesValue = info && info[1] && !t.includes('=') && toks[i + 1] != null;
      const tok = takesValue ? `${t} ${toks[++i]}` : t;
      parts.push([tok, info ? info[2] : 'An option for this command (see the options table).', 'flag']);
      continue;
    }
    const arg = entry?.args[argIdx];
    const isLast = arg && argIdx === entry.args.length - 1;
    if (arg && !isLast) argIdx++;
    parts.push([t, arg ? arg[1] : 'Argument.', 'val']);
  }
  return parts;
};


// ---------- index ----------
const card = (r) => h('a', { class: 'ref-card', href: `#/commands/${r.id}` }, h('code', {}, r.cmd), h('span', {}, r.summary));

export const renderCommandIndex = (view, query = '') => {
  setPage(`All ${REFERENCE.length} kubectl and Helm commands explained — Kubernetes command reference | Kube Lab`, `Every kubectl and Helm command explained with syntax, options, examples, common errors and a live lab on a simulated cluster: pods, deployments, rollouts, services, config, secrets, RBAC, nodes, debugging and Helm.`);
  const grid = h('div', {});
  const count = h('span', { class: 'cs-count' });
  let mode = store.get('kl-ref-mode', 'path');
  const jump = h('div', { class: 'ref-jump' });
  const toggle = h('div', { class: 'seg', role: 'tablist' });
  let current = query;

  // Sections either follow the lessons (same order as the sidebar) or group by topic.
  const sections = () => (mode === 'path'
    ? LESSONS.map((l, i) => ({ key: `l-${l.id}`, title: `${i + 1}. ${l.title}`, badge: l.level, blurb: l.summary, link: `#/lesson/${l.id}`, ids: lessonCommands.get(l.id).filter((id) => homeLesson(id)?.id === l.id), also: lessonCommands.get(l.id).filter((id) => homeLesson(id)?.id !== l.id) }))
    : REF_GROUPS.map((g) => ({ key: `g-${g.name.replace(/\W+/g, '-')}`, title: `${g.icon} ${g.name}`, blurb: g.blurb, ids: REFERENCE.filter((r) => r.group === g.name).map((r) => r.id), also: [] })));

  const draw = () => {
    const needle = current.trim().toLowerCase();
    const hit = (r) => !needle || r.cmd.toLowerCase().includes(needle) || r.summary.toLowerCase().includes(needle) || r.aliases.some((a) => a.includes(needle));
    let total = 0;
    const list = sections().map((sec) => ({ ...sec, refs: sec.ids.map(refById).filter(hit), alsoRefs: sec.also.map(refById).filter(hit) }));
    grid.replaceChildren(...list.map((sec) => {
      total += sec.refs.length;
      if (!sec.refs.length && !(needle && sec.alsoRefs.length)) return null;
      return h('section', { class: 'ref-group', id: sec.key },
        h('div', { class: 'section-title' },
          h('h2', {}, sec.title, sec.badge ? h('span', { class: `badge ${sec.badge}`, style: { marginLeft: '10px', verticalAlign: 'middle' } }, sec.badge) : null),
          h('p', {}, sec.blurb, sec.link ? [' · ', h('a', { href: sec.link }, '🎬 open the lesson →')] : null)),
        sec.refs.length ? h('div', { class: 'ref-cards' }, sec.refs.map(card)) : null,
        sec.alsoRefs.length ? h('div', { class: 'ref-also' }, h('span', {}, 'Also used here: '), sec.alsoRefs.map((r) => h('a', { class: 'chip light', href: `#/commands/${r.id}` }, r.cmd))) : null);
    }).filter(Boolean));
    count.textContent = `${total} of ${REFERENCE.length} commands`;
    if (!total) grid.append(h('p', { class: 'pg-empty' }, 'No command matches — try "logs", "rollout" or "secret".'));
    jump.replaceChildren(...list.filter((sec) => sec.refs.length).map((sec) => h('a', { class: 'chip', href: '#/commands', onclick: (e) => { e.preventDefault(); document.getElementById(sec.key)?.scrollIntoView({ behavior: 'smooth' }); } }, mode === 'path' ? sec.title.split('. ')[0] + '. ' + sec.title.split('. ').slice(1).join('. ') : sec.title)));
    toggle.replaceChildren(...[['path', '🎓 Learning path'], ['topic', '🗂 By topic']].map(([k, label]) => h('button', { type: 'button', class: `btn btn-sm ${mode === k ? 'btn-primary' : ''}`, 'aria-pressed': String(mode === k), onclick: () => { mode = k; store.set('kl-ref-mode', k); draw(); } }, label)));
  };
  const search = h('input', { class: 'cs-search', type: 'search', value: query, placeholder: 'Search all commands… (e.g. logs, rollout, secret, drain)', 'aria-label': 'Search commands', oninput: (e) => { current = e.target.value; draw(); } });
  view.append(h('div', { class: 'lesson', style: { maxWidth: '1200px' } },
    h('div', { class: 'lesson-head' },
      h('div', { class: 'meta' }, h('span', { class: 'badge' }, '📚 Reference'), count),
      h('h1', {}, 'Every kubectl & Helm command, explained'),
      h('p', { class: 'lead' }, 'Follow the same path as the lessons, or browse by topic. Each page explains what the command does, every option, real examples and common errors — and has a live lab where you type it and watch pods, nodes, Services and workloads change on a simulated cluster.')),
    h('div', { class: 'ref-tools' }, toggle, jump),
    search, grid));
  draw();
};

// ---------- detail ----------
export const renderCommandPage = (view, id) => {
  const r = refById(id);
  if (!r) return false;
  setPage(`${r.cmd} — usage, options and examples | Kube Lab`, `${r.summary} Syntax, every important option, examples, common errors and a live lab for ${r.cmd}.`);
  const idx = PATH_ORDER.indexOf(r.id);
  const prev = refById(PATH_ORDER[idx - 1]), next = refById(PATH_ORDER[idx + 1]);
  const group = REF_GROUPS.find((g) => g.name === r.group);
  const home = homeLesson(r.id);
  const homeNo = LESSONS.indexOf(home) + 1;
  const inLesson = home ? lessonCommands.get(home.id) : [];
  const usedIn = commandLessons.get(r.id).filter((lid) => lid !== home?.id).map((lid) => LESSONS.find((l) => l.id === lid));

  // Lab: a private engine prepared with the entry's setup commands.
  const stateView = createStateView({ compact: true, onPick: (...a) => pick(...a) });
  let pick = () => {};
  const term = createTerminal({
    title: `lab: ${r.cmd}`, height: 440, historyKey: 'kl-ref-history',
    placeholder: `try: ${r.examples[0]?.[0] || r.cmd}`,
    onChange: (e) => stateView.render(e.state(), e.drain()),
  });
  const prepare = () => {
    term.engine.run(r.setup, { silent: true });
    term.writer.html(`<span class="ok">Lab ready for ${escapeHtml(r.cmd)}.</span>`);
    if (r.setup.length) term.writer.html(`<span class="dim">Already done for you:</span>${r.setup.map((s) => `<br><span class="dim">  $ ${escapeHtml(s)}</span>`).join('')}`);
    term.writer.html('<span class="dim">Type a command, or press ▶ next to an example. ↑/↓ = history, Tab = complete.</span>');
    term.engine.drain(); // the setup is not replayed
    stateView.render(term.engine.state());
  };
  pick = (kind, name, ns) => { term.input.value = kind === 'node' ? `kubectl describe node ${name}` : `kubectl describe ${kind} ${name}${ns && ns !== term.engine.state().namespace ? ` -n ${ns}` : ''}`; term.focus(); };
  term.onReset = prepare;
  prepare();
  const sendToLab = (cmd) => {
    term.run(cmd);
    labEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

  const exampleRow = ([cmd, desc]) => {
    const explain = h('div', { class: 'ex-explain', style: { display: 'none' } });
    const toggle = h('button', { class: 'btn btn-sm', type: 'button', onclick: () => {
      const open = explain.style.display === 'none';
      if (open && !explain.firstChild) explain.append(commandBlock({ title: 'Hover or click each part', parts: explainParts(cmd) }));
      explain.style.display = open ? '' : 'none';
      toggle.textContent = open ? 'Hide' : 'Explain';
    } }, 'Explain');
    return h('div', { class: 'ex' },
      h('div', { class: 'ex-row' },
        h('code', { class: 'ex-cmd' }, h('span', { class: 'p' }, '$ '), cmd),
        h('div', { class: 'ex-btns' }, toggle, h('button', { class: 'btn btn-sm', type: 'button', onclick: () => copyText(cmd) }, 'Copy'), h('button', { class: 'btn btn-sm btn-primary', type: 'button', onclick: () => sendToLab(cmd) }, '▶ Run'))),
      desc && h('p', { class: 'ex-desc', html: desc }),
      explain);
  };

  const labEl = h('section', { class: 'ref-lab' },
    h('div', { class: 'ref-lab-head' },
      h('h2', {}, '🧪 Try it in the lab'),
      h('p', {}, 'A private, simulated 4-node Kubernetes cluster just for this page. Nothing runs on your computer — break whatever you like and press ↺ Reset.')),
    h('div', { class: 'cmd-hints' }, h('span', {}, 'Try:'), r.examples.map(([cmd]) => h('button', { type: 'button', class: 'hint', onclick: () => { term.input.value = cmd; term.focus(); } }, cmd))),
    h('div', { class: 'pg' }, term.el, stateView.el));

  const firstDocker = r.examples.find(([c]) => /^(kubectl|helm) /.test(c))?.[0] || r.cmd;
  view.append(h('article', { class: 'lesson ref-page', style: { maxWidth: '1200px' } },
    h('header', { class: 'lesson-head' },
      h('div', { class: 'meta' },
        home ? h('span', { class: `badge ${home.level}` }, home.level) : null,
        h('span', {}, `Command ${idx + 1} of ${PATH_ORDER.length}`),
        home ? h('span', {}, '· from ', h('a', { href: `#/lesson/${home.id}` }, `Lesson ${homeNo}: ${home.title}`)) : null,
        h('span', {}, `· ${group?.icon || ''} ${r.group}`)),
      h('h1', { class: 'ref-title' }, r.cmd),
      h('p', { class: 'lead', html: r.summary }),
      r.aliases.length ? h('div', { class: 'meta', style: { marginTop: '10px' } }, h('span', {}, 'Also written as: ', ...r.aliases.map((a) => h('code', { class: 'alias' }, a)))) : null,
      h('div', { class: 'learn-grid' },
        home ? h('div', { class: 'learn-box' },
          h('h4', {}, `🎬 Learn it in lesson ${homeNo}`),
          h('p', { style: { margin: '0 0 10px' } }, h('a', { href: `#/lesson/${home.id}` }, home.title), ` — ${home.summary}`),
          h('div', { class: 'chips' }, inLesson.map((cid) => h('a', { class: `chip ${cid === r.id ? 'blue' : 'light'}`, href: `#/commands/${cid}` }, shortCmd(refById(cid).cmd))))) : null,
        usedIn.length ? h('div', { class: 'learn-box cmd-box' },
          h('h4', {}, 'Also used in'),
          h('ul', {}, usedIn.map((l) => h('li', {}, h('a', { href: `#/lesson/${l.id}` }, `Lesson ${LESSONS.indexOf(l) + 1}: ${l.title}`))))) : null)),
    h('div', { class: 'syntax' }, h('span', { class: 'syntax-label' }, 'Syntax'), h('pre', {}, r.syntax)),
    h('h2', {}, 'What it does'),
    r.details.map((d) => h('p', { html: d })),
    h('h3', {}, 'Anatomy of a real command'),
    commandBlock({ title: 'Hover or click each part', parts: explainParts(firstDocker) }),
    r.args.length ? [h('h2', {}, 'Arguments'), h('table', { class: 'ref' }, h('thead', {}, h('tr', {}, h('th', {}, 'Argument'), h('th', {}, 'Meaning'))), h('tbody', {}, r.args.map(([n, d]) => h('tr', {}, h('td', {}, h('code', {}, n)), h('td', { html: d })))))] : null,
    r.flags.length ? [h('h2', {}, 'Options'), h('table', { class: 'ref flags' }, h('thead', {}, h('tr', {}, h('th', {}, 'Option'), h('th', {}, 'What it does'))), h('tbody', {}, r.flags.map(([n, v, d]) => h('tr', {}, h('td', {}, h('code', {}, n), v ? h('code', { class: 'val' }, v) : null), h('td', { html: d })))))] : null,
    h('h2', {}, 'Examples'),
    h('p', { class: 'muted' }, 'Run them in order in the lab below — each one builds on the one before.'),
    h('div', { class: 'examples' }, r.examples.map(exampleRow)),
    labEl,
    r.errors.length ? [h('h2', {}, 'Common errors'), h('table', { class: 'ref' }, h('thead', {}, h('tr', {}, h('th', {}, 'You see'), h('th', {}, 'What to do'))), h('tbody', {}, r.errors.map(([m, f]) => h('tr', {}, h('td', {}, h('code', { class: 'errline' }, m)), h('td', { html: f })))))] : null,
    r.related.length ? [h('h2', {}, 'Related commands'), h('div', { class: 'chips' }, r.related.map((x) => refById(x)).filter(Boolean).map((x) => h('a', { class: 'chip light', href: `#/commands/${x.id}` }, x.cmd)))] : null,
    home ? h('div', { class: 'complete-row' }, h('span', {}, `This command is part of lesson ${homeNo}. See it animated, then take the quiz.`), h('a', { class: 'btn btn-primary', href: `#/lesson/${home.id}` }, `← Back to: ${home.title}`)) : null,
    h('nav', { class: 'lesson-foot' },
      prev ? h('a', { class: 'nav-card', href: `#/commands/${prev.id}` }, h('small', {}, '← Previous command'), h('b', {}, prev.cmd)) : h('span'),
      next ? h('a', { class: 'nav-card next', href: `#/commands/${next.id}` }, h('small', {}, homeLesson(next.id) !== home ? `Next → lesson ${LESSONS.indexOf(homeLesson(next.id)) + 1}` : 'Next command →'), h('b', {}, next.cmd)) : h('a', { class: 'nav-card next', href: '#/commands' }, h('small', {}, 'Done'), h('b', {}, 'All commands'))),
  ));
  return true;
};
