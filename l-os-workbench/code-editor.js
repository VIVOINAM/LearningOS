"use strict";
/*
 * 练习页的覆盖编辑器：工作台把 CodeMirror 盖在页面留出的矩形上，运行键也是工作台的。
 * 验证报告：评估文件/2026-11-04-化工过程计算-编辑器覆盖验证.md。
 *
 * 为什么这样：页面在沙盒 iframe 里，碰不到这里的 DOM。Octave / MATLAB 有整机权限（system 一句话），所以运行只能由用户在工作台这边发起。
 * - 页面只能说：矩形在哪（editor-slot）、开哪一问哪几段（editor-open）、哪几行上色（editor-mark）、滚到哪行（editor-reveal）。
 *   文字发不进来：起点来自磁盘上的配置，草稿来自插件写的记录。没有「运行」这种消息。
 * - 热键走 Obsidian 的 Scope：它在 window 捕获阶段接键，CM 自己的 keymap 轮不到（Ctrl+S / Ctrl+/ / Ctrl+Enter 实测全被吃）。
 *   practice-view 的 forwardKey 会把页面发来的键派发成 document 上的合成事件，同样经过 Scope，所以要查 isTrusted 和 target。
 * - 运行不注册成命令：页面能伪造 Ctrl+P 打开命令面板。
 *
 * CodeMirror 是 Obsidian 自带的那份，不打包。这个文件只在页面有 .code.json 时才被 require。
 */
const {Scope, Notice} = require('obsidian');
const {EditorView, keymap, lineNumbers, drawSelection, ViewPlugin, Decoration} = require('@codemirror/view');
const {EditorState, RangeSetBuilder, StateEffect, StateField, Compartment} = require('@codemirror/state');
const {defaultKeymap, history, historyKeymap, indentWithTab, toggleLineComment} = require('@codemirror/commands');
const {indentUnit, bracketMatching} = require('@codemirror/language');
const {highlight} = require('../l-os-code/core/matlab');
const M = require('./code-editor-model');
const Runner = require('./code-runner');

const TOKEN = {com: 'os-ce-t-com', sec: 'os-ce-t-com', kw: 'os-ce-t-kw', def: 'os-ce-t-kw', str: 'os-ce-t-str', num: 'os-ce-t-num'};
const tokenDeco = Object.fromEntries(Object.entries(TOKEN).map(([k, c]) => [k, Decoration.mark({class: c})]));
const RUN_TEXT = '运行 Ctrl+Enter', STOP_TEXT = '停止';

function buildLines(doc) {
  const b = new RangeSetBuilder();
  let lit = [];
  try { lit = highlight(doc.toString()); } catch { lit = []; }
  for (let i = 1; i <= doc.lines; i++) {
    const line = doc.line(i);
    b.add(line.from, line.from, Decoration.line({attributes: {style: `--os-ce-hang:${M.hangOf(line.text)}ch`}}));
    const tokens = lit[i - 1]?.tokens;
    if (!tokens || tokens.map(t => t.v).join('') !== line.text) continue; // 扫描器改了字就不上色，不错位
    let at = line.from;
    for (const t of tokens) { if (tokenDeco[t.t] && t.v) b.add(at, at + t.v.length, tokenDeco[t.t]); at += t.v.length; }
  }
  return b.finish();
}
const matlabLook = ViewPlugin.fromClass(class {
  constructor(view) { this.decorations = buildLines(view.state.doc); }
  update(u) { if (u.docChanged) this.decorations = buildLines(u.state.doc); }
}, {decorations: v => v.decorations});

// 出错行的颜色、跳转时的闪一下：行号是整份脚本的，由外面换算成这一段的行。
const setMarks = StateEffect.define();
const marksField = StateField.define({
  create: () => Decoration.none,
  update(value, tr) {
    value = value.map(tr.changes);
    for (const e of tr.effects) if (e.is(setMarks)) {
      const b = new RangeSetBuilder();
      for (const {line, cls} of [...e.value].sort((x, y) => x.line - y.line)) {
        if (line < 1 || line > tr.state.doc.lines) continue;
        const from = tr.state.doc.line(line).from;
        b.add(from, from, Decoration.line({class: cls}));
      }
      value = b.finish();
    }
    return value;
  },
  provide: f => EditorView.decorations.from(f),
});

