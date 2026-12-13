// A live lab inside a lesson: a terminal on its own simulated cluster plus the cluster map, with
// one-click suggested commands. Built only when it scrolls into view (each lab boots a cluster).
import { h, escapeHtml } from '../dom.js';
import { createTerminal } from '../terminal.js';
import { createClusterMap } from './clustermap.js';

/** spec: { title, intro, setup: [commands], suggest: [[command, why]] } */
export const createLiveLab = (spec) => {
  const el = h('section', { class: 'live-lab' },
    h('div', { class: 'live-lab-head' },
      h('span', { class: 'scene-dot' }),
      h('b', {}, `🧪 ${spec.title || 'Try it on a live cluster'}`),
      h('span', { class: 'scene-tag' }, 'Live')),
    h('p', { class: 'live-lab-intro', html: spec.intro || 'A private simulated cluster for this lesson. Click a command (or type your own) and watch the map: who reacts, where pods land, where requests go.' }),
    h('div', { class: 'live-lab-body' }, h('div', { class: 'pg-empty' }, 'Starting the cluster…')));
  const body = el.querySelector('.live-lab-body');

  const build = () => {
    const map = createClusterMap({ height: 380, compact: true, onPick: (kind, name, ns) => { term.input.value = kind === 'node' ? `kubectl describe node ${name}` : `kubectl describe ${kind} ${name}${ns && ns !== 'default' ? ` -n ${ns}` : ''}`; term.focus(); } });
    const term = createTerminal({
      title: 'you@kube-lab: ~/k8s', height: 300, placeholder: 'type a kubectl command…',
      onChange: (engine) => map.update(engine.state(), engine.drain()),
    });
    const prepare = () => {
      term.engine.run(spec.setup || [], { silent: true });
      term.engine.drain();
      map.render(term.engine.state());
      if (spec.setup?.length) term.writer.html(`<span class="dim">Already done for you:</span>${spec.setup.map((s) => `<br><span class="dim">  $ ${escapeHtml(s)}</span>`).join('')}`);
      map.say(spec.start || 'Pick a command below and watch the map.');
    };
    term.onReset = prepare;
    const chips = h('div', { class: 'live-lab-cmds' }, (spec.suggest || []).map(([cmd, why]) => h('button', {
      type: 'button', class: 'live-cmd', title: why || 'Run it',
      onclick: () => { term.run(cmd); term.focus(); },
    }, h('code', {}, cmd), why ? h('small', {}, why) : null)));
    body.replaceChildren(map.el, h('div', { class: 'live-lab-grid' }, chips, term.el));
    prepare();
  };

  if (typeof IntersectionObserver === 'function') {
    const io = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      io.disconnect();
      build();
    }, { rootMargin: '300px' });
    io.observe(el);
  } else build();
  return el;
};
