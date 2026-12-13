// The home page demo: a scripted story played on a real simulated cluster — create, expose,
// route traffic, scale, self-heal, survive a node failure — typed out command by command.
import { h, wait } from '../dom.js';
import { createEngine } from '../sim/engine.js';
import { createClusterMap } from './clustermap.js';

const STEPS = [
  ['kubectl create deployment web --image=kubelab/hello:1.0 --replicas=3 --port=8080', 'You ask for 3 copies of an app.'],
  ['kubectl expose deployment web --port=80 --target-port=8080', 'A Service gives them one stable address.'],
  ['kubectl create ingress shop --rule="shop.example.com/*=web:80"', 'An Ingress lets the outside world in.'],
  ['curl http://shop.example.com/', 'A request flows Ingress → Service → pod.'],
  ['kubectl scale deployment web --replicas=6', 'Need more? Change one number.'],
  ['kubectl delete pod {pod} --wait=false', 'A pod dies… and is replaced automatically.'],
  ['sim node down node-2', 'A whole machine fails.'],
  ['sleep 30', 'Kubernetes moves its pods to healthy nodes.'],
  ['curl http://shop.example.com/', 'The app keeps answering.'],
  ['sim node up node-2', 'The node comes back.'],
];

export const createHeroDemo = () => {
  const map = createClusterMap({ height: 400, compact: true });
  const line = h('span', { class: 'hd-cmd' });
  const why = h('span', { class: 'hd-why' });
  const el = h('div', { class: 'hero-demo' },
    h('div', { class: 'hd-term' }, h('span', { class: 'hd-dots' }, h('i'), h('i'), h('i')), h('span', { class: 'p' }, '$'), line, h('span', { class: 'hd-caret' })),
    map.el,
    h('div', { class: 'hd-why-row' }, why, h('a', { href: '#/playground', class: 'hd-try' }, 'Try it yourself →')));
  let visible = true;
  let engine;

  const typeOut = async (text) => {
    line.textContent = '';
    for (const ch of text) {
      line.textContent += ch;
      await wait(28);
    }
  };

  const loop = async () => {
    for (;;) {
      engine = createEngine({ print: () => {}, html: () => {}, clear: () => {} });
      engine.drain();
      map.render(engine.state());
      for (const [cmd, text] of STEPS) {
        while (!visible || document.hidden) await wait(500);
        const pod = engine.state().pods.find((p) => p.app === 'web' && !p.terminating)?.name || 'web';
        const real = cmd.replace('{pod}', pod);
        why.textContent = text;
        await typeOut(real.replace(' --wait=false', ''));
        engine.execute(real);
        await map.update(engine.state(), engine.drain());
        await wait(1600);
      }
      await wait(2500);
    }
  };

  if (typeof IntersectionObserver === 'function') new IntersectionObserver((entries) => { visible = entries.some((e) => e.isIntersecting); }).observe(el);
  requestAnimationFrame(() => { loop(); });
  return el;
};