/**
 * 装进 screen（.os-pr-frame）里，和 iframe 同一个坐标系。screen 被 replaceChildren 时一起带走。
 * opts：{plugin, frame, screen, conf, texts, onDraft(texts), onFlush(), onEscape()}
 */
function createCodeEditor(opts) {
  const {plugin, frame, screen, conf, onDraft, onFlush, onEscape} = opts;
  const doc = screen.ownerDocument;
  const texts = opts.texts;
  const post = msg => frame.contentWindow?.postMessage({los: 1, ...msg}, '*');
  let closed = false, placed = null, movedAt = 0, stateSent = null, marks = [];
  let q = null, openIds = [], running = null;
  const views = new Map(), saved = new Map();

  const host = doc.createElement('div'); host.className = 'os-ce'; host.hidden = true;
  const inner = host.appendChild(doc.createElement('div')); inner.className = 'os-ce-inner';
  const scroll = inner.appendChild(doc.createElement('div')); scroll.className = 'os-ce-scroll';
  const runBtn = doc.createElement('button'); runBtn.type = 'button'; runBtn.className = 'os-ce-run'; runBtn.hidden = true; runBtn.textContent = RUN_TEXT;
  screen.append(host, runBtn);

  const questionOf = id => conf.questions.find(x => x.id === id) || null;
  const segments = () => (q ? M.segsOf(conf, q) : []);
  const sourceNow = () => M.assemble(segments(), texts[q.id]);
  const rangesNow = () => M.segmentRanges(segments(), texts[q.id]);

  // ---- 键 ---------------------------------------------------------------------
  // 没有 parent：默认所有键都不进 Obsidian、留给 CM；白名单手动交回根 Scope。
  const scope = new Scope();
  const app = plugin.app;
  const fromEditor = evt => evt.isTrusted && !!evt.target?.closest?.('.os-ce .cm-content') && host.contains(evt.target);
  scope.register(null, null, (evt, info) => (evt.isTrusted && M.scopePasses(evt) ? app.scope.handleKey(evt, info) : undefined));
  const onKey = fn => evt => { if (fromEditor(evt)) fn(evt); return false; };
  const focusedView = () => [...views.values()].find(v => v.view.hasFocus)?.view;
  scope.register(['Mod'], 'Enter', onKey(() => run('key')));
  scope.register(['Mod'], 's', onKey(() => onFlush?.()));
  scope.register(['Mod'], '/', onKey(() => { const v = focusedView(); if (v) toggleLineComment(v); }));
  // 根 Scope 里有多个 Esc 时只有第一个被叫到（handleKey 碰到指定了键的条目就返回），所以这里自己接。组字时是 Process 键，到不了这里。
  scope.register([], 'Escape', evt => {
    if (!evt.isTrusted || evt.isComposing) return undefined;
    return onEscape?.() ? false : undefined;
  });
  const focusIn = () => app.keymap.pushScope(scope);
  const focusOut = () => app.keymap.popScope(scope);

  // ---- 视图 -------------------------------------------------------------------
  const lineComp = new Compartment();
  const lineExt = from => lineNumbers({formatNumber: n => String(from + n - 1)});
  const stateFor = (seg, from) => {
    const key = `${q.id}\u0000${seg.id}`;
    if (saved.has(key)) return saved.get(key);
    const locked = (q.tabs || {})[seg.id] === 'lock';
    return EditorState.create({doc: texts[q.id][seg.id] ?? '', extensions: [
      lineComp.of(lineExt(from)), history(), drawSelection(), bracketMatching(), indentUnit.of('    '), EditorView.lineWrapping,
      EditorState.tabSize.of(4), EditorState.languageData.of(() => [{commentTokens: {line: '%'}}]),
      EditorState.readOnly.of(locked), EditorView.editable.of(true),
      keymap.of([indentWithTab, ...historyKeymap, ...defaultKeymap]),
      matlabLook, marksField,
      EditorView.contentAttributes.of({spellcheck: 'false', autocorrect: 'off', autocapitalize: 'off', 'aria-label': `${seg.label} 段的代码`, 'data-math-input': 'off'}),
      EditorView.updateListener.of(u => { if (u.docChanged) changed(seg.id, u.state.doc.toString()); }),
    ]});
  };

  function changed(segId, text) {
    texts[q.id][segId] = text;
    post({type: 'editor-change', q: q.id, seg: segId, text});
    onDraft?.(texts);
    renumber();
  }
  function renumber() {
    const ranges = rangesNow();
    for (const [id, item] of views) {
      const from = ranges[id].from;
      if (item.from !== from) { item.from = from; item.view.dispatch({effects: lineComp.reconfigure(lineExt(from))}); }
    }
    paintMarks();
  }
  function saveAll() {
    if (!q) return;
    for (const [id, item] of views) saved.set(`${q.id}\u0000${id}`, item.view.state);
  }
  function drop(id) {
    const item = views.get(id);
    if (!item) return;
    saved.set(`${q.id}\u0000${id}`, item.view.state);
    item.view.destroy(); item.wrap.remove(); views.delete(id);
  }
  function open(m) {
    const next = questionOf(String(m.q || ''));
    if (!next) return;
    if (next !== q) { saveAll(); [...views.keys()].forEach(drop); q = next; marks = []; }
    const known = segments().map(s => s.id), want = (Array.isArray(m.open) ? m.open.map(String) : []).filter(id => known.includes(id));
    openIds = want.length ? known.filter(id => want.includes(id)) : [known[0]];
    [...views.keys()].filter(id => !openIds.includes(id)).forEach(drop);
    const ranges = rangesNow(), heads = openIds.length > 1;
    scroll.classList.toggle('has-heads', heads);
    let before = scroll.firstChild;
    for (const id of openIds) {
      const seg = segments().find(s => s.id === id);
      let item = views.get(id);
      if (!item) {
        const wrap = doc.createElement('div'); wrap.className = 'os-ce-seg'; wrap.dataset.seg = id;
        const head = wrap.appendChild(doc.createElement('div')); head.className = 'os-ce-head'; head.textContent = seg.label;
        const body = wrap.appendChild(doc.createElement('div')); body.className = 'os-ce-body';
        const view = new EditorView({parent: body, root: doc, state: stateFor(seg, ranges[id].from)});
        view.contentDOM.addEventListener('focus', focusIn);
        view.contentDOM.addEventListener('blur', focusOut);
        wrap.classList.toggle('is-locked', (q.tabs || {})[id] === 'lock');
        // 保存过的状态可能带着旧行号。
        item = {view, wrap, head, from: -1};
        views.set(id, item);
        scroll.insertBefore(wrap, before);
      } else if (item.wrap !== before) scroll.insertBefore(item.wrap, before); // 只在顺序不对时才挪，挪动会丢焦点
      item.head.hidden = !heads;
      before = item.wrap.nextSibling;
    }
    renumber();
  }

  function paintMarks() {
    const ranges = rangesNow();
    for (const [id, item] of views) {
      const local = marks.filter(x => x.line >= ranges[id].from && x.line <= ranges[id].to)
        .map(x => ({line: x.line - ranges[id].from + 1, cls: x.flash ? 'os-ce-flash' : x.kind === 'you' ? 'os-ce-you' : 'os-ce-there'}));
      item.view.dispatch({effects: setMarks.of(local)});
    }
  }
  function reveal(line) {
    const ranges = rangesNow();
    const id = [...views.keys()].find(k => line >= ranges[k].from && line <= ranges[k].to);
    if (!id) return;
    const {view} = views.get(id), at = line - ranges[id].from + 1;
    if (at > view.state.doc.lines) return;
    view.dispatch({effects: EditorView.scrollIntoView(view.state.doc.line(at).from, {y: 'center'})});
    const flash = {line, flash: true};
    marks = [...marks, flash]; // 出错的颜色留着，闪一下是另加的一层
    paintMarks();
    win().setTimeout(() => { if (closed) return; marks = marks.filter(x => x !== flash); paintMarks(); }, 1100);
  }
  const win = () => doc.defaultView;

  // ---- 位置 -------------------------------------------------------------------
  function place(m) {
    const box = frame.getBoundingClientRect();
    const next = M.placeSlot(m, box.width, box.height);
    if (next.why === 'clipped') {
      // 页面滚得槽整个出去了（窄屏单栏版式）：缩成 0，不藏。藏了焦点就丢了，滚回来还得再点一次。
      Object.assign(host.style, {width: '0px', height: '0px'});
      host.hidden = false; runBtn.hidden = true; placed = next;
      sendState(true, '');
      return;
    }
    if (next.hidden) {
      host.hidden = true; runBtn.hidden = true; placed = next;
      sendState(next.why !== 'narrow', next.why === 'narrow' ? 'narrow' : '');
      return;
    }
    if (M.moved(placed, next)) movedAt = Date.now();
    placed = next;
    host.hidden = false;
    Object.assign(host.style, {left: `${next.host.x}px`, top: `${next.host.y}px`, width: `${next.host.w}px`, height: `${next.host.h}px`});
    Object.assign(inner.style, {left: `${next.inner.x}px`, top: `${next.inner.y}px`, width: `${next.inner.w}px`, height: `${next.inner.h}px`});
    runBtn.hidden = !next.run;
    if (next.run) Object.assign(runBtn.style, {left: `${next.run.x}px`, top: `${next.run.y}px`, width: `${next.run.w}px`, height: `${next.run.h}px`});
    sendState(true, '');
    for (const {view} of views.values()) view.requestMeasure();
  }
  function sendState(visible, why) {
    const key = `${visible}|${why}`;
    if (stateSent === key) return;
    stateSent = key;
    post({type: 'editor-state', visible, why});
  }

  // ---- 运行 -------------------------------------------------------------------
  function paintRun() { runBtn.textContent = running ? STOP_TEXT : RUN_TEXT; runBtn.classList.toggle('is-stop', !!running); }
  async function run(via) {
    if (running || !q) return;
    const asked = q, source = sourceNow(), controller = new AbortController();
    // 一组里每问可以有自己的规格和解释器；没写就用全组的。
    const spec = asked.spec || conf.spec, runtime = asked.runtime || conf.runtime, label = Runner.RUNTIMES[runtime].label;
    running = controller; paintRun();
    onFlush?.();
    post({type: 'editor-run', state: 'running', q: asked.id, runtime: label, at: Date.now()});
    let out;
    try {
      const res = await Runner.runCode(spec, source, {runtime, script: conf.script, signal: controller.signal});
      if (res.stopped) out = {stopped: true};
      else if (res.failedToStart) out = {failed: res.submission.error};
      else {
        out = {source, report: res.report, answers: res.submission.answers, term: res.term, exit: res.exit, ms: res.ms, timedOut: res.timedOut};
        // 标准解答只在交对之后给：它在磁盘上的配置里，页面拿不到。
        if (res.report?.ok && asked.solution) out.solution = asked.solution;
      }
    } catch (error) { out = {failed: String(error?.message || error)}; }
    running = null;
    if (closed) return;
    paintRun();
    post({type: 'editor-run', state: 'done', q: asked.id, runtime: label, ...out});
    void via;
  }
  runBtn.addEventListener('click', evt => {
    if (!evt.isTrusted) return;
    if (running) { running.abort(); return; }
    if (Date.now() - movedAt < M.GUARD_MS) { new Notice('编辑器的位置刚动过，这一下没算。再点一次运行。'); return; }
    run('button');
  });

  // 点代码下面的空白处：光标放到最后一段的末尾。
  scroll.addEventListener('mousedown', evt => {
    if (evt.target !== scroll && !evt.target.classList?.contains('os-ce-seg')) return;
    const item = [...views.values()].pop();
    if (!item) return;
    evt.preventDefault();
    item.view.focus();
    item.view.dispatch({selection: {anchor: item.view.state.doc.length}, scrollIntoView: true});
  });

  return {
    /** 只认这四种。别的消息根本到不了这里（practice-view 按类型分发）。 */
    message(m) {
      if (closed) return;
      if (m.type === 'editor-slot') place(m);
      else if (m.type === 'editor-open') open(m);
      else if (m.type === 'editor-mark' && q) {
        const flashing = marks.filter(x => x.flash);
        marks = [...(Array.isArray(m.marks) ? m.marks : []).slice(0, 50).map(x => ({line: Number(x?.line) || 0, kind: x?.kind === 'you' ? 'you' : 'there'})).filter(x => x.line > 0), ...flashing];
        paintMarks();
      } else if (m.type === 'editor-reveal' && q) reveal(Number(m.line) || 0);
    },
    get host() { return host; },
    destroy() {
      if (closed) return;
      closed = true;
      running?.abort();
      focusOut();
      for (const {view} of views.values()) { view.contentDOM.removeEventListener('focus', focusIn); view.contentDOM.removeEventListener('blur', focusOut); view.destroy(); }
      views.clear(); saved.clear();
      host.remove(); runBtn.remove();
    },
  };
}

module.exports = {createCodeEditor};
