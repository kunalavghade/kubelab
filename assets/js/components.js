// Reusable lesson building blocks: command explainer, file explainer, scene frame, quiz.
import { h, escapeHtml, copyText } from './dom.js';

// ---------- Command explainer ----------
// A short callout label from a long explanation: its first clause, at most ~34 characters.
const shortLabel = (html) => {
  const text = String(html).replace(/<[^>]+>/g, '').replace(/&[a-z]+;/g, ' ').trim();
  const first = text.split(/(?<=\.)\s|\s[—–-]\s|:\s|;\s|\(|,\s(?=which|so|and)/)[0].replace(/\.$/, '').trim();
  return first.length > 34 ? `${first.slice(0, 32).replace(/\s+\S*$/, '')}…` : first;
};

/** Lays callout labels under their tokens, staggering rows so labels never overlap. */
const layoutCallouts = (line, layer, toks, labels) => {
  const box = line.getBoundingClientRect();
  if (!box.width) return;
  const rowsEnd = [];
  const placed = labels.map((lab, i) => {
    const t = toks[i].getBoundingClientRect();
    const center = t.left - box.left + t.width / 2;
    const w = lab.offsetWidth;
    const left = Math.max(0, Math.min(box.width - w, center - w / 2));
    let row = 0;
    while (rowsEnd[row] != null && rowsEnd[row] > left - 8) row++;
    rowsEnd[row] = left + w;
    lab.style.left = `${left}px`;
    lab.style.top = `${18 + row * 34}px`;
    lab.style.zIndex = String(20 - row);
    lab.querySelector('i').style.left = `${Math.max(6, Math.min(w - 6, center - left))}px`;
    lab.querySelector("i").style.height = `${20 + row * 34}px`;
    return row;
  });
  layer.style.height = `${18 + (Math.max(0, ...placed) + 1) * 34}px`;
};

const tokenKind = (tok, i, seenFlag) => {
  if (i === 0) return 'cli';
  if (tok.startsWith('-')) return 'flag';
  if (!seenFlag && i <= 3 && /^[a-z-]+$/.test(tok)) return 'sub';
  return 'val';
};

/**
 * spec: { title?, parts: [[token, explanation, kind?], ...], note?, try?: boolean, refId?: reference page id }
 */
export const commandBlock = (spec) => {
  const cmd = spec.parts.map((p) => p[0]).join(' ');
  const rows = [], toks = [];
  let seenFlag = false;

  const labels = [];
  const select = (i) => {
    toks.forEach((t, j) => t.classList.toggle('on', j === i));
    rows.forEach((r, j) => r.classList.toggle('on', j === i));
    labels.forEach((l, j) => l.classList.toggle('on', j === i));
  };

  spec.parts.forEach(([tok, explain, kind], i) => {
    const k = kind || tokenKind(tok, i, seenFlag);
    if (k === 'flag') seenFlag = true;
    toks.push(h('button', {
      class: `tok k-${k}`, title: 'Click to explain',
      onmouseenter: () => select(i), onfocus: () => select(i), onclick: () => select(i),
    }, tok));
    rows.push(h('div', { class: 'cmd-row', onmouseenter: () => select(i) }, h('code', {}, tok), h('span', { html: explain })));
    labels.push(h('span', { class: `callout-lab k-${k}`, onmouseenter: () => select(i), onclick: () => select(i) }, h('i'), shortLabel(explain)));
  });
  const line = h('div', { class: 'cmd-line' }, h('span', { class: 'prompt' }, '$'), toks);
  const layer = h('div', { class: 'cmd-callouts', 'aria-hidden': 'true' }, labels);
  const relayout = () => layoutCallouts(line, layer, toks, labels);
  if (typeof ResizeObserver === 'function') new ResizeObserver(relayout).observe(line);
  requestAnimationFrame(relayout);

  const bar = h('div', { class: 'cmd-bar' },
    h('span', { class: 'title' }, spec.title || 'Command — hover or click each part'),
    h('span', { class: 'spacer' }),
    spec.refId && h('a', { class: 'btn btn-sm', href: `#/commands/${spec.refId}`, title: 'Every option, more examples and a live lab' }, '📚 Reference'),
    spec.try && h('a', { class: 'btn btn-sm', href: `#/playground?cmd=${encodeURIComponent(cmd)}` }, '▶ Try in playground'),
    h('button', { class: 'btn btn-sm', onclick: () => copyText(cmd) }, 'Copy'),
  );

  return h('div', { class: 'cmd' },
    bar,
    h('div', { class: 'cmd-visual' }, line, layer),
    h('div', { class: 'cmd-explain' }, rows),
    spec.note && h('div', { class: 'cmd-note', html: spec.note }),
  );
};

// ---------- File explainer ----------
const HIGHLIGHT = {
  shell: (s) => s.replace(/^(\s*#.*)$/, '<span class="cm">$1</span>'),
  dockerfile: (s) => s
    .replace(/^(\s*#.*)$/, '<span class="cm">$1</span>')
    .replace(/^(\s*)(FROM|RUN|COPY|ADD|WORKDIR|CMD|ENTRYPOINT|ENV|ARG|EXPOSE|USER|VOLUME|HEALTHCHECK|LABEL|SHELL|STOPSIGNAL|ONBUILD)\b/i, '$1<span class="kw">$2</span>')
    .replace(/(&quot;[^&]*?&quot;)/g, '<span class="str">$1</span>')
    .replace(/(\sAS\s)/, '<span class="kw">$1</span>'),
  yaml: (s) => s
    .replace(/^(\s*#.*)$/, '<span class="cm">$1</span>')
    .replace(/^(\s*-?\s*)([\w.-]+):/, '$1<span class="key">$2</span>:')
    .replace(/(&quot;[^&]*?&quot;)/g, '<span class="str">$1</span>'),
  ignore: (s) => s.replace(/^(\s*#.*)$/, '<span class="cm">$1</span>'),
  env: (s) => s.replace(/^(\s*#.*)$/, '<span class="cm">$1</span>').replace(/^([\w]+)=/, '<span class="key">$1</span>='),
  text: (s) => s,
};

/**
 * spec: { name, lang: 'yaml'|'shell'|'dockerfile'|'env'|'text', lines: [[code, explanation?], ...] }
 * Lines without explanation are rendered but not selectable.
 */
export const fileBlock = (spec) => {
  const paint = HIGHLIGHT[spec.lang] || HIGHLIGHT.text;
  const explained = spec.lines.map((l, i) => (l[1] ? i : -1)).filter((i) => i >= 0);
  const lineEls = [];
  const which = h('div', { class: 'which' });
  const what = h('div', { class: 'what' });
  const count = h('span', { class: 'count' });
  let cur = 0;

  const select = (pos) => {
    if (!explained.length) return;
    cur = (pos + explained.length) % explained.length;
    const idx = explained[cur];
    lineEls.forEach((el, i) => el.classList.toggle('on', i === idx));
    which.textContent = spec.lines[idx][0].trim();
    what.innerHTML = spec.lines[idx][1];
    count.textContent = `${cur + 1} / ${explained.length}`;
  };

  spec.lines.forEach(([code, explain], i) => {
    const el = h('div', {
      class: `file-line ${explain ? '' : 'blank'}`,
      onclick: explain ? () => select(explained.indexOf(i)) : null,
    }, h('span', { class: 'ln' }, i + 1), h('span', { html: paint(escapeHtml(code)) || ' ' }));
    lineEls.push(el);
  });

  const code = spec.lines.map((l) => l[0]).join('\n');
  const node = h('div', { class: 'file' },
    h('div', { class: 'cmd-bar' },
      h('span', { class: 'title' }, `📄 ${spec.name}`),
      h('span', { class: 'spacer' }),
      h('span', { class: 'title', style: { fontWeight: 500 } }, 'click a line to explain it'),
      h('button', { class: 'btn btn-sm', onclick: () => copyText(code) }, 'Copy'),
    ),
    h('div', { class: 'file-body' },
      h('div', { class: 'file-code' }, lineEls),
      h('div', { class: 'file-side' },
        which, what,
        h('div', { class: 'nav' },
          h('button', { class: 'btn btn-sm', onclick: () => select(cur - 1) }, '← Prev'),
          h('button', { class: 'btn btn-sm btn-primary', onclick: () => select(cur + 1) }, 'Next →'),
          count,
        ),
      ),
    ),
  );
  select(0);
  return node;
};

// ---------- Scene frame for animations ----------
// Typed input is normalised: no leading "$", single spaces, lowercase.
const normalise = (s) => String(s || '').trim().replace(/^\$\s*/, '').replace(/\s+/g, ' ').toLowerCase();
const toPattern = (p) => (p instanceof RegExp ? p : new RegExp(`^${normalise(p).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`));

/**
 * Creates the standard animation frame and returns helpers.
 * btn(label, fn, { enabled }) — buttons auto-disable while an action runs and
 * re-evaluate `enabled()` after every action, so scenes stay consistent.
 */
export const scene = (root, { title, hint = '' }) => {
  const stage = h('div', { class: 'stage' });
  const controls = h('div', { class: 'controls' });
  const cap = h('div', { class: 'caption', 'aria-live': 'polite', html: hint });

  // Typed-command terminal: hidden until the scene registers its first command.
  const input = h('input', { type: 'text', spellcheck: 'false', autocomplete: 'off', 'aria-label': 'Type a command', placeholder: 'Type a command and press Enter…' });
  const term = h('form', { class: 'scene-cmd', style: { display: 'none' } },
    h('span', { class: 'p' }, '$'), input, h('button', { class: 'btn btn-sm btn-primary', type: 'submit' }, 'Run ↵'));
  const hints = h('div', { class: 'cmd-hints', style: { display: 'none' } });

  const sceneEl = h('div', { class: 'scene' },
    h('div', { class: 'scene-head' }, h('span', { class: 'scene-dot' }), title, h('span', { class: 'scene-tag' }, 'Interactive')),
    stage, term, hints, controls, cap,
  );
  root.append(sceneEl);

  let busy = false;
  let queued = null; // a command typed while an animation was running
  const buttons = [];
  const commands = []; // { patterns: RegExp[], fn, enabled, example }
  const typedHistory = [];
  let hIdx = 0;

  const isOn = (enabled) => (enabled ? enabled() : true);
  // An example may be a function so it can name live objects (e.g. the current pod).
  const exampleOf = (c) => (typeof c.example === 'function' ? c.example() : c.example);
  const renderHints = () => {
    if (!commands.length) return;
    const live = commands.filter((c) => c.example && isOn(c.enabled)).slice(0, 6);
    hints.replaceChildren(h('span', {}, 'Try typing:'),
      ...live.map((c) => { const ex = exampleOf(c); return h('button', { type: 'button', class: 'hint', onclick: () => { input.value = ex; input.focus(); } }, ex); }));
  };
  const refresh = () => {
    sceneEl.classList.toggle('busy', busy);
    buttons.forEach(({ b, enabled }) => { b.disabled = busy || !isOn(enabled); });
    renderHints();
  };

  const api = {
    stage, controls, refresh,
    say: (html) => { cap.innerHTML = html; },
    sep: () => controls.append(h('span', { class: 'sep' })),
    add: (...els) => controls.append(...els),
    /**
     * Register a typed command. patterns: string (exact, case/space-insensitive) or RegExp,
     * tested against the normalised input. fn(button|null, match) runs like a button click.
     */
    command(patterns, fn, { enabled, example, button = null, why } = {}) {
      const list = [].concat(patterns).map(toPattern);
      const ex = example ?? [].concat(patterns).find((p) => typeof p === 'string');
      commands.push({ patterns: list, fn, enabled, example: ex, button, why });
      term.style.display = '';
      hints.style.display = '';
      if (!input.dataset.placeholderSet && typeof ex === 'string') { input.placeholder = `Type a command and press Enter — e.g. ${ex}`; input.dataset.placeholderSet = '1'; }
      renderHints();
    },
    btn(label, fn, { primary = false, mono = false, enabled, cmd, example, why } = {}) {
      const b = h('button', { class: `btn btn-sm ${primary ? 'btn-primary' : ''} ${mono ? 'mono' : ''}` }, label);
      b.addEventListener('click', () => api.run(() => fn(b, null)));
      buttons.push({ b, enabled });
      controls.append(b);
      // Buttons labelled with a real command can be typed as-is.
      const patterns = cmd ?? (/^(kubectl|helm|kustomize|kubeadm) /.test(label) ? label : null);
      if (patterns) api.command(patterns, (_, m) => fn(b, m), { enabled, example, button: b, why });
      refresh();
      return b;
    },
    exec(raw) {
      const line = normalise(raw);
      if (!line) return;
      if (typedHistory[typedHistory.length - 1] !== line) typedHistory.push(line);
      hIdx = typedHistory.length;
      if (busy) {
        queued = raw;
        input.value = '';
        return api.say(`<span class="dim">Queued <code>${escapeHtml(line)}</code> — it runs as soon as the current animation finishes.</span>`);
      }
      for (const c of commands) {
        const m = c.patterns.map((p) => line.match(p)).find(Boolean);
        if (!m) continue;
        if (!isOn(c.enabled)) {
          flashInput();
          const why = typeof c.why === 'function' ? c.why() : c.why;
          return api.say(`<span class="err"><code>${escapeHtml(line)}</code> can't run right now.</span> ${why || 'Check the current state and try another step first.'}`);
        }
        input.value = '';
        c.button && flashButton(c.button);
        return api.run(() => c.fn(c.button, m));
      }
      flashInput();
      const live = commands.filter((c) => c.example && isOn(c.enabled)).map((c) => `<code>${escapeHtml(exampleOf(c))}</code>`);
      api.say(`<span class="err">This scene doesn't understand <code>${escapeHtml(line)}</code>.</span> ${live.length ? `Try ${live.slice(0, 4).join(', ')}.` : ''}`);
    },
    async run(fn) {
      if (busy) return;
      busy = true;
      refresh();
      try { await fn(); } finally {
        busy = false;
        refresh();
        if (queued) { const next = queued; queued = null; setTimeout(() => api.exec(next), 0); }
      }
    },
  };

  const flashInput = () => { term.classList.remove('shake'); void term.offsetWidth; term.classList.add('shake'); };
  const flashButton = (b) => { b.classList.remove('glow'); void b.offsetWidth; b.classList.add('glow'); };
  term.addEventListener('submit', (e) => { e.preventDefault(); api.exec(input.value); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowUp' && hIdx > 0) { input.value = typedHistory[--hIdx]; e.preventDefault(); }
    if (e.key === 'ArrowDown') { hIdx = Math.min(typedHistory.length, hIdx + 1); input.value = typedHistory[hIdx] || ''; e.preventDefault(); }
  });
  return api;
};

// ---------- Quiz ----------
export const quizBlock = (questions, onPass) => {
  let answered = 0, correct = 0;
  const score = h('span', { class: 'score' }, `0 / ${questions.length}`);

  const items = questions.map((q) => {
    const why = h('div', { class: 'why', style: { display: 'none' }, html: q.why || '' });
    const opts = q.options.map((text, i) => h('button', {
      class: 'opt',
      onclick: () => {
        opts.forEach((o, j) => {
          o.disabled = true;
          if (j === q.answer) o.classList.add('right');
        });
        if (i !== q.answer) opts[i].classList.add('wrong');
        else correct++;
        answered++;
        why.style.display = q.why ? 'block' : 'none';
        score.textContent = `${correct} / ${questions.length}`;
        if (answered === questions.length && correct === questions.length) onPass?.();
      },
    }, text));
    return h('div', { class: 'q' }, h('p', { class: 'ask', html: q.q }), h('div', { class: 'opts' }, opts), why);
  });

  return h('section', { class: 'quiz' },
    h('div', { class: 'quiz-head' }, h('h3', {}, '🧠 Check yourself'), score),
    items,
  );
};
