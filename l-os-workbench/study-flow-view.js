"use strict";
const {Notice, setIcon} = require('obsidian');
const {el, btn: domBtn} = require('../shared/dom');
const {renderMarkdown, markdownOwner} = require('../l-os-study/core/markdown-render');
const {openReading} = require('../shared/open-reading');
const SM = require('./study-model');
const SS = require('./study-store');
const SF = require('./study-flow');
const SW = require('./study-widgets');
const PS = require('./practice-store');
const VC = require('./visual-cards');
const {captionOf, noteLabel, modes, FigureModal} = require('./study-view');

// 研读（7.11.0 叙事推演流）：第一次学一篇课堂笔记，照它原来的讲课顺序一幕一幕往下推。用户在两份对照里挑了这一种
// （tmp/研读试验样本-对照 的「三幕推演式研读台」）；原来研读页的六站挪去「复习速刷」（study-view.js），页眉两个按钮互切。
// 页面骨架照那份样本：页眉 40 / 左栏 268（幕轨 + 公式与依据账本）/ 纸 652 / 图版 495 / 页脚 40，一屏 1415×720。
// - 左栏：幕轨（序幕、第一幕……、终幕，做完的打 ✓），底下是账本——学过的步攒下的式子和本课依据，本幕的左边一道蓝线。
// - 纸：顶上一条「本课要回答」，幕名；这一幕学过的步压成一行（✓ / ✗），当前一步一张蓝框卡，后面的一律不露、只报还有几步。
//   一幕推完，底下接本幕小结：笔记里这一幕的 ==结论==、标红的、本幕自评、去下一幕。
// - 图版：当前这步和之前学过的步挂着的图（例题往下接，原 → 简化 → 等效），揭开这一步才换上；没有图摆板书页码条。
// 样本里的选择题、交互沙盘要按篇另写（层二），这一版只用笔记本身：遮住再揭开、提示、自评、数值自查机判（同复习速刷）。
// 步、遮法、记录都和 7.10.0 的研读同一套（study-model），记录接着用 研读/记录/，学到哪一步、揭开过的都接得上。

const btn = (parent, label, action, cls = '') =>
  domBtn(parent, label, action, cls, error => new Notice(error.message || String(error)));
/** 这一页在工作台里的 tab id（复习速刷是 notereview）。 */
const TAB = 'notestudy';
/** 没点过「退出铺满」就是铺满（和复习速刷共用一个开关）。 */
const fullNow = p => p.data.studyFull !== false;
// 攒多久没新动作再写盘。
const WRITE_MS = 800;
// 窄于 1180 图版收成右边的抽屉，再窄（或矮于 600）从上往下排、整页滚（同复习速刷）。
const NARROW = 1180, STACK_W = 1000, STACK_H = 600;
const clip = (text, n) => ([...String(text || '')].length > n ? `${[...String(text)].slice(0, n).join('')}…` : String(text || ''));
const pageTag = a => (a.page ? `${a.pageFrom || '板书'} ${a.page}` : '');
const {isKnownGiven, maskSvgSpoilers} = SF;

/** 提取易错点正文开头的错误断言或错式（供未揭开时前置在红框内诊断，不泄露后面的理由）。 */
function pitfallWrongText(s) {
  const body = String(s.parts.body || '').trim();
  const dash = body.indexOf('——');
  if (dash > 0 && dash <= 72) return body.slice(0, dash).trim();
  if (s.parts.wrong) return `$${s.parts.wrong}$`;
  const clauses = body.split(/[。；\n]/).map(c => c.trim()).filter(Boolean);
  const errClause = clauses.find(c => /写成|当成|当作|误|漏|不看|不能|直接把/.test(c));
  if (errClause && errClause.length <= 72) return errClause;
  return clauses[0] ? clauses[0].slice(0, 64) : body.slice(0, 48);
}

/** 刷新闸门（console-view.refresh）：只在这一篇（或前两篇）改了时重画，自己写记录不碰它。 */
function flowRevision(view) {
  const p = view.plugin;
  return SS.revision(p, p.data.studyNote || view.flowState?.path || '', {narrative: true});
}

async function renderFlow(view) {
  const p = view.plugin, root = view.contentEl, generation = view.generation;
  // 夹具和 smoke 的假 DOM 没有 ownerDocument，退回全局的。
  const doc = root.ownerDocument || globalThis.document, win = doc?.defaultView || globalThis.window;
  const alive = () => !view.closed && view.generation === generation;
  const state = view.flowState ||= {
    hints: new Set(), inputs: new Map(), results: new Map(),
    slotPicks: new Map(), challenges: new Map(), figPick: new Map(), widgets: new Map(),
    pending: [], cache: new Map(), renders: [],
  };
  state.slotPicks ||= new Map(); state.challenges ||= new Map(); state.figPick ||= new Map(); state.widgets ||= new Map();
  root.classList.toggle('is-sd-full', fullNow(p));
  const frame = el(view.content, 'section', 'os-sd os-sf');
  frame.setAttribute('aria-label', '研读');
  el(frame, 'p', 'os-sd-loading', '正在读笔记…');

  // ---- 记录：动作先进内存里的记录，停手一会儿再合并进盘上那一份。写不上的放回队列，下次再写，页脚标「未保存」 ----
  const push = (...ops) => {
    state.record = SM.applyOps(state.record, ops);
    for (const op of ops) state.pending.push({note: state.data.note, op});
    clearTimeout(state.timer);
    state.timer = setTimeout(() => flush(), WRITE_MS);
  };
  async function flush() {
    clearTimeout(state.timer); state.timer = 0;
    const batch = state.pending.splice(0), byNote = new Map();
    for (const x of batch) {
      if (!byNote.has(x.note.path)) byNote.set(x.note.path, {note: x.note, ops: []});
      byNote.get(x.note.path).ops.push(x.op);
    }
    for (const {note, ops} of byNote.values()) {
      try { await SS.writeOps(p, note, ops); }
      catch (error) {
        console.error(error);
        state.pending.unshift(...ops.map(op => ({note, op})));
        new Notice(`研读记录没存上，下一步再试：${error.message}`);
      }
    }
    const unsaved = state.pending.length > 0;
    if (unsaved !== !!state.unsaved) { state.unsaved = unsaved; savedEl?.classList.toggle('is-on', unsaved); }
  }
  let resize = null, statusWatch = null, savedEl = null;
  const onKey = event => handleKey(event);
  // 读盘之前就挂上：console-view 见到它就不在后台刷新里重画这一页（和练习页的 practiceCleanup 一样）。
  view.flowCleanup = () => {
    doc.removeEventListener('keydown', onKey);
    resize?.disconnect(); statusWatch?.disconnect();
    flush();
    view.flowEscape = null;
    if (view.tab !== TAB) {
      root.classList.remove('is-sd-full');
      state.owner?.unload(); state.owner = null; state.cache.clear();
    }
  };

  // ---- 读这一篇 ----
  const courses = SS.notesByCourse(p);
  const entry = SS.pickNote(p, courses, p.data.studyNote || state.path);
  if (!entry) { frame.replaceChildren(); view.empty(frame, '还没有课堂笔记', '课堂笔记放在「03 知识库/我的课程/<学年>/课堂笔记/<代码 课名>/」，按日期起名，这里就能照讲课顺序一幕一幕地学。'); return; }
  const rev = SS.revision(p, entry.path, {narrative: true});
  if (state.path !== entry.path || state.rev !== rev || !state.data) {
    await flush();
    let data, record, practicePages = [];
    try {
      [data, practicePages] = await Promise.all([
        SS.loadNote(p, courses, entry, {narrative: true}),
        PS.scanPages(p).catch(() => []),
      ]);
      record = await SS.readRecord(p, data.note).catch(error => { new Notice(`研读记录读不出，先不记：${error.message}`); return SM.emptyRecord(data.note); });
    } catch (error) {
      if (alive()) { frame.replaceChildren(); view.empty(frame, '这一篇切不开', error.message); }
      return;
    }
    if (!alive()) return;
    const switched = state.path !== entry.path;
    Object.assign(state, {path: entry.path, rev, data, record, practicePages, flow: data.flow || SF.buildFlow(data.route)});
    state.owner?.unload(); state.owner = markdownOwner(); state.cache.clear();
    if (switched || !state.flow.byId.has(state.cur)) {
      state.cur = SF.resume(state.flow, record)?.id || '';
      state.hints.clear(); state.inputs.clear(); state.results.clear();
      state.slotPicks.clear(); state.challenges.clear(); state.figPick.clear();
      state.all = false; state.drawer = false;
    }
    if (p.data.studyNote !== entry.path) { p.data.studyNote = entry.path; Promise.resolve(p.save()).catch(console.error); }
  }
  if (!alive()) return;
  // 离开过研读页（cleanup 卸了渲染的宿主组件）又回来、笔记没变：换一个新的宿主，渲染缓存作废。
  if (!state.owner) { state.owner = markdownOwner(); state.cache.clear(); }
  const {note, route} = state.data, flow = state.flow;
  const course = courses.find(c => c.notes.some(n => n.path === entry.path));
  const cur = () => flow.byId.get(state.cur) || null;
  if (!flow.items.length) {
    frame.replaceChildren();
    view.empty(frame, '这一篇还切不出能推演的步', '笔记里没有能一步一步学的段落（多半是 9 月下旬的早期笔记）。可以在阅读器里读原文。');
    btn(frame, '原文 ›', () => openSource(null), 'os-sd-btn');
    return;
  }

  // ---- Markdown：交给 Obsidian 渲染；同一块只渲染一次，换步时把渲染好的那块挪过去 ----
  const md = (key, markdown, cls = '') => {
    let node = state.cache.get(key);
    if (!node) {
      node = doc.createElement('div');
      node.className = `os-sd-md ${cls}`.trim();
      state.renders.push(renderMarkdown(p.app, state.owner, node, String(markdown || ''), note.path));
      state.cache.set(key, node);
    }
    return node;
  };
  /** 标签：带公式、加粗的交给渲染，纯文字直接放。 */
  const label = (parent, key, text, cls = '') => {
    const t = String(text || '').replace(/[：:]\s*$/, '');
    if (/\$|\*\*|==|\[\[/.test(t)) { const node = md(`label:${key}`, t, `is-inline ${cls}`); parent.appendChild(node); return node; }
    return el(parent, 'span', cls, t);
  };
  const kbd = text => { const k = doc.createElement('span'); k.className = 'os-sd-kbd'; k.textContent = text; return k; };

  // ---- 动作 ----
  function go(it, {focus = true} = {}) {
    if (!it) return;
    const before = cur();
    if (!before || before.act !== it.act) { state.all = false; state.unfold = ''; }
    state.cur = it.id; state.drawer = false;
    const ops = [{type: 'at', step: it.id, station: it.act.key, screen: 'station'}];
    if (!(state.record.steps[it.id] || {}).seen) ops.push({type: 'seen', step: it.id});
    push(...ops);
    paint({focus, reveal: true});
  }
  const next = () => { const it = cur(), n = it && SF.neighbors(flow, it).next; if (n) go(n); };
  const prev = () => { const it = cur(), n = it && SF.neighbors(flow, it).prev; if (n) go(n); };
  const toAct = step => { const it = cur(), a = it && flow.acts[it.act.index + step]; if (a) go(SF.entryOf(a, state.record)); };
  function reveal(miss = false) {
    const it = cur();
    if (!it) return;
    push({type: 'reveal', step: it.id}, ...(miss ? [{type: 'self', step: it.id, value: 'miss'}] : []));
    state.hints.delete(it.id);
    paint({focus: true});
  }
  function hide() { const it = cur(); if (!it) return; push({type: 'hide', step: it.id}); paint({focus: true}); }
  const canHint = s => !!s.parts.hint && s.act === 'reveal' && (s.station === 'derive' || s.station === 'example');
  function hint() {
    const it = cur();
    if (!it || !canHint(it.step) || (state.record.steps[it.id] || {}).revealed) return false;
    if (state.hints.has(it.id)) state.hints.delete(it.id); else { state.hints.add(it.id); push({type: 'hint', step: it.id}); }
    paint({focus: true});
    return true;
  }
  /** 自评这一步，接着走下一步；一幕的最后一步不走——留在这儿看本幕小结，空格再进下一幕。 */
  function self(value) {
    const it = cur();
    if (!it) return;
    push({type: 'self', step: it.id, value});
    if (it.index === it.act.items.length - 1) paint({focus: true}); else next();
  }
  function rateAct(level, toggle = true) {
    const it = cur();
    if (!it) return;
    const now = (state.record.acts?.[it.act.key] || {}).rating;
    push({type: 'rate-act', act: it.act.key, value: toggle && now === level ? '' : level});
    paint();
  }
  function check() {
    const it = cur();
    if (!it || it.step.act !== 'check') return;
    const s = it.step, answers = state.inputs.get(it.id) || {}, results = {}, ok = {}, given = {};
    for (const f of s.fields) {
      const r = SM.judge(f, answers[f.key] || '');
      results[f.key] = r;
      if (!r.empty) { ok[f.key] = r.ok; given[f.key] = String(answers[f.key] || ''); }
    }
    state.results.set(it.id, results);
    const allOk = s.fields.length > 0 && s.fields.every(f => results[f.key]?.ok);
    const ops = [];
    if (Object.keys(ok).length) ops.push({type: 'check', step: it.id, answers: given, ok, total: s.fields.length});
    if (allOk) ops.push({type: 'self', step: it.id, value: 'got'}, {type: 'rate-act', act: it.act.key, value: 'solid'});
    if (ops.length) push(...ops);
    paint({focus: false});
    const first = s.fields.find(f => !results[f.key]?.ok);
    if (first) frame.querySelector(`[data-field="${CSS.escape(first.key)}"]`)?.focus();
  }
  /** 空格：遮着就揭开；数值自查没做对就揭开答案（记没做出）；只自评的要先自评；其余走下一步（一幕推完就进下一幕）。 */
  function primary() {
    const it = cur();
    if (!it) return;
    const s = it.step, rec = state.record.steps[it.id] || {};
    if (s.act === 'reveal' && !rec.revealed) { reveal(); return; }
    if (s.act === 'check' && !rec.revealed && rec.self !== 'got') { reveal(true); return; }
    if (s.act === 'ask' && !rec.self) return;
    next();
  }
  function toggleAll() { state.all = !state.all; paint({focus: true, reveal: true}); }
  async function setFull(on) {
    p.data.studyFull = on;
    root.classList.toggle('is-sd-full', on);
    clearStatus();
    paint();
    await p.save();
  }
  view.flowEscape = () => {
    if (state.drawer) { state.drawer = false; paint(); return true; }
    if (state.all) { toggleAll(); return true; }
    if (fullNow(p)) { setFull(false).catch(error => new Notice(error.message)); return true; }
    return false;
  };
  /** 「原文 ›」：回翻页阅读器的同一处——这一步的第一行；回忆抽的是上一篇，就开上一篇那一行。 */
  async function openSource(step) {
    const path = step?.raw.from?.path || note.path;
    const line = step ? (step.raw.from ? step.raw.from.line : step.line) : -1;
    await flush();
    const leaf = await openReading(p.app, path, line >= 0 ? {line} : {});
    if (line >= 0) win.setTimeout(() => { const m = p.readingRail?.mountOf?.(leaf); if (m) p.readingRail.jump(m, line); }, 400);
  }
  async function switchNote(path) {
    await flush();
    p.data.studyNote = path;
    await p.save();
    await view.refresh(true);
  }
  async function switchTab(tab) { await flush(); await view.setTab?.(tab); }

  // ---- 键 ----
  function handleKey(event) {
    if (view.tab !== TAB || !frame.isConnected || event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey) return;
    const active = p.app.workspace?.activeLeaf;
    if (active && active.view !== view) return;
    if (doc.querySelector('.modal-container, .menu, .suggestion-container, .prompt')) return;
    const t = event.target;
    if (t && t !== doc.body && !frame.contains(t)) return;
    if (t?.closest?.('input, textarea, select, [contenteditable="true"], .los-formula-pad')) return;
    // 空格在按钮上是按下它。
    if (event.key === ' ' && t?.closest?.('button, a, [role="button"]')) return;
    const it = cur(), s = it?.step, rec = it ? state.record.steps[it.id] || {} : {};
    // 1 / 2 只给揭开了的步和只自评的步；数值自查的对错由机判定，按键盖不掉（7.10.0 的六站盖得掉，评估 P1-3）。
    const judged = s && ((s.act === 'reveal' && rec.revealed) || s.act === 'ask');
    let done = true;
    switch (event.key) {
      case ' ': case 'Enter': primary(); break;
      case 'ArrowRight': next(); break;
      case 'ArrowLeft': prev(); break;
      case 'PageDown': toAct(1); break;
      case 'PageUp': toAct(-1); break;
      case 'h': case 'H': done = hint(); break;
      case 'a': case 'A': toggleAll(); break;
      case '1': if (judged) self('got'); else done = false; break;
      case '2': if (judged) self('miss'); else done = false; break;
      // Obsidian 里 Esc 走 main.js 的按键作用域（view.flowEscape）；没有作用域的环境（夹具）在这里接。
      case 'Escape': done = !p.app.scope && !!view.flowEscape?.(); break;
      default: done = false;
    }
    if (done) event.preventDefault();
  }
  doc.addEventListener('keydown', onKey);

  // ---- 状态栏：浮在窗口右下角会盖住页脚，量出来让开（同练习页的 --pr-foot） ----
  function clearStatus() {
    const bar = doc.querySelector('.status-bar');
    const b = bar?.getBoundingClientRect(), r = root.getBoundingClientRect();
    let h = 0;
    if (b?.height && b.left < r.right && b.right > r.left && b.top < r.bottom && b.bottom > r.top) h = r.bottom - b.top;
    frame.style.setProperty('--sd-foot', `${Math.round(Math.max(0, h))}px`);
  }
  // ---- 窗口三档 ----
  function measure() {
    const w = frame.clientWidth, h = frame.clientHeight;
    frame.classList.toggle('is-narrow', w > 0 && w < NARROW);
    frame.classList.toggle('is-stack', w > 0 && (w < STACK_W || h < STACK_H));
  }

  // ================================================================ 画
  let paper = null, ledgerBox = null;
  function paint({focus = false, reveal: show = false} = {}) {
    const keep = {};
    for (const node of frame.querySelectorAll('[data-scroll]')) keep[node.dataset.scroll] = node.scrollTop;
    state.renders = []; paper = null; ledgerBox = null; savedEl = null;
    frame.replaceChildren();
    frame.classList.toggle('is-marks', !!note.meta.noteMarks);
    frame.classList.toggle('is-drawer', !!state.drawer);
    const it = cur();
    header(it);
    const bd = el(frame, 'div', 'os-sf-bd');
    rail(bd, it);
    paperOf(bd, it);
    plate(bd, it);
    const drawer = btn(bd, state.drawer ? '收起 ›' : '‹ 图', () => { state.drawer = !state.drawer; paint(); }, 'os-sf-drawer');
    drawer.setAttribute('aria-expanded', String(!!state.drawer));
    footer(it);
    measure();
    for (const node of frame.querySelectorAll('[data-scroll]')) if (keep[node.dataset.scroll] != null && !(show && node === paper)) node.scrollTop = keep[node.dataset.scroll];
    // 当前一步露在纸上、本幕的账本露在左栏：渲染完再量（公式、图排好之后高度才对）。
    const card = frame.querySelector('.os-sf-card');
    Promise.all(state.renders).then(() => win.requestAnimationFrame(() => {
      if (show && paper && card?.isConnected) {
        const top = card.offsetTop - paper.offsetTop, room = paper.clientHeight;
        if (top < paper.scrollTop + 8 || top + Math.min(card.offsetHeight, room * 0.7) > paper.scrollTop + room) paper.scrollTop = Math.max(0, top - 72);
      }
      // 账本优先露出本步跨幕调用的式子（is-cited），否则露出本幕最新的一条（is-now），再没有就滚到底。
      if (ledgerBox?.isConnected && show) {
        const cited = ledgerBox.querySelector('.os-sf-dep.is-cited');
        const target = cited || [...ledgerBox.querySelectorAll('.os-sf-dep.is-now')].pop();
        if (!target) ledgerBox.scrollTop = ledgerBox.scrollHeight;
        else {
          const top = target.offsetTop - ledgerBox.offsetTop, room = ledgerBox.clientHeight;
          if (top + target.offsetHeight > ledgerBox.scrollTop + room || top < ledgerBox.scrollTop) ledgerBox.scrollTop = Math.max(0, top + target.offsetHeight - room + 8);
        }
      }
    }));
    // 焦点交给纸，按键才接得住；但工作台不是当前标签页时不抢（在旁边改笔记，每次自动保存都会让这一页重画）。
    const active = p.app.workspace?.activeLeaf;
    if (focus && (!active || active.view === view) && !frame.contains(doc.activeElement)) (paper || frame).focus({preventScroll: true});
  }

  // ---- 页眉：课、篇、研读 · 复习速刷 ｜ 板书页 · 第几幕 · 第几步 ----
  function picker(parent, options, value, onPick, cls, title) {
    const wrap = el(parent, 'span', `os-sd-pick ${cls}`);
    const select = el(wrap, 'select');
    select.setAttribute('aria-label', title); select.title = title;
    for (const [v, text] of options) { const o = el(select, 'option', '', text); o.value = v; }
    select.value = value;
    select.addEventListener('change', () => { Promise.resolve(onPick(select.value)).catch(error => new Notice(error.message)); });
    el(wrap, 'span', 'os-sd-caret', '▾').setAttribute('aria-hidden', 'true');
    return select;
  }
  function header(it) {
    const hd = el(frame, 'header', 'os-sd-hd');
    const left = el(hd, 'div', 'os-sd-g');
    picker(left, courses.map(c => [c.id, `${c.id} ${c.title}`]), course.id, id => {
      const c = courses.find(x => x.id === id);
      return c && switchNote(c.notes[c.notes.length - 1].path);
    }, 'is-course', '换一门课');
    picker(left, course.notes.slice().reverse().map(n => [n.path, noteLabel(n, course)]), entry.path, switchNote, 'is-note', '换一篇');
    modes(left, TAB, switchTab);
    const right = el(hd, 'div', 'os-sd-g');
    if (it) {
      if (pageTag(it.act)) el(right, 'span', 'os-sf-hpage', pageTag(it.act));
      const pill = el(right, 'span', 'os-sf-pill', `${it.act.no} · ${it.act.short}`);
      pill.title = `${it.act.name} · ${it.act.title}`;
      el(right, 'span', 'is-now', `第 ${it.index + 1} / ${it.act.items.length} 步`);
    }
    const full = fullNow(p);
    const exit = btn(right, '', () => setFull(!full), 'os-sd-icon');
    exit.title = full ? '退出铺满（Esc）' : '铺满';
    exit.setAttribute('aria-label', exit.title);
    setIcon?.(exit, full ? 'minimize-2' : 'maximize-2');
  }

  // ---- 页脚：上一步 · 下一步 ｜ 快捷键 ｜ 本幕自评 · 原文 ----
  function footer(it) {
    const ft = el(frame, 'footer', 'os-sd-ft');
    const nav = el(ft, 'div', 'os-sd-g');
    const {prev: a, next: b} = SF.neighbors(flow, it);
    const back = btn(nav, '‹ 上一步', prev, 'os-sd-nb'); back.disabled = !a;
    const fwd = btn(nav, b ? (b.act !== it.act ? `${b.act.name} ›` : '下一步 ›') : '推完了', next, 'os-sd-nb');
    fwd.disabled = !b;
    const s = it.step, rec = state.record.steps[it.id] || {}, t = SF.textOf(s);
    let keys;
    if (state.all) keys = ['A 回到一步一步', '←→ 上下步', 'PgUp / PgDn 上下幕'];
    else if (s.act === 'check') keys = ['Enter 检查', '⌨ 公式键盘', '空格 揭开答案'];
    else if (s.act === 'reveal' && !rec.revealed) keys = ['空格 揭开', ...(canHint(s) ? ['H 提示'] : []), 'A 本幕全文', '←→ 上下步'];
    else if (s.act === 'reveal' || s.act === 'ask') keys = [`1 ${t.got.replace(/ ✓$/, '')}`, `2 ${t.miss.replace(/ ✗$/, '')}`, '空格 下一步'];
    else keys = ['空格 下一步', 'A 本幕全文', 'PgUp / PgDn 上下幕'];
    el(ft, 'div', 'os-sd-keys', keys.join('　·　'));
    const right = el(ft, 'div', 'os-sd-g');
    savedEl = el(right, 'span', `os-sf-unsaved${state.unsaved ? ' is-on' : ''}`, '未保存');
    savedEl.title = '研读记录还没写进库里，下一步会再试';
    el(right, 'span', 'os-sd-ft-cap', '本幕自评');
    const rating = (state.record.acts?.[it.act.key] || {}).rating;
    for (const level of SM.LEVELS) {
      const b2 = btn(right, SM.LEVEL_LABEL[level], () => rateAct(level), `os-sd-sa${rating === level ? ' is-on' : ''}`);
      b2.setAttribute('aria-pressed', String(rating === level));
    }
    btn(right, '原文 ›', () => openSource(s), 'os-sd-lnk');
  }

  // ---- 左栏：幕轨 + 公式与依据账本 ----
  function rail(bd, it) {
    const nav = el(bd, 'nav', 'os-sf-rail');
    nav.setAttribute('aria-label', '幕与账本');
    const top = el(nav, 'div', 'os-sf-top');
    top.dataset.scroll = 'sf-acts';
    const cap = el(top, 'div', 'os-sd-cap os-sf-cap');
    el(cap, 'span', '', `课堂叙事 · ${flow.acts.filter(a => a.kind === 'core').length} 幕`);
    el(cap, 'span', '', '照讲课顺序');
    const list = el(top, 'div', 'os-sf-acts');
    for (const a of flow.acts) {
      const st = SF.actStatus(a, state.record), now = a === it.act;
      const b = btn(list, '', () => go(now ? a.items[0] : SF.entryOf(a, state.record)), `os-sf-act${now ? ' is-cur' : st.passed ? ' is-done' : ''}${st.miss ? ' is-bad' : ''}`);
      b.title = `${a.name} · ${a.title}`;
      el(b, 'span', 'os-sf-no', a.no);
      el(b, 'span', 'os-sf-at', a.short);
      const badge = now ? `${it.index + 1} / ${st.total}` : st.passed ? (st.miss ? `✓ · ✗ ${st.miss}` : '✓') : st.visited ? `${st.done} / ${st.total}` : `${st.total} 步`;
      el(b, 'span', 'os-sf-badge', badge);
      if (now) b.setAttribute('aria-current', 'step');
    }
    const box = el(nav, 'div', 'os-sf-ledger');
    box.dataset.scroll = 'sf-ledger';
    const lc = el(box, 'div', 'os-sd-cap os-sf-cap');
    el(lc, 'span', '', '公式与依据');
    el(lc, 'span', 'os-sf-blue', '蓝线 = 本幕');
    const entries = SF.ledgerOf(flow, it, state.record);
    if (!entries.length) el(box, 'p', 'os-sd-faint', '学过的式子和本课依据，一条一条记在这里；遮着没揭开的不记。');
    let last = null;
    for (const e of entries) {
      if (e.item.act !== last) { last = e.item.act; el(box, 'div', 'os-sf-lact', `${last.no} · ${last.short}`); }
      const dep = el(box, 'div', `os-sf-dep${e.now ? ' is-now' : ''}${e.cited ? ' is-cited' : ''}`);
      const dh = el(dep, 'div', 'os-sf-dh');
      btn(dh, SM.labelOf(e.item.step, 14), () => go(e.item), 'os-sf-dn').title = '回到这一步';
      const baseTag = e.item.eqs ? `(${e.item.eqs[e.item.eqs.length - 1]})` : e.item.step.raw.role === 'term' ? '依据' : '';
      const tag = e.cited ? `本步调用${e.item.act.page ? ` · 板书 ${e.item.act.page}` : baseTag ? ` · ${baseTag}` : ''}` : baseTag;
      if (tag) el(dh, 'span', 'os-sf-dt', tag);
      if (e.tex) dep.appendChild(md(`led:${e.item.id}`, `$${e.tex}$`, 'is-inline os-sf-de'));
      else if (e.gist) el(dep, 'div', 'os-sf-dg', clip(e.gist.replace(/\*\*|==|\$/g, ''), 40));
    }
    ledgerBox = box;
  }

  // ---- 纸 ----
  function refOf(it) {
    const figs = [...new Set(it.step.figures.map(f => captionOf(f).no))].filter(x => x !== '图');
    return figs.join(' · ');
  }
  const slotKey = (itId, sl) => sl.id || `${itId}:slot:${sl.index}`;
  const optKey = opt => (typeof opt === 'object' && opt ? opt.key || opt.tex || opt.label : String(opt));
  const isOptOk = (sl, opt) => (typeof opt === 'object' && opt ? !!opt.ok : opt === sl.answer);
  const isSlotDone = (itId, sl) => {
    const pk = state.slotPicks.get(slotKey(itId, sl));
    if (pk == null) return false;
    return pk === sl.answer || (sl.options || []).some(o => optKey(o) === pk && isOptOk(sl, o));
  };
  const allSlotsDone = (itId, s) => !s.slots?.length || s.slots.every(sl => isSlotDone(itId, sl));
  function slotOptMarkdown(opt) {
    if (typeof opt !== 'object' || !opt) return /\\|_|\^/.test(String(opt)) ? `$${opt}$` : String(opt);
    if (opt.tex === '+' || opt.tex === '-') return opt.label || opt.text || opt.tex;
    if (opt.label && opt.tex && opt.label.startsWith(opt.tex) && opt.label.length > opt.tex.length) {
      return `$${opt.tex}$${opt.label.slice(opt.tex.length)}`;
    }
    return opt.tex && /\\|_|\^/.test(opt.tex) ? `$${opt.tex}$` : (opt.label || opt.text || opt.tex);
  }
  function renderAutoChallenge(parent, ch, it) {
    const stemId = ch.stem?.id || ch.stemStep?.id || ch.stemStepId;
    const cst = state.challenges.get(ch.id) || {picked: '', passed: false, collapsed: false, forceOpen: false};
    const inStage2 = it.id !== stemId;
    const okOpt = ch.correct || ch.options.find(o => o.ok) || ch.options[0];
    if (state.all || (cst.passed && cst.collapsed) || (inStage2 && !cst.forceOpen)) {
      const fold = el(parent, 'div', `os-sf-ch-fold${cst.passed ? ' is-pass' : ''}`);
      const cleanSummary = String(okOpt.text || ch.judgment || okOpt.label || '')
        .replace(/\$[^$\n]+\$/g, m => m.replace(/^\$|\$$/g, '').replace(/\\[a-zA-Z]+\s*/g, '').replace(/[{}]/g, ''))
        .replace(/\$|\*\*|==/g, '').trim();
      const summary = clip(ch.pitfallHead ? `辨析「${ch.pitfallHead}」· ${cleanSummary}` : cleanSummary, 44);
      el(fold, 'span', 'os-sf-ch-ok', `${cst.passed ? '✓ 独立微过招已通过' : '⚡ 独立推演微过招'}：${summary}`);
      btn(fold, '展开微过招 ▾', () => {
        state.challenges.set(ch.id, {...cst, collapsed: false, forceOpen: true});
        paint();
      }, 'os-sf-ch-toggle');
      return;
    }
    const box = el(parent, 'div', `os-sf-challenge${cst.passed ? ' is-pass' : cst.picked ? ' is-err' : ''}`);
    const hd = el(box, 'div', 'os-sf-ch-hd');
    el(hd, 'b', '', '⚡ 独立推演微过招');
    el(hd, 'span', '', ch.prompt);
    if (cst.passed || inStage2) {
      btn(hd, '收起 ▴', () => {
        state.challenges.set(ch.id, {...cst, collapsed: true, forceOpen: false});
        paint();
      }, 'os-sf-ch-toggle');
    }
    const opts = el(box, 'div', 'os-sf-ch-opts');
    for (const opt of ch.options) {
      const picked = cst.picked === opt.key;
      const cls = `os-sf-ch-opt${picked ? (opt.ok ? ' is-ok' : ' is-bad') : ''}`;
      const b = btn(opts, '', () => {
        state.challenges.set(ch.id, {picked: opt.key, passed: opt.ok, collapsed: opt.ok, forceOpen: !opt.ok});
        paint();
      }, cls);
      el(b, 'span', 'os-sf-ch-key', opt.key);
      label(b, `ch:${ch.id}:${opt.key}`, opt.label, 'os-sf-ch-txt');
    }
    if (cst.picked) {
      const curOpt = ch.options.find(o => o.key === cst.picked);
      if (curOpt) {
        const fb = el(box, 'div', `os-sf-ch-fb ${curOpt.ok ? 'is-ok' : 'is-bad'}`);
        label(fb, `chfb:${ch.id}:${curOpt.key}`, `${curOpt.ok ? '✓ ' : '✗ '}${curOpt.reason}`, 'os-sf-ch-fbt');
      }
    }
  }
  function renderSlotAssembly(box, it) {
    const s = it.step, slots = s.slots || [];
    if (!slots.length) return false;
    if (allSlotsDone(it.id, s)) {
      const doneBar = el(box, 'div', 'os-sf-slot-done');
      el(doneBar, 'span', '', `✓ 关键式槽位拼装已就位（${slots.map(sl => sl.label.replace(/\?$/, '')).join(' · ')}）`);
      return false;
    }
    const wrap = el(box, 'div', 'os-sf-slots');
    const hd = el(wrap, 'div', 'os-sf-slot-hd');
    el(hd, 'b', '', '🧩 关键式槽位拼装');
    el(hd, 'span', '', '选出每一处物理槽位，拼出完整方程');
    btn(hd, '直接展开推导', () => {
      for (const sl of slots) state.slotPicks.set(slotKey(it.id, sl), sl.answer);
      if (s.act === 'reveal') reveal(); else paint({focus: true});
    }, 'os-sd-btn os-sf-slot-skip');
    wrap.appendChild(md(`sloteq:${it.id}`, `$$\n${slots[0].maskedTex}\n$$`, 'os-sf-slot-math'));
    for (const sl of slots) {
      const sk = slotKey(it.id, sl);
      const picked = state.slotPicks.get(sk);
      const isOk = isSlotDone(it.id, sl);
      const row = el(wrap, 'div', 'os-sf-slot-row');
      el(row, 'span', 'os-sf-slot-lbl', sl.label.startsWith('(') ? sl.label : `(${sl.index}) ${sl.label}`);
      const pills = el(row, 'div', 'os-sf-slot-pills');
      for (const opt of sl.options) {
        const ok = isOptOk(sl, opt), okVal = optKey(opt);
        const on = picked === okVal || (ok && isOk);
        const b = btn(pills, '', () => {
          state.slotPicks.set(sk, okVal);
          if (allSlotsDone(it.id, s)) {
            push({type: 'reveal', step: it.id}, {type: 'self', step: it.id, value: 'got'});
          }
          paint({focus: true});
        }, `os-sf-slot-pill${on ? (ok ? ' is-ok' : ' is-bad') : ''}`);
        const mdText = slotOptMarkdown(opt);
        if (/\$/.test(mdText)) b.appendChild(md(`slopt:${sk}:${okVal}`, mdText, 'is-inline'));
        else b.textContent = mdText;
      }
      if (picked != null) {
        const fb = el(wrap, 'div', `os-sf-slot-fb ${isOk ? 'is-ok' : 'is-bad'}`);
        label(fb, `slfb:${sk}:${picked}`, `${isOk ? '✓ ' : '✗ '}${sl.reason}`, 'os-sf-slot-fbt');
      }
    }
    return true;
  }
  function paperOf(bd, it) {
    paper = el(bd, 'main', 'os-sf-paper');
    paper.dataset.scroll = 'sf-paper'; paper.tabIndex = -1;
    const act = it.act;
    // 本课要回答：序幕、第一幕和终幕顶上各摆一次——开头立题，结尾回到它。
    if (flow.question && (act.index <= 1 || act.kind === 'fin')) {
      const q = el(paper, 'div', 'os-sf-q');
      el(q, 'b', '', flow.question.kind === 'ask' ? (act.kind === 'fin' ? '回到本课问题' : '本课要回答') : '本课摘要');
      q.appendChild(md('q', flow.question.text, 'is-inline os-sf-qt'));
      if (flow.question.from) el(q, 'span', 'os-sf-qs', `取自「${flow.question.from}」`);
    }
    const sec = el(paper, 'div', 'os-sf-sec');
    const t = el(sec, 'div', 'os-sf-st');
    el(t, 'span', 'os-sf-sk', act.name);
    label(t, `act:${act.key}`, act.title, 'os-sf-sn');
    const tag = pageTag(act) || (act.kind === 'pro' ? '课前' : act.kind === 'fin' ? '课后' : '');
    if (tag) el(sec, 'span', 'os-sf-tag', tag);
    if (act.intro && (it.index === 0 || state.all)) paper.appendChild(md(`intro:${act.key}`, act.intro, 'os-sd-how'));
    if (state.all) el(paper, 'div', 'os-sd-how', '本幕全文：照原文摆开，不遮不压　·　再按 A 回到一步一步');
    const stream = el(paper, 'div', 'os-sf-stream');
    const sv = SF.streamOf(flow, it, state.record, {all: state.all, unfold: state.unfold === act.key});
    const ch = SF.autoChallengeOf(act, flow);
    if (sv.folded) {
      const f = sv.folded;
      const fold = btn(stream, '', () => { state.unfold = act.key; paint(); }, 'os-sf-row os-sf-fold');
      el(fold, 'span', 'os-sf-rn', '…');
      el(fold, 'span', 'os-sf-rb', `前面 ${f.count} 步　${[f.done ? `✓ ${f.done}` : '', f.miss ? `✗ ${f.miss}` : '', f.skip ? `没学 ${f.skip}` : ''].filter(Boolean).join(' · ')}`);
      el(fold, 'span', 'os-sf-rr', '展开 ›');
    }
    let group = act.title;
    for (const r of sv.rows) {
      // 序幕、终幕里是好几个小节，换小节时写一行小节名；一幕里的小节（节中的四级标题）同样。
      const g = r.item.step.group.title;
      if (g !== group) { group = g; if (g && g !== '篇首') el(stream, 'div', 'os-sf-sub', SM.shortTitle(g)); }
      if (r.show === 'current') card(stream, r.item);
      else if (r.show === 'full') fullRow(stream, r.item, r.miss);
      else compactRow(stream, r.item, r.show, r.miss);
      if (ch && r.item.id === (ch.stem?.id || ch.stemStep?.id || ch.stemStepId)) renderAutoChallenge(stream, ch, it);
    }
    if (sv.rest) el(stream, 'div', 'os-sf-rest', `本幕还有 ${sv.rest} 步${sv.asks ? `，${sv.asks} 处要先想再揭开` : ''}　·　后面的不提前露`);
    if (sv.end) actEnd(stream, act);
  }
  /** 学过的步压成一行：步号 ✓ / ✗，标签，结果式（没有式子就是头一句），图号。跳过没学的灰着写「没学」。点一行回到那一步。 */
  function compactRow(parent, it, show, miss) {
    const row = btn(parent, '', () => go(it), `os-sf-row${show === 'skip' ? ' is-skip' : ''}${miss ? ' is-bad' : ''}`);
    row.dataset.step = it.id; row.title = '回到这一步';
    el(row, 'span', 'os-sf-rn', `${it.index + 1} ${show === 'skip' ? '·' : miss ? '✗' : '✓'}`);
    const main = el(row, 'span', 'os-sf-rb');
    const headText = show === 'skip' && it.step.raw.role === 'pitfall' ? '案例诊断' : (it.step.parts.head || SM.labelOf(it.step, 30));
    label(main, `row:${it.id}:${show === 'skip' ? 'skip' : 'done'}`, headText, 'os-sf-rl');
    // 头一句是列表项的（「1. 先说研究对象……」）去掉记号：渲染成列表就撑成两行了。
    const one = String(it.step.parts.one || '').replace(/^\s*(?:[-*+]|\d+[.)])\s+(?:\[.\]\s+)?/, '');
    if (show === 'skip') el(main, 'span', 'os-sf-ro', '没学，点了回去');
    else if (one) main.appendChild(md(`one:${it.id}`, one, 'is-inline os-sf-ro'));
    const ref = refOf(it);
    el(row, 'span', 'os-sf-rr', ref);
  }
  /** 本幕全文里的一步：标签 + 全文，不遮。 */
  function fullRow(parent, it, miss) {
    const isStem = it.step.raw.role === 'stem';
    const box = el(parent, 'div', `os-sf-full${isStem ? ' is-stem' : ''}${miss ? ' is-bad' : ''}`);
    box.dataset.step = it.id;
    cardHead(box, it, {open: true});
    bodyOf(box, it);
  }
  function cardHead(box, it, {open = false} = {}) {
    const s = it.step;
    // 回忆抽的是上一篇：标签上面一行小字写从哪来（「10-27 · 从主矢主矩回到具体研究对象」）。
    const from = s.raw.role === 'recall' && s.raw.from;
    if (from) el(box, 'div', 'os-sd-src', [String(from.date || '').slice(5), from.heading, from.number ? `第 ${from.number} 问` : ''].filter(Boolean).join(' · '));
    const ch = el(box, 'div', 'os-sf-ch');
    const ct = el(ch, 'div', 'os-sf-ct');
    el(ct, 'span', 'os-sf-cn', String(it.index + 1));
    const isPitfall = s.raw.role === 'pitfall';
    const isRevealed = open || state.all || !!(state.record.steps[it.id] || {}).revealed;
    if (isPitfall && !isRevealed) {
      el(ct, 'span', 'os-sf-cl is-diag', '靶 · 案例诊断：请指出下方推导或断言错在哪一步');
    } else {
      const lbl = el(ct, 'span', `os-sf-cl${isPitfall ? ' is-wrong' : ''}`);
      label(lbl, `${it.id}:rev`, s.parts.head || SM.labelOf(s, 40));
      if (s.parts.original) el(lbl, 'span', 'os-sd-orig', `（${s.parts.original}）`);
    }
    const tags = [SF.kindOf(s), it.eqs ? `式 ${it.eqs.map(n => `(${n})`).join('')}` : '', refOf(it)].filter(Boolean).join(' · ');
    el(ch, 'span', 'os-sf-tag', tags);
  }
  /** 当前一步：一张蓝框卡。照读的全文；遮着的露标签、式子的步骤标签，虚框留出揭开后的高度；揭开后问一句自评。 */
  function card(parent, it) {
    const s = it.step, rec = state.record.steps[it.id] || {};
    const box = el(parent, 'div', `os-sf-card${SM.isMiss(s, state.record) ? ' is-bad' : ''}`);
    box.dataset.step = it.id;
    cardHead(box, it);
    if (state.all) { bodyOf(box, it); return box; }
    if (s.act === 'read') {
      if (!rec.revealed && s.slots?.length && renderSlotAssembly(box, it)) return box;
      bodyOf(box, it);
      return box;
    }
    const t = SF.textOf(s);
    if (s.act === 'ask') { say(box, it, t, {again: false}); return box; }
    if (s.act === 'check') { checkBox(box, it, rec); return box; }
    if (!rec.revealed) { masked(box, it, t); return box; }
    box.classList.add('is-open');
    bodyOf(box, it);
    say(box, it, t, {again: true});
    return box;
  }
  function masked(box, it, t) {
    const s = it.step;
    const mask = el(box, 'div', 'os-sd-mask');
    // 易错：未揭开时把错误公式或错误断言前置在红框内供诊断，而把「少一个余弦」等剧透标题遮住。
    if (s.raw.role === 'pitfall') {
      const pbox = el(mask, 'div', 'os-sf-pitfall-box');
      el(pbox, 'span', 'os-sf-pitfall-tag', '待诊断错例');
      pbox.appendChild(md(`pwrong:${it.id}`, pitfallWrongText(s), 'is-inline os-sd-wrong'));
    }
    if (s.slots?.length) renderSlotAssembly(mask, it);
    for (const cue of s.parts.cues) el(mask, 'div', 'os-sd-cue', cue);
    if (state.hints.has(it.id)) {
      const h = el(mask, 'div', 'os-sd-hint');
      el(h, 'span', 'os-sd-hl', '提示');
      h.appendChild(md(`hint:${it.id}`, s.parts.hint, 'is-inline'));
    }
    const ghost = el(mask, 'div', 'os-sd-ghost');
    ghost.setAttribute('aria-hidden', 'true');
    if (s.parts.body) ghost.appendChild(md(`body:${it.id}`, s.parts.body));
    const bar = el(mask, 'div', 'os-sd-mbar');
    el(bar, 'span', 'os-sd-p', t.prompt);
    if (s.station === 'know') btn(bar, '说不出，直接看', () => reveal(true), 'os-sd-btn');
    if (canHint(s)) btn(bar, state.hints.has(it.id) ? '收起提示' : '提示', () => hint(), 'os-sd-btn').append(...(state.hints.has(it.id) ? [] : [kbd('H')]));
    btn(bar, '揭开', () => reveal(), 'os-sd-btn is-pri').append(kbd('空格'));
  }
  /** 揭开后的正文。易错：开头的错式单独排一行红字波浪线，再给「理由」及关联步骤回跳按钮；自查给「答」。 */
  function bodyOf(main, it) {
    const s = it.step;
    if (!s.parts.body) return;
    if (s.slots?.length && allSlotsDone(it.id, s)) {
      const doneBar = el(main, 'div', 'os-sf-slot-done');
      el(doneBar, 'span', '', `✓ 关键式槽位拼装已就位（${s.slots.map(sl => sl.label.replace(/\?$/, '')).join(' · ')}）`);
    }
    const pitfall = s.raw.role === 'pitfall';
    const asked = s.raw.role === 'question' || s.raw.question;
    if (!pitfall && !asked) { main.appendChild(md(`body:${it.id}`, s.parts.body)); return; }
    const wrong = pitfall && /^\s*\$([^$\n]+)\$/.exec(s.parts.body);
    if (wrong) main.appendChild(md(`wrong:${it.id}`, `$${wrong[1]}$`, 'os-sd-wrong'));
    const box = el(main, 'div', 'os-sd-why');
    el(box, 'span', 'os-sd-hl', pitfall ? '理由' : '答');
    box.appendChild(md(`body:${it.id}`, s.parts.body));
    if (pitfall) {
      const match = SF.matchSourceStep(it, flow);
      if (match) {
        const backRow = el(main, 'div', 'os-sf-src-jump');
        btn(backRow, `↺ 回到关联步骤：${match.label} ›`, () => go(match.item), 'os-sd-btn os-sf-back-src');
      }
    }
  }
  /** 揭开后问一句：推出来了吗 / 说出来了吗 / 答上了吗。选过的那个按下去；没想到的标红，终幕的图版列出来。 */
  function say(main, it, t, {again}) {
    const rec = state.record.steps[it.id] || {};
    const bar = el(main, 'div', 'os-sd-say');
    el(bar, 'span', 'os-sd-p', t.ask);
    const got = btn(bar, t.got.replace(/ ✓$/, ''), () => self('got'), `os-sd-btn${rec.self === 'got' ? ' is-on' : ''}`);
    got.append(kbd('1'));
    const miss = btn(bar, t.miss.replace(/ ✗$/, ''), () => self('miss'), `os-sd-btn${rec.self === 'miss' ? ' is-on is-bad' : ''}`);
    miss.append(kbd('2'));
    got.setAttribute('aria-pressed', String(rec.self === 'got')); miss.setAttribute('aria-pressed', String(rec.self === 'miss'));
    el(bar, 'span', `os-sd-p os-sd-push${rec.self === 'miss' ? ' is-bad' : ''}`, rec.self === 'miss' ? '标红了，终幕回来再看' : '');
    if (again) btn(bar, '再遮上', hide, 'os-sd-btn');
  }
  /** 数值自查：题面里要填的值换成带号的空框，底下一个号一个空；检查交给机判，首次作答记进记录。 */
  function checkBox(main, it, rec) {
    const s = it.step, results = state.results.get(it.id) || {}, answers = state.inputs.get(it.id) || {};
    const shown = rec.revealed || rec.self === 'got';
    main.appendChild(shown ? md(`body:${it.id}`, s.parts.body) : md(`ask:${it.id}`, SM.maskValues(s.parts.body, s.fields)));
    const grid = el(main, 'div', 'os-sd-ans');
    s.fields.forEach((f, i) => {
      const r = results[f.key];
      const cell = el(grid, 'label', `os-sd-inp${r ? (r.ok ? ' is-ok' : r.empty ? '' : ' is-bad') : ''}`);
      el(cell, 'span', 'os-sd-box', String(i + 1));
      if (f.words) el(cell, 'span', 'os-sd-lhs', `${f.lhs} =`);
      else cell.appendChild(md(`lhs:${it.id}:${f.key}`, `$${f.lhs}=$`, 'is-inline os-sd-lhs'));
      const input = el(cell, 'input');
      input.type = 'text'; input.value = answers[f.key] || '';
      input.dataset.field = f.key; input.setAttribute('data-math-input', 'expression');
      input.setAttribute('aria-label', `${f.words ? f.lhs : `第 ${i + 1} 空`}${f.unit ? '，单位见右边' : ''}`);
      input.autocomplete = 'off'; input.spellcheck = false;
      input.addEventListener('input', () => { const a = state.inputs.get(it.id) || {}; a[f.key] = input.value; state.inputs.set(it.id, a); });
      input.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); check(); } });
      if (f.unit) cell.appendChild(md(`unit:${it.id}:${f.key}`, `$${f.unit}$`, 'is-inline os-sd-unit'));
      el(cell, 'span', 'os-sd-ck', r ? (r.ok ? '✓' : r.empty ? '' : '✗') : '');
    });
    const bar = el(main, 'div', 'os-sd-say');
    const first = state.record.checks[it.id]?.first;
    const okCount = s.fields.filter(f => results[f.key]?.ok).length;
    const status = Object.keys(results).length
      ? [`${okCount} / ${s.fields.length} 与笔记一致`, ...s.fields.filter(f => results[f.key]?.error).slice(0, 1).map(f => results[f.key].error), first ? '首次作答已记' : '']
      : ['可以写式子：12.5√3、480/π；√ 和 π 在 ⌨ 公式键盘里', first ? '首次作答已记' : ''];
    el(bar, 'span', 'os-sd-p', status.filter(Boolean).join('　·　'));
    if (!shown) btn(bar, '揭开答案', () => reveal(true), 'os-sd-btn');
    if (shown || okCount === s.fields.length) btn(bar, it.index === it.act.items.length - 1 ? '本幕小结 ↓' : '下一步 ›', () => (it.index === it.act.items.length - 1 ? paint({focus: true}) : next()), 'os-sd-btn');
    btn(bar, '检查', check, 'os-sd-btn is-pri').append(kbd('Enter'));
  }
  /** 一幕推完：这一幕的 ==结论==、标红的（点了回去）、本幕自评、去下一幕。 */
  function actEnd(parent, act) {
    const st = SF.actStatus(act, state.record);
    const box = el(parent, 'div', 'os-sf-end');
    const hd = el(box, 'div', 'os-sf-eh');
    el(hd, 'b', '', `${act.name}推完`);
    el(hd, 'span', '', [`${st.total} 步`, st.miss ? `标红 ${st.miss} 处` : '没有标红'].join('　·　'));
    const marks = SF.conclusionsOf(act);
    if (act.summary) box.appendChild(md(`summary:${act.key}`, act.summary, 'os-sf-em'));
    if (marks.length) box.appendChild(md(`end:${act.key}`, marks.map(c => `==${c}==`).join('\n\n'), 'os-sf-em'));
    const red = act.items.filter(x => SM.isMiss(x.step, state.record));
    if (red.length) {
      const list = el(box, 'div', 'os-sf-reds');
      for (const x of red) btn(list, `✗ ${SM.labelOf(x.step, 18)} ›`, () => go(x), 'os-sf-red');
    }
    const bar = el(box, 'div', 'os-sd-say');
    el(bar, 'span', 'os-sd-p', '本幕自评');
    for (const level of SM.LEVELS) {
      const b = btn(bar, SM.LEVEL_LABEL[level], () => rateAct(level, false), `os-sd-btn${st.rating === level ? ' is-on' : ''}`);
      b.setAttribute('aria-pressed', String(st.rating === level));
    }
    const after = flow.acts[act.index + 1];
    if (after) btn(bar, `${after.name} · ${clip(after.short, 12)} ›`, () => go(SF.entryOf(after, state.record)), 'os-sd-btn is-pri os-sd-push').append(kbd('空格'));
    else btn(bar, '全篇推完 · 去复习速刷 ›', () => switchTab('notereview'), 'os-sd-btn is-pri os-sd-push');
  }

  // ---- 图版 ----
  function figureBlock(parent, f, cls, {big = false, unlocked = true} = {}) {
    const c = captionOf(f);
    const ph = el(parent, 'div', `os-sd-ph ${cls}`.trim());
    el(ph, 'b', '', c.no); el(ph, 'span', '', c.text);
    if (big) btn(ph, '放大 ⤢', () => new FigureModal(p.app, f, note.path).open(), 'os-sd-z');
    const fig = md(`fig:${f.line}:${f.link}`, f.markdown, 'os-sd-fig');
    maskSvgSpoilers(fig, unlocked);
    // 渲染好的图会在每次换步时挪来挪去，点击只挂一次。
    if (!fig.dataset.zoom) { fig.dataset.zoom = '1'; fig.addEventListener('click', () => new FigureModal(p.app, f, note.path).open()); }
    parent.appendChild(fig);
    return fig;
  }
  function plate(bd, it) {
    const aside = el(bd, 'aside', 'os-sf-plate');
    aside.dataset.scroll = 'sf-plate';
    aside.setAttribute('aria-label', '图版');
    const pl = SF.plateOf(flow, it, state.record, {all: state.all});
    const rec = state.record.steps[it.id] || {};
    const slotsDone = allSlotsDone(it.id, it.step);
    const ch = SF.autoChallengeOf(it.act, flow);
    const onStem = ch && it.id === (ch.stem?.id || ch.stemStep?.id || ch.stemStepId);
    const chPassed = !onStem || !!state.challenges.get(ch.id)?.passed;
    const stepUnlocked = state.all || !!rec.revealed || rec.self === 'got' || (it.step.act === 'read' && slotsDone);
    const widgetUnlocked = stepUnlocked || (it.step.act === 'check' && chPassed);
    if (it.act.widget) {
      SW.renderWidget(aside, it.act.widget, {
        act: it.act,
        item: it,
        isChallenge: !widgetUnlocked || !chPassed,
        state: state.widgets,
        onChange: () => paint(),
      });
    }
    if (pl.figures.length > 1) {
      const pick = state.figPick.get(it.act.key);
      const activeIdx = pick && pick.stepId === it.id && pick.idx >= 0 && pick.idx < pl.figures.length ? pick.idx : pl.figures.length - 1;
      const sb = el(aside, 'div', 'os-sf-storyboard');
      sb.setAttribute('role', 'tablist');
      sb.setAttribute('aria-label', '图版分镜切换');
      pl.figures.forEach((f, i) => {
        if (i > 0) el(sb, 'span', 'os-sf-sb-arr', '→').setAttribute('aria-hidden', 'true');
        const c = captionOf(f);
        const shortText = c.text ? `${c.no} · ${clip(c.text.replace(/图$/, ''), 8)}` : c.no;
        const b = btn(sb, shortText, () => {
          state.figPick.set(it.act.key, {stepId: it.id, idx: i});
          paint();
        }, `os-sf-sb-btn${i === activeIdx ? ' is-on' : ''}`);
        b.title = `${c.no}　${c.text}`;
        b.setAttribute('aria-selected', String(i === activeIdx));
      });
      const active = pl.figures[activeIdx];
      const unlocked = activeIdx < pl.figures.length - 1 ? true : stepUnlocked;
      figureBlock(aside, active, 'is-cur', {big: true, unlocked}).classList.add('is-one');
      if (active.read) aside.appendChild(md(`read:${active.line}`, active.read, 'os-sd-rd'));
      known(aside, pl.known);
      return;
    }
    if (pl.figures.length) {
      const f = pl.figures[0];
      figureBlock(aside, f, '', {big: true, unlocked: stepUnlocked}).classList.add('is-one');
      if (f.read) aside.appendChild(md(`read:${f.line}`, f.read, 'os-sd-rd'));
    } else if (it.act.kind === 'pro') return proPlate(aside);
    else if (it.act.kind === 'fin') return finPlate(aside);
    else boardPlate(aside, it.act);
    known(aside, pl.known);
  }
  /** 本幕推出来的带号式子（揭开过的）。 */
  function known(aside, list) {
    if (!list.length) return;
    const box = el(aside, 'div', 'os-sd-known');
    el(box, 'div', 'os-sd-cap', '本幕已推出');
    for (const k of list) {
      const line = el(box, 'div', 'os-sd-kn');
      el(line, 'span', 'os-sd-no', `(${k.n})`);
      line.appendChild(md(`known:${k.item.id}:${k.n}`, `$$\n${k.tex}\n$$`, 'os-sd-kf'));
    }
  }
  /** 板书页码条：页码、各段内容在第几页；这一幕讲在哪几页的页码描深。 */
  function board(aside, act) {
    const map = SM.boardMap(route);
    if (!map) return false;
    const on = new Set(act ? SF.pagesOf(act.page) : []);
    const ph = el(aside, 'div', 'os-sd-ph');
    el(ph, 'b', '', '板书'); el(ph, 'span', '', on.size ? `这一幕在第 ${act.page.replace(/^p\./, '')} 页` : `${note.meta.date}　共 ${map.pages} 页`);
    if (map.pdf) btn(ph, '打开原件 ›', () => p.app.workspace.openLinkText(map.pdf, note.path, 'tab'), 'os-sd-z');
    const grid = el(aside, 'div', 'os-sd-pmap');
    grid.style.setProperty('--sd-pages', String(map.pages));
    const blank = new Set(map.segments.filter(x => /空白/.test(x.text)).flatMap(x => Array.from({length: x.to - x.from + 1}, (_, k) => x.from + k)));
    for (let k = 1; k <= map.pages; k++) {
      const pg = btn(grid, `p.${k}`, () => p.app.workspace.openLinkText(`${map.pdf}#page=${k}`, note.path, 'tab'), `os-sd-pg${blank.has(k) ? ' is-blank' : ''}${on.has(k) ? ' is-on' : ''}`);
      pg.style.gridColumn = String(k); pg.disabled = !map.pdf;
    }
    map.segments.forEach((x, i) => {
      const hit = [...on].some(k => k >= x.from && k <= x.to);
      const bar = el(grid, 'div', `os-sd-pbar${/空白/.test(x.text) ? ' is-blank' : ''}${on.size && !hit ? ' is-off' : ''}`);
      bar.style.gridColumn = `${x.from}/${x.to + 1}`; bar.style.gridRow = String(i + 2);
      const text = el(grid, 'div', `os-sd-ptx${on.size && !hit ? ' is-off' : ''}`, x.text);
      text.style.gridColumn = `${x.from}/${map.pages + 1}`; text.style.gridRow = String(i + 2);
    });
    return true;
  }
  /** 没有图的一幕：板书页码条；这一幕在原文里的小节和步（点了跳过去）。 */
  function boardPlate(aside, act) {
    board(aside, act);
    const ph = el(aside, 'div', 'os-sd-ph is-gap');
    el(ph, 'b', '', `本幕 ${act.items.length} 步`); el(ph, 'span', '', '学过的标 ✓，后面的不露');
    btn(ph, '原文 ›', () => openSource(act.items[0].step), 'os-sd-z');
  }
  /** 序幕：板书页码条、笔记顶上的入口、材料说明（日期、范围、整理说明——不当一步，在这儿对着读）、接的是哪两篇。 */
  function proPlate(aside) {
    board(aside, null);
    if (route.head.links) {
      const ph = el(aside, 'div', 'os-sd-ph is-gap');
      el(ph, 'b', '', '入口'); el(ph, 'span', '', '笔记顶上那一行');
      aside.appendChild(md('head:links', route.head.links.markdown, 'os-sd-nx'));
    }
    if (state.data.previous.length) {
      const ph = el(aside, 'div', 'os-sd-ph is-gap');
      el(ph, 'b', '', '接的是哪两篇');
      for (const prevNote of state.data.previous.slice().reverse()) {
        const row = el(aside, 'div', 'os-sd-nx');
        el(row, 'span', 'os-sd-nk', prevNote.date.slice(5));
        const gist = SM.firstSentence(prevNote.summary || '');
        el(row, 'span', 'os-sf-pv', gist ? clip(gist, 44) : prevNote.name);
        btn(row, '原文 ›', () => openReading(p.app, prevNote.path), 'os-sd-lnk');
      }
    }
    if (flow.materials.length) {
      const ph = el(aside, 'div', 'os-sd-ph is-gap');
      el(ph, 'b', '', '材料说明'); el(ph, 'span', '', '日期、范围、整理说明：对着读，不当一步');
      for (const s of flow.materials) {
        const row = el(aside, 'div', 'os-sf-mat');
        el(row, 'b', '', SM.labelOf(s, 10));
        row.appendChild(md(`mat:${s.id}`, s.parts.body || s.raw.markdown, 'is-inline os-sf-mt'));
      }
    }
  }
  /** 终幕：这次标红的（点了回去）、接下来（复习、下一篇、练习题组、图文卡、作业）。 */
  function finPlate(aside) {
    const red = SF.missed(flow, state.record);
    const ph = el(aside, 'div', 'os-sd-ph');
    el(ph, 'b', '', '这次标红的'); el(ph, 'span', '', red.length ? `${red.length} 处，回去再看` : '还没有：自评「没推出」「没答上」的会列在这里');
    const list = el(aside, 'div', 'os-sd-rrs');
    for (const x of red.slice(0, 10)) {
      const row = btn(list, '', () => go(x), 'os-sd-rr');
      el(row, 'span', 'os-sd-st', x.act.no);
      el(row, 'span', 'os-sd-w', SM.labelOf(x.step, 22));
      el(row, 'span', 'os-sd-why', `${SF.textOf(x.step).miss.replace(/ ✗$/, '')} ›`);
    }
    const h3 = el(aside, 'div', 'os-sd-ph is-gap');
    el(h3, 'b', '', '接下来');
    const nx = (k, fill) => { const row = el(aside, 'div', 'os-sd-nx'); el(row, 'span', 'os-sd-nk', k); fill(el(row, 'span', 'os-sf-nx-links')); };
    const at = course.notes.findIndex(n => n.path === entry.path), after = course.notes[at + 1];
    nx('复习', box => btn(box, '复习速刷这一篇 ›', () => switchTab('notereview'), 'os-sd-lnk'));
    nx('下一篇', box => { if (after) btn(box, `${noteLabel(after, course)} ›`, () => switchNote(after.path), 'os-sd-lnk'); else box.textContent = `还没有：${note.meta.date.slice(5)} 是这门课最新的一篇`; });
    const prac = (state.practicePages || []).filter(x => x.course === course.id);
    nx('练习', box => {
      if (prac.length) {
        for (const pg of prac.slice(0, 3)) {
          btn(box, `${pg.title} ›`, async () => {
            await flush();
            view.practiceState = {key: pg.key, mobileDetail: true};
            p.data.practiceKey = pg.key;
            await view.setTab?.('practice');
          }, 'os-sd-lnk');
        }
      } else {
        btn(box, '去练习页 ›', () => switchTab('practice'), 'os-sd-lnk');
      }
    });
    const decks = (p.app.vault.getFiles?.() || []).filter(f => VC.isDeckFile(f) && f.path.includes(`/${course.id} `));
    nx('图文卡', box => {
      const labelText = decks.length ? `${course.title}（${decks.length} 组）›` : `${course.title} 图文卡 ›`;
      btn(box, labelText, async () => {
        await flush();
        view.cardState = {...(view.cardState || {}), course: course.id, mobileDetail: true};
        p.data.cardCourse = course.id;
        await view.setTab?.('cards');
      }, 'os-sd-lnk');
    });
    const homework = flow.items.find(x => x.step.raw.role === 'homework');
    nx('作业', box => { if (homework) btn(box, `${SM.labelOf(homework.step, 16)} ›`, () => go(homework), 'os-sd-lnk'); else box.textContent = '这一篇没有作业节'; });
  }

  // ---- 挂上 ----
  frame.tabIndex = -1;
  const RO = win.ResizeObserver;
  if (RO) {
    resize = new RO(() => measure());
    resize.observe(frame);
    statusWatch = new RO(clearStatus);
    statusWatch.observe(root);
    const bar = doc.querySelector('.status-bar');
    if (bar) statusWatch.observe(bar);
  }
  clearStatus();
  view.pageStatusEl.textContent = `${course.title} · ${noteLabel(entry, course)}`;
  // 夹具和一屏检查从这里驱动：去哪一步、揭开、量。
  view.flowControl = {flow, state, go: id => go(flow.byId.get(id)), reveal: () => reveal(), hint, self, check, toggleAll, primary, next, prev,
    toAct, paint, rateAct, apply: (...ops) => { push(...ops); paint(); }, flush};
  paint({focus: true, reveal: true});
}

module.exports = {renderFlow, flowRevision, maskSvgSpoilers, isKnownGiven};
