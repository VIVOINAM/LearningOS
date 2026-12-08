"use strict";
const {Notice, Modal, setIcon} = require('obsidian');
const {el, btn: domBtn} = require('../shared/dom');
const {renderMarkdown, markdownOwner} = require('../l-os-study/core/markdown-render');
const {openReading} = require('../shared/open-reading');
const NS = require('./note-stations');
const SM = require('./study-model');
const SS = require('./study-store');

// 复习速刷（7.11.0；7.10.0 时它就是研读页）：一篇课堂笔记按接上 · 认 · 推 · 例 · 辨 · 收六站一步一步抽查。
// 第一次学改到研读的叙事推演流（study-flow-view.js，照讲课顺序走）；六站按站归类，复习时一站一站刷、整站免修正合适。
// 记录另记一份（研读/速刷/，SM.REVIEW_DIR）：复习从全遮开始，不接研读时揭开过的。
// 只做层一：遮住再揭开、提示、自评、免修、数值自查机判，不另写内容。版式照 Claude Design 定稿（2026-11-03）的规范板：
// 页眉 40 / 左栏 264（路线、本课依据）/ 纸 664 / 图版 487 / 页脚 40；正文衬线，控件用工作台的无衬线。
// 一屏是一站里的一步：读过的压成一行（当前和前一步留全文），当前一步遮在虚框里（留出揭开后的高度，揭开时下面不跳），
// 后面的只露标签。图挂在它那一步上，揭开才换上；例题的图往下接。墨色说状态：黑读过、蓝当前、红不会、灰没到。
//
// 数据全从 note-stations 的 parseNote 来，打开时读笔记，不存副本；公式、图、链接交给 Obsidian 自己渲染。
// 记录一篇一个 JSON（study-store.js），只记学到哪、每步揭开和自评、每站自评、数值自查的首次作答。
// 铺满照练习页 7.8.1：左栏、页头、页脚让出来（is-sd-full），默认开，Esc 先回路线、在路线页再退出铺满。

const btn = (parent, label, action, cls = '') =>
  domBtn(parent, label, action, cls, error => new Notice(error.message || String(error)));
/** 这一页在工作台里的 tab id（研读是 notestudy）。 */
const TAB = 'notereview';
/** 融合单主页模式下默认铺满；独立模式没点过「退出铺满」就是铺满。 */
const fullNow = p => (p.hasFusedHome?.() ? true : p.data.studyFull !== false);
// 攒多久没新动作再写盘。
const WRITE_MS = 800;
// 宽窗口三档（规范板「窗口」）：窄于 1180 图版收成右边的抽屉，再窄（或矮于 600）从上往下排、整页滚。
const NARROW = 1180, STACK_W = 1000, STACK_H = 600;
const DOTS = '……';
const AREA = {intro: '课前衔接与导入', core: '课堂核心笔记', after: '课后巩固与总结', head: '篇首'};

/** 图注拆成图号和说明：「*图 10｜辅助几何图。*」→ 图 10 · 辅助几何图。 */
function captionOf(f) {
  const raw = String(f.caption || f.alt || '').replace(/^[*_\s]+|[*_\s]+$/g, '');
  const m = /^图\s*(\d+)\s*[｜|:：]?\s*([\s\S]*)$/.exec(raw);
  return {no: m ? `图 ${m[1]}` : f.number ? `图 ${f.number}` : '图', text: (m ? m[2] : raw).replace(/[。.]\s*$/, '')};
}
/** 日期 → 「10 月 28 日课堂笔记」；同一天两篇的，文件名里课名后面的字接在后面。 */
function noteLabel(n, course) {
  const [, m, d] = /^\d{4}-(\d{2})-(\d{2})$/.exec(n.key) || [];
  const rest = n.name.slice(n.key.length).replace(course.title, '').trim();
  return `${m ? `${Number(m)} 月 ${Number(d)} 日` : n.key}课堂笔记${rest ? ` · ${rest}` : ''}`;
}
const firstMath = text => /\$([^$\n]+)\$/.exec(String(text || ''))?.[1] || '';
const pageText = g => (g?.page ? `${g.pageFrom || ''} ${g.page}`.trim() : '');
/**
 * 页眉的「研读实验室 · 复习速刷」：研读实验室（notestudy）是零基础交互实验台，复习速刷（notereview）按六站抽查课堂笔记。
 * go(tab) 由各页给（先写盘再切）。
 */
function modes(parent, on, go) {
  const box = el(parent, 'span', 'os-sd-modes');
  box.setAttribute('role', 'group'); box.setAttribute('aria-label', '学法');
  for (const [tab, text, tip] of [
    ['notestudy', '研读实验室', '交互式零基础实验台（项目/研读实验室/成品/）'],
    ['notereview', '复习速刷', '按接上 · 认 · 推 · 例 · 辨 · 收六站抽查（复习）'],
  ]) {
    const b = btn(box, text, () => (tab === on ? null : go(tab)), `os-sd-mode${tab === on ? ' is-on' : ''}`);
    b.title = tip; b.setAttribute('aria-pressed', String(tab === on));
  }
  return box;
}

class FigureModal extends Modal {
  constructor(app, figure, path) { super(app); this.figure = figure; this.path = path; }
  onOpen() {
    this.modalEl.classList.add('os-sd-zoom');
    const c = captionOf(this.figure);
    el(this.contentEl, 'p', 'os-sd-zoom-cap', `${c.no}　${c.text}`);
    this.owner = markdownOwner();
    renderMarkdown(this.app, this.owner, el(this.contentEl, 'div', 'os-sd-zoom-body'), [this.figure.markdown, this.figure.read].filter(Boolean).join('\n\n'), this.path);
  }
  onClose() { this.owner?.unload(); this.contentEl.replaceChildren(); }
}

/** 刷新闸门（console-view.refresh）：研读页只在这一篇（或前两篇）改了时重画，自己写记录、计时走字都不碰它。 */
function studyRevision(view) {
  const p = view.plugin;
  return SS.revision(p, p.data.studyNote || view.studyState?.path || '');
}

async function renderStudy(view) {
  const p = view.plugin, root = view.contentEl, generation = view.generation;
  // 夹具和 smoke 的假 DOM 没有 ownerDocument，退回全局的。
  const doc = root.ownerDocument || globalThis.document, win = doc?.defaultView || globalThis.window;
  const alive = () => !view.closed && view.generation === generation;
  const state = view.studyState ||= {screen: 'route', hints: new Set(), inputs: new Map(), results: new Map(), pending: [], cache: new Map(), renders: []};
  root.classList.toggle('is-sd-full', fullNow(p));
  const frame = el(view.content, 'section', 'os-sd');
  frame.setAttribute('aria-label', '复习速刷');
  el(frame, 'p', 'os-sd-loading', '正在读笔记…');

  // ---- 记录：动作先进内存里的记录，停手一会儿再合并进盘上那一份 ----
  const push = (...ops) => {
    state.record = SM.applyOps(state.record, ops);
    state.pending.push(...ops); state.pendingNote = state.data.note;
    clearTimeout(state.timer);
    state.timer = setTimeout(() => flush(), WRITE_MS);
  };
  async function flush() {
    clearTimeout(state.timer); state.timer = 0;
    const ops = state.pending.splice(0), note = state.pendingNote;
    if (!ops.length || !note) return;
    try { await SS.writeOps(p, note, ops, SM.REVIEW_DIR); }
    catch (error) { console.error(error); new Notice(`速刷记录没存上：${error.message}`); }
  }
  let resize = null, statusWatch = null;
  const onKey = event => handleKey(event);
  // 读盘之前就挂上：console-view 见到它就不在后台刷新里重画这一页（和练习页的 practiceCleanup 一样）。
  view.studyCleanup = () => {
    doc.removeEventListener('keydown', onKey);
    resize?.disconnect(); statusWatch?.disconnect();
    flush();
    view.studyEscape = null;
    if (view.tab !== TAB) {
      root.classList.remove('is-sd-full');
      state.owner?.unload(); state.owner = null; state.cache.clear();
    }
  };

  // ---- 读这一篇 ----
  const courses = SS.notesByCourse(p);
  const entry = SS.pickNote(p, courses, p.data.studyNote || state.path);
  if (!entry) { frame.replaceChildren(); view.empty(frame, '还没有课堂笔记', '课堂笔记放在「03 知识库/我的课程/<学年>/课堂笔记/<代码 课名>/」，按日期起名，这里就能一站一站地刷。'); return; }
  const rev = SS.revision(p, entry.path);
  if (state.path !== entry.path || state.rev !== rev || !state.data) {
    await flush();
    let data, record;
    try {
      data = await SS.loadNote(p, courses, entry);
      record = await SS.readRecord(p, data.note, SM.REVIEW_DIR).catch(error => { new Notice(`速刷记录读不出，先不记：${error.message}`); return SM.emptyRecord(data.note); });
    } catch (error) {
      if (alive()) { frame.replaceChildren(); view.empty(frame, '这一篇切不开', error.message); }
      return;
    }
    if (!alive()) return;
    const switched = state.path !== entry.path;
    Object.assign(state, {path: entry.path, rev, data, record, courses});
    state.owner?.unload(); state.owner = markdownOwner(); state.cache.clear();
    if (switched || !data.route.byId.has(state.cur)) {
      state.cur = SM.resume(data.route, record)?.id || '';
      state.screen = switched ? 'route' : state.screen;
      state.hints.clear(); state.inputs.clear(); state.results.clear(); state.all = false; state.waiver = ''; state.drawer = false;
    }
    if (p.data.studyNote !== entry.path) { p.data.studyNote = entry.path; Promise.resolve(p.save()).catch(console.error); }
  }
  if (!alive()) return;
  state.courses = courses;
  // 离开过研读页（cleanup 卸了渲染的宿主组件）又回来、笔记没变：换一个新的宿主，渲染缓存作废。
  if (!state.owner) { state.owner = markdownOwner(); state.cache.clear(); }
  const {note, route} = state.data;
  const course = courses.find(c => c.notes.some(n => n.path === entry.path));
  const cur = () => route.byId.get(state.cur) || null;
  if (!route.steps.length) {
    frame.replaceChildren();
    view.empty(frame, '这一篇还切不出速刷的站', '笔记里没有能一步一步学的段落（多半是 9 月下旬的早期笔记）。可以在阅读器里读原文。');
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

  // ---- 动作 ----
  function go(step, {screen = 'station'} = {}) {
    if (!step) return;
    const before = cur();
    if (!before || before.station !== step.station) { state.all = false; if (state.waiver !== step.station) state.waiver = ''; }
    state.cur = step.id; state.screen = screen; state.drawer = false;
    const ops = [{type: 'at', step: step.id, station: step.station, screen}];
    if (screen === 'station' && !(state.record.steps[step.id] || {}).seen) ops.push({type: 'seen', step: step.id});
    push(...ops);
    paint({focus: true, reveal: true});
  }
  const next = () => { const s = cur(), n = s && SM.neighbors(route, s).next; if (n) go(n); else go(s, {screen: 'route'}); };
  const prev = () => { const s = cur(), n = s && SM.neighbors(route, s).prev; if (n) go(n); };
  function reveal(miss = false) {
    const s = cur();
    if (!s) return;
    push({type: 'reveal', step: s.id}, ...(miss ? [{type: 'self', step: s.id, value: 'miss'}] : []));
    state.hints.delete(s.id);
    paint({focus: true});
  }
  function hide() { const s = cur(); if (!s) return; push({type: 'hide', step: s.id}); paint({focus: true}); }
  function hint() {
    const s = cur();
    if (!s?.parts.hint || s.act !== 'reveal' || (state.record.steps[s.id] || {}).revealed) return false;
    if (state.hints.has(s.id)) state.hints.delete(s.id); else { state.hints.add(s.id); push({type: 'hint', step: s.id}); }
    paint({focus: true});
    return true;
  }
  /** 自评这一步。免修题：过了记 ∎ 去下一站，没过从这一站第一步学起；平常自评完接着走下一步（前一步留全文，还看得见）。 */
  function self(value) {
    const s = cur();
    if (!s) return;
    push({type: 'self', step: s.id, value});
    const st = SM.stationOf(route, s.station);
    if (state.waiver === s.station && s.waiver) {
      state.waiver = '';
      if (value === 'got') {
        push({type: 'waive', station: s.station});
        new Notice(`免修过了：${st.name}记 ∎`);
        const after = route.stations[route.stations.indexOf(st) + 1];
        go(after ? after.steps[0] : s, {screen: after ? 'station' : 'route'});
      } else {
        push({type: 'fail', station: s.station});
        new Notice(`免修没过：从${st.name}的第一步学起`);
        go(st.steps[0]);
      }
      return;
    }
    next();
  }
  function rate(level) {
    const s = cur();
    if (!s) return;
    const now = (state.record.stations[s.station] || {}).rating;
    push({type: 'rate', station: s.station, value: now === level ? '' : level});
    paint();
  }
  /** 免修：去这一站最后一条，遮着重来一遍（以前揭开过也再遮上——免修是不看原文讲出来）。 */
  function startWaiver(st) {
    if (!st.waiver) return;
    state.waiver = st.key;
    state.results.delete(st.waiver.id); state.inputs.delete(st.waiver.id);
    if ((state.record.steps[st.waiver.id] || {}).revealed) push({type: 'hide', step: st.waiver.id});
    go(st.waiver);
  }
  function check() {
    const s = cur();
    if (!s || s.act !== 'check') return;
    const answers = state.inputs.get(s.id) || {}, results = {}, ok = {}, given = {};
    for (const f of s.fields) {
      const r = SM.judge(f, answers[f.key] || '');
      results[f.key] = r;
      if (!r.empty) { ok[f.key] = r.ok; given[f.key] = String(answers[f.key] || ''); }
    }
    state.results.set(s.id, results);
    if (Object.keys(ok).length) push({type: 'check', step: s.id, answers: given, ok, total: s.fields.length});
    paint({focus: false});
    const first = s.fields.find(f => !results[f.key]?.ok);
    if (first) frame.querySelector(`[data-field="${CSS.escape(first.key)}"]`)?.focus();
  }
  /** 空格：遮着就揭开；揭开了、照读的就走下一步。 */
  function primary() {
    if (state.screen === 'route') { go(cur() || route.steps[0]); return; }
    const s = cur(), rec = state.record.steps[s.id] || {};
    if (s.act === 'reveal' && !rec.revealed) { reveal(); return; }
    // 数值自查没做对就揭开答案，记作没做出来。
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
  view.studyEscape = () => {
    if (state.drawer) { state.drawer = false; paint(); return true; }
    if (state.screen === 'station') { state.screen = 'route'; push({type: 'at', step: state.cur, station: cur()?.station, screen: 'route'}); paint({focus: true}); return true; }
    if (p.hasFusedHome?.()) { flush().then(() => view.goFusedHome()).catch(error => new Notice(error.message)); return true; }
    if (fullNow(p)) { setFull(false).catch(error => new Notice(error.message)); return true; }
    return false;
  };
  /** 「原文 ›」：回翻页阅读器的同一处——这一步的第一行；回忆抽的是上一篇，就开上一篇那一行。 */
  async function openSource(step) {
    const path = step?.raw.from?.path || note.path;
    const line = step ? (step.raw.from ? step.raw.from.line : step.line) : -1;
    await flush();
    const leaf = await openReading(p.app, path, line >= 0 ? {line} : {});
    // 翻页阅读器自己的跳转会把分页锚点挪过去；阅读栏挂上要一会儿（它在布局变化后 90ms 同步）。
    if (line >= 0) win.setTimeout(() => { const m = p.readingRail?.mountOf?.(leaf); if (m) p.readingRail.jump(m, line); }, 400);
  }
  async function switchNote(path) {
    await flush();
    p.data.studyNote = path; state.screen = 'route';
    await p.save();
    await view.refresh(true);
  }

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
    const s = cur(), rec = s ? state.record.steps[s.id] || {} : {};
    const answered = s && (rec.revealed || s.act === 'ask' || (s.act === 'check' && rec.checked));
    let done = true;
    switch (event.key) {
      case ' ': case 'Enter': primary(); break;
      case 'ArrowRight': case 'PageDown': if (state.screen === 'station') next(); else done = false; break;
      case 'ArrowLeft': case 'PageUp': if (state.screen === 'station') prev(); else done = false; break;
      case 'h': case 'H': done = state.screen === 'station' && hint(); break;
      case 'a': case 'A': if (state.screen === 'station') toggleAll(); else done = false; break;
      case '1': if (state.screen === 'station' && answered) self('got'); else done = false; break;
      case '2': if (state.screen === 'station' && answered) self('miss'); else done = false; break;
      // Obsidian 里 Esc 走 main.js 的按键作用域（view.studyEscape）；没有作用域的环境（夹具）在这里接。
      case 'Escape': done = !p.app.scope && !!view.studyEscape?.(); break;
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
  let paper = null;
  function paint({focus = false, reveal: show = false} = {}) {
    const keep = {};
    for (const node of frame.querySelectorAll('[data-scroll]')) keep[node.dataset.scroll] = node.scrollTop;
    state.renders = []; paper = null;
    frame.replaceChildren();
    frame.dataset.screen = state.screen;
    frame.classList.toggle('is-marks', !!note.meta.noteMarks);
    frame.classList.toggle('is-drawer', !!state.drawer);
    header();
    if (state.screen === 'route') overview(); else stationScreen();
    footer();
    measure();
    const current = frame.querySelector('.os-sd-row.is-cur');
    for (const node of frame.querySelectorAll('[data-scroll]')) if (keep[node.dataset.scroll] != null && !(show && node === paper)) node.scrollTop = keep[node.dataset.scroll];
    // 当前一步露在纸上：渲染完再量（公式、图排好之后高度才对）。
    if (show && paper && current) Promise.all(state.renders).then(() => win.requestAnimationFrame(() => {
      if (!current.isConnected) return;
      const top = current.offsetTop - paper.offsetTop, room = paper.clientHeight;
      if (top < paper.scrollTop + 8 || top + Math.min(current.offsetHeight, room * 0.7) > paper.scrollTop + room) paper.scrollTop = Math.max(0, top - 56);
    }));
    // 焦点交给纸，按键才接得住；但工作台不是当前标签页时不抢（在旁边改笔记，每次自动保存都会让这一页重画）。
    const active = p.app.workspace?.activeLeaf;
    if (focus && (!active || active.view === view) && !frame.contains(doc.activeElement)) (paper || frame).focus({preventScroll: true});
  }

  // ---- 页眉：课、篇、研读 ｜ 站 · 这一节 · 第几步 ----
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
  function header() {
    const hd = el(frame, 'header', 'os-sd-hd');
    const left = el(hd, 'div', 'os-sd-g');
    if (p.hasFusedHome?.()) {
      const homeBtn = btn(left, '', () => flush().then(() => view.goFusedHome()), 'os-sd-home-btn');
      homeBtn.title = '返回首页仪表盘'; homeBtn.setAttribute('aria-label', '返回首页仪表盘');
      setIcon?.(el(homeBtn, 'span', 'os-icon'), 'arrow-left');
      el(homeBtn, 'span', '', '首页');
    }
    picker(left, courses.map(c => [c.id, `${c.id} ${c.title}`]), course.id, id => {
      const c = courses.find(x => x.id === id);
      return c && switchNote(c.notes[c.notes.length - 1].path);
    }, 'is-course', '换一门课');
    picker(left, course.notes.slice().reverse().map(n => [n.path, noteLabel(n, course)]), entry.path, switchNote, 'is-note', '换一篇');
    modes(left, TAB, async tab => { await flush(); await view.setTab?.(tab); });
    const right = el(hd, 'div', 'os-sd-g');
    const s = cur();
    if (state.screen === 'route' || !s) {
      el(right, 'span', '', '路线');
      if (s) { el(right, 'span', '', SM.stationOf(route, s.station).name); el(right, 'span', 'is-now', SM.counterOf(route, s)); }
    } else {
      el(right, 'span', '', SM.stationOf(route, s.station).name);
      if (SM.BY_GROUP.has(s.station)) el(right, 'span', 'os-sd-hd-scope', SM.shortTitle(s.group.title));
      else el(right, 'span', 'os-sd-hd-scope', s.station === 'know' ? '术语与定义' : s.station === 'link' ? '回忆上两篇' : SM.shortTitle(s.group.title));
      el(right, 'span', 'is-now', SM.counterOf(route, s));
    }
    if (!p.hasFusedHome?.()) {
      const full = fullNow(p);
      const exit = btn(right, '', () => setFull(!full), 'os-sd-icon');
      exit.title = full ? '退出铺满（路线页按 Esc）' : '铺满';
      exit.setAttribute('aria-label', exit.title);
      setIcon?.(exit, full ? 'minimize-2' : 'maximize-2');
    }
  }

  // ---- 页脚：上下一步 ｜ 快捷键 ｜ 本站自评 · 原文 ----
  function footer() {
    const ft = el(frame, 'footer', 'os-sd-ft');
    const s = cur();
    if (state.screen === 'route') {
      const legend = el(ft, 'div', 'os-sd-legend');
      for (const [mark, text, cls] of [['∎', '这一站过了', ''], ['✓', '揭开、自评会了', ''], ['✗', '自评不会，收站回来', 'is-bad'], ['→', '当前', 'is-now'], ['免修 ›', '不看能讲出最后一条，就记 ∎', '']]) {
        const item = el(legend, 'span', cls);
        el(item, 'b', '', mark); item.append(` ${text}`);
      }
      btn(ft, '原文 ›', () => openSource(s), 'os-sd-lnk');
      return;
    }
    const nav = el(ft, 'div', 'os-sd-g');
    const {prev: a, next: b} = SM.neighbors(route, s);
    // 按钮上写这一步的短名：「步骤一：用同一体积求面积投影」写「步骤一」；跨站写站名。
    const name = x => (x.station === s.station ? SM.labelOf(x, 24).split('：')[0].slice(0, 12) : SM.stationOf(route, x.station).name);
    const back = btn(nav, `‹ ${a ? name(a) : '开头'}`, prev, 'os-sd-nb'); back.disabled = !a;
    btn(nav, `${b ? name(b) : '路线'} ›`, next, 'os-sd-nb');
    const rec = state.record.steps[s.id] || {};
    let keys;
    if (s.act === 'check') keys = ['Enter 检查', '⌨ 公式键盘', '空格 揭开答案'];
    else if (s.act === 'reveal' && !rec.revealed) keys = ['空格 揭开', ...(s.parts.hint ? ['H 提示'] : []), 'A 本站全揭', 'Esc 路线'];
    else if (s.act === 'reveal' || s.act === 'ask') keys = [`1 ${s.station === 'derive' || s.station === 'example' ? '想到了' : SM.TEXT[s.station].got}`, `2 ${SM.TEXT[s.station].miss.replace(/ ✗$/, '')}`, '空格 下一步'];
    else keys = ['空格 下一步', 'A 本站全揭', 'Esc 路线'];
    el(ft, 'div', 'os-sd-keys', keys.join('　·　'));
    const right = el(ft, 'div', 'os-sd-g');
    el(right, 'span', 'os-sd-ft-cap', '本站自评');
    const rating = (state.record.stations[s.station] || {}).rating;
    for (const level of SM.LEVELS) {
      const b2 = btn(right, SM.LEVEL_LABEL[level], () => rate(level), `os-sd-sa${rating === level ? ' is-on' : ''}`);
      b2.setAttribute('aria-pressed', String(rating === level));
    }
    btn(right, '原文 ›', () => openSource(s), 'os-sd-lnk');
  }

  // ---- 一站一屏：左栏路线 ｜ 纸 ｜ 图版 ----
  function stationScreen() {
    const s = cur(), st = SM.stationOf(route, s.station);
    const bd = el(frame, 'div', 'os-sd-bd');
    rail(bd, s, st);
    paperOf(bd, s, st);
    plate(bd, s, st);
    const drawer = btn(bd, state.drawer ? '收起 ›' : '‹ 图', () => { state.drawer = !state.drawer; paint(); }, 'os-sd-drawer');
    drawer.setAttribute('aria-expanded', String(!!state.drawer));
  }

  function markOf(st) {
    const status = SM.stationStatus(st, state.record);
    if (status.passed) return {text: '∎', cls: 'is-done'};
    if (status.visited) return {text: `${status.done} / ${status.total}`, cls: ''};
    return st.waiver ? {text: '免修 ›', cls: 'is-waive'} : {text: '', cls: ''};
  }
  function rail(bd, s, st) {
    const nav = el(bd, 'nav', 'os-sd-rail');
    nav.dataset.scroll = 'sd-rail';
    nav.setAttribute('aria-label', '六站路线');
    el(nav, 'div', 'os-sd-cap', '路线');
    const list = el(nav, 'div', 'os-sd-route');
    for (const x of route.stations) {
      const now = x === st, m = markOf(x);
      const row = el(list, 'div', `os-sd-sta${now ? ' is-now' : ''}${m.cls === 'is-done' ? '' : now ? '' : ' is-lk'}`);
      btn(row, `${x.index}　${x.name}`, () => go(x === st ? x.steps[0] : x.steps.find(y => !SM.isDone(y, state.record)) || x.steps[0]), 'os-sd-sta-go');
      // 当前这站右边写在第几步（例站写第几道题，「例 3」）。
      const counted = /\d+ \/ \d+/.exec(SM.counterOf(route, s))?.[0];
      if (now) el(row, 'span', 'os-sd-s', counted || (x.key === 'example' ? SM.shortTitle(s.group.title).split('·')[0].trim() : `${SM.stationStatus(x, state.record).done} / ${x.steps.length}`));
      else if (m.cls === 'is-waive') btn(row, m.text, () => startWaiver(x), 'os-sd-s os-sd-waive').title = `免修题：${SM.labelOf(x.waiver, 30)}`;
      else el(row, 'span', 'os-sd-s', m.text);
      if (!now || x.key === 'know') continue;
      // 当前这站展开：推、例有几节就列小节；别的站条目少就列步，多就列小节。
      const bySteps = SM.BY_GROUP.has(x.key) ? x.groups.filter(g => x.steps.some(y => y.group === g)).length < 2 : x.steps.length <= 8;
      const items = bySteps ? x.steps.map(y => ({label: SM.labelOf(y, 16), steps: [y], go: y}))
        : x.groups.map(g => ({steps: x.steps.filter(y => y.group === g), mode: g.mode, g})).filter(g => g.steps.length)
          // 只有一步的小节写那一步的名字（「向前迁移」挂在易错那一节里，写小节名就认不出来）。
          .map(g => ({...g, label: g.steps.length === 1 && !g.mode ? SM.labelOf(g.steps[0], 16) : SM.shortTitle(g.g.title), go: g.steps.find(y => !SM.isDone(y, state.record)) || g.steps[0]}));
      for (const item of items) {
        const here = item.steps.includes(s), miss = item.steps.some(y => SM.isMiss(y, state.record));
        const done = item.steps.every(y => SM.isDone(y, state.record));
        const sub = el(list, 'div', `os-sd-sub${here ? ' is-now' : miss ? ' is-bad' : done ? '' : ' is-todo'}`);
        btn(sub, item.label, () => go(item.go), 'os-sd-sub-go');
        let mark = here ? (item.steps.length > 1 ? counted || `${item.steps.indexOf(s) + 1} / ${item.steps.length}` : '→') : miss ? '✗' : done ? '✓' : '';
        if (item.mode) mark = `${SM.MODE[item.mode].tag}${done && !here ? ' ✓' : ''}`;
        el(sub, 'span', 'os-sd-s', mark);
      }
    }
    if (s.station === 'link') {
      el(nav, 'div', 'os-sd-cap', '接的是哪两篇');
      const deps = el(nav, 'div', 'os-sd-deps');
      if (!state.data.previous.length) el(deps, 'p', 'os-sd-faint', '这是这门课的第一篇。');
      for (const prevNote of state.data.previous.slice().reverse()) {
        const dep = el(deps, 'div', 'os-sd-dep');
        const dh = el(dep, 'div', 'os-sd-dh');
        el(dh, 'b', '', prevNote.date.slice(5));
        btn(dh, '原文 ›', () => openReading(p.app, prevNote.path), 'os-sd-s os-sd-lnk');
        const gist = SM.firstSentence(prevNote.summary || '');
        el(dep, 'div', 'os-sd-df', gist ? ([...gist].length > 40 ? `${[...gist].slice(0, 40).join('')}…` : gist) : prevNote.name);
      }
      return;
    }
    // 本课依据：认站揭开过的卡（推、例、辨、收都对着它们讲）。
    const know = SM.stationOf(route, 'know');
    const cards = know ? know.steps.filter(y => y.raw.role === 'term' && SM.isDone(y, state.record)) : [];
    el(nav, 'div', 'os-sd-cap', s.station === 'know' ? '本课依据（认过的卡）' : '本课依据');
    const deps = el(nav, 'div', 'os-sd-deps');
    if (!cards.length) el(deps, 'p', 'os-sd-faint', know ? '认站揭开过的卡会列在这里。' : '这一篇没有认站。');
    for (const card of cards) {
      const dep = el(deps, 'div', 'os-sd-dep');
      const dh = el(dep, 'div', 'os-sd-dh');
      btn(dh, SM.labelOf(card, 14), () => go(card), 'os-sd-dep-go');
      if (pageText(card.group)) el(dh, 'span', 'os-sd-s', pageText(card.group));
      const tex = firstMath(card.parts.body);
      if (tex) dep.appendChild(md(`dep:${card.id}`, `$${tex}$`, 'is-inline os-sd-df'));
    }
  }

  // ---- 纸 ----
  function gutter(row, s, extra) {
    const gut = el(row, 'div', 'os-sd-gut');
    const no = s.eqs ? s.eqs.map(n => `(${n})`).join('') : s.number ? String(s.number) : '';
    if (no) el(gut, 'span', 'os-sd-no', no);
    if (extra) el(gut, 'span', 'os-sd-ck', extra);
  }
  function refOf(s) {
    const figs = [...new Set(s.figures.map(f => captionOf(f).no))].filter(x => x !== '图');
    return figs.join(' · ');
  }
  function head(main, s, cls = '') {
    // 回忆抽的是上一篇：标签上面一行小字写从哪来（「10-27 · 从主矢主矩回到具体研究对象」）。
    const from = s.raw.role === 'recall' && s.raw.from;
    if (from) el(main, 'div', 'os-sd-src', [String(from.date || '').slice(5), from.heading, from.number ? `第 ${from.number} 问` : ''].filter(Boolean).join(' · '));
    const rh = el(main, 'div', `os-sd-rh ${cls}`.trim());
    const lbl = el(rh, 'span', `os-sd-lbl${s.station === 'discern' && s.raw.role === 'pitfall' ? ' is-wrong' : ''}`);
    label(lbl, s.id, s.parts.head);
    if (s.parts.original) el(lbl, 'span', 'os-sd-orig', `（${s.parts.original}）`);
    return rh;
  }
  function rowOf(rows, s, show, miss) {
    const cls = {compact: 'is-cmp', full: '', current: 'is-cur', todo: 'is-todo', skip: 'is-todo is-skip'}[show];
    const row = el(rows, 'div', `os-sd-row ${cls}${miss ? ' is-bad' : ''}`.trim());
    row.dataset.step = s.id;
    const rec = state.record.steps[s.id] || {};
    const mark = show === 'current' ? '→' : show === 'todo' || show === 'skip' ? '' : miss ? '✗' : '✓';
    gutter(row, s, mark);
    const main = el(row, 'div', 'os-sd-main');
    if (show === 'compact') {
      const rh = head(main, s);
      rh.appendChild(md(`one:${s.id}`, s.parts.one, 'is-inline os-sd-one'));
      if (refOf(s)) el(rh, 'span', 'os-sd-ref', refOf(s));
      return row;
    }
    if (show === 'todo' || show === 'skip') {
      const rh = head(main, s);
      el(rh, 'span', 'os-sd-dots', show === 'skip' ? `${DOTS}没学` : DOTS);
      if (s.parts.cues.length && s.act === 'reveal') el(main, 'div', 'os-sd-cue is-todo', `${s.parts.cues.join('　')}${DOTS}`);
      return row;
    }
    // 全文：读过的前一步、题面；当前一步按学法分。
    const rh = head(main, s);
    if (refOf(s)) el(rh, 'span', 'os-sd-ref', refOf(s));
    if (show !== 'current' || s.act === 'read' || state.all) { bodyOf(main, s); return row; }
    const t = SM.TEXT[s.station];
    if (s.act === 'ask') { say(main, s, t, {again: false}); return row; }
    if (s.act === 'check') { checkBox(main, s, rec); return row; }
    if (!rec.revealed) {
      const box = el(main, 'div', 'os-sd-mask');
      for (const cue of s.parts.cues) el(box, 'div', 'os-sd-cue', cue);
      if (state.hints.has(s.id)) {
        const h = el(box, 'div', 'os-sd-hint');
        el(h, 'span', 'os-sd-hl', '提示');
        h.appendChild(md(`hint:${s.id}`, s.parts.hint, 'is-inline'));
      }
      const ghost = el(box, 'div', 'os-sd-ghost');
      ghost.setAttribute('aria-hidden', 'true');
      if (s.parts.body) ghost.appendChild(md(`body:${s.id}`, s.parts.body));
      const bar = el(box, 'div', 'os-sd-mbar');
      el(bar, 'span', 'os-sd-p', state.waiver === s.station && s.waiver ? '免修题：不看原文讲出来，就记 ∎ 跳过这一站' : t.prompt);
      if (s.station === 'know') btn(bar, '说不出，直接看', () => reveal(true), 'os-sd-btn');
      if (s.parts.hint && SM.BY_GROUP.has(s.station) && s.group.mode !== 'solo')
        btn(bar, state.hints.has(s.id) ? '收起提示' : '提示', () => hint(), 'os-sd-btn').append(...(state.hints.has(s.id) ? [] : [kbd('H')]));
      btn(bar, '揭开', () => reveal(), 'os-sd-btn is-pri').append(kbd('空格'));
      return row;
    }
    row.classList.add('is-open');
    bodyOf(main, s);
    say(main, s, t, {again: true});
    return row;
  }
  /** 揭开后的正文。易错：开头就是那个错式（「$F\cos\theta/A$ 只投影了力」）的，先单独排一行红字波浪线，再给「理由」；自查给「答」。 */
  function bodyOf(main, s) {
    if (!s.parts.body) return;
    const pitfall = s.station === 'discern' && s.raw.role === 'pitfall';
    const asked = s.raw.role === 'question' || s.raw.question;
    if (!pitfall && !asked) { main.appendChild(md(`body:${s.id}`, s.parts.body)); return; }
    const wrong = pitfall && /^\s*\$([^$\n]+)\$/.exec(s.parts.body);
    if (wrong) main.appendChild(md(`wrong:${s.id}`, `$${wrong[1]}$`, 'os-sd-wrong'));
    const box = el(main, 'div', 'os-sd-why');
    el(box, 'span', 'os-sd-hl', pitfall ? '理由' : '答');
    box.appendChild(md(`body:${s.id}`, s.parts.body));
  }
  const kbd = text => { const k = doc.createElement('span'); k.className = 'os-sd-kbd'; k.textContent = text; return k; };
  /** 揭开后问一句：想到了吗 / 说出来了吗 / 答上了吗。选过的那个按下去；没想到的标红，收站回来。 */
  function say(main, s, t, {again}) {
    const rec = state.record.steps[s.id] || {};
    const bar = el(main, 'div', 'os-sd-say');
    el(bar, 'span', 'os-sd-p', t.ask);
    const got = btn(bar, t.got, () => self('got'), `os-sd-btn${rec.self === 'got' ? ' is-on' : ''}`);
    const miss = btn(bar, t.miss, () => self('miss'), `os-sd-btn${rec.self === 'miss' ? ' is-on is-bad' : ''}`);
    got.setAttribute('aria-pressed', String(rec.self === 'got')); miss.setAttribute('aria-pressed', String(rec.self === 'miss'));
    el(bar, 'span', `os-sd-p os-sd-push${rec.self === 'miss' ? ' is-bad' : ''}`, rec.self === 'miss' ? '标红了，收站回来再看' : '没想到的标红，收站再回来');
    if (again) btn(bar, '再遮上', hide, 'os-sd-btn');
  }
  /** 数值自查：题面里要填的值换成带号的空框，底下一个号一个空；检查交给机判，首次作答记进记录。 */
  function checkBox(main, s, rec) {
    const results = state.results.get(s.id) || {}, answers = state.inputs.get(s.id) || {};
    const shown = rec.revealed || rec.self === 'got';
    main.appendChild(shown ? md(`body:${s.id}`, s.parts.body) : md(`ask:${s.id}`, SM.maskValues(s.parts.body, s.fields)));
    const grid = el(main, 'div', 'os-sd-ans');
    s.fields.forEach((f, i) => {
      const r = results[f.key];
      const cell = el(grid, 'label', `os-sd-inp${r ? (r.ok ? ' is-ok' : r.empty ? '' : ' is-bad') : ''}`);
      el(cell, 'span', 'os-sd-box', String(i + 1));
      if (f.words) el(cell, 'span', 'os-sd-lhs', `${f.lhs} =`);
      else cell.appendChild(md(`lhs:${s.id}:${f.key}`, `$${f.lhs}=$`, 'is-inline os-sd-lhs'));
      const input = el(cell, 'input');
      input.type = 'text'; input.value = answers[f.key] || '';
      input.dataset.field = f.key; input.setAttribute('data-math-input', 'expression');
      input.setAttribute('aria-label', `${f.words ? f.lhs : `第 ${i + 1} 空`}${f.unit ? '，单位见右边' : ''}`);
      input.autocomplete = 'off'; input.spellcheck = false;
      input.addEventListener('input', () => { const a = state.inputs.get(s.id) || {}; a[f.key] = input.value; state.inputs.set(s.id, a); });
      input.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); check(); } });
      if (f.unit) cell.appendChild(md(`unit:${s.id}:${f.key}`, `$${f.unit}$`, 'is-inline os-sd-unit'));
      el(cell, 'span', 'os-sd-ck', r ? (r.ok ? '✓' : r.empty ? '' : '✗') : '');
    });
    const bar = el(main, 'div', 'os-sd-say');
    const first = state.record.checks[s.id]?.first;
    const okCount = s.fields.filter(f => results[f.key]?.ok).length;
    const status = Object.keys(results).length
      ? [`${okCount} / ${s.fields.length} 与笔记一致`, ...s.fields.filter(f => results[f.key]?.error).slice(0, 1).map(f => results[f.key].error), first ? '首次作答已记' : '']
      : ['可以写式子：12.5√3、480/π；√ 和 π 在 ⌨ 公式键盘里', first ? '首次作答已记' : ''];
    el(bar, 'span', 'os-sd-p', status.filter(Boolean).join('　·　'));
    if (!shown) btn(bar, '揭开答案', () => reveal(true), 'os-sd-btn');
    if (shown || okCount === s.fields.length) btn(bar, '下一步 ›', next, 'os-sd-btn');
    btn(bar, '检查', check, 'os-sd-btn is-pri').append(kbd('Enter'));
  }
  function secOf(s, st) {
    if (SM.BY_GROUP.has(s.station)) {
      const g = s.group, page = g.page ? `${g.pageFrom || ''}第 ${g.page.replace(/^p\./, '')} 页${g.pageRef ? `〔${g.pageRef}〕` : ''}` : '';
      return {title: state.all ? `${st.name}：本站全揭` : g.title, side: page, how: state.all ? '本站全揭：整站全文，不遮不压　·　再按 A 回到一步一步' : g.mode ? SM.MODE[g.mode].how : st.text.how};
    }
    // 辨：易错都从哪几节来（「易错点与知识迁移 · 例 3」）；两种讲法那节不算。
    const side = {link: '课前衔接与导入', know: SM.counterOf(route, s), close: '课后巩固与总结'}[s.station]
      ?? [...new Set(st.groups.filter(g => st.steps.some(y => y.group === g && y.raw.role === 'pitfall')).map(g => SM.shortTitle(g.title).split('·')[0].trim()))].join(' · ');
    return {title: st.text.title, side, how: state.all ? '本站全揭：整站全文，不遮不压　·　再按 A 回到一步一步' : st.text.how};
  }
  function paperOf(bd, s, st) {
    paper = el(bd, 'main', 'os-sd-paper');
    paper.dataset.scroll = 'sd-paper'; paper.tabIndex = -1;
    const sec = secOf(s, st);
    const top = el(paper, 'div', 'os-sd-sec');
    const t = el(top, 'div', 'os-sd-t');
    el(t, 'span', 'os-sd-k', st.name);
    el(t, 'span', 'os-sd-n', sec.title);
    if (sec.side) el(top, 'span', 'os-sd-c', sec.side);
    el(paper, 'div', 'os-sd-how', state.waiver === st.key ? `免修：只做这一站最后一条——不看原文讲得出，就记 ∎ 跳过${st.name}` : sec.how);
    if ((state.record.stations[st.key] || {}).failed && state.waiver !== st.key) el(paper, 'div', 'os-sd-how is-bad', '上次免修没过，这一站从头学');
    const rows = el(paper, 'div', 'os-sd-rows');
    const list = SM.rowsOf(route, s, state.record, {all: state.all});
    let lastGroup = null;
    const more = [];
    for (const r of list) {
      if (r.show === 'more') { more.push(r.step); continue; }
      if (state.all && SM.BY_GROUP.has(s.station) && r.step.group !== lastGroup) { el(rows, 'div', 'os-sd-gsep', r.step.group.title); lastGroup = r.step.group; }
      rowOf(rows, r.step, state.all && r.step !== s ? 'full' : r.show, r.miss);
    }
    if (more.length) el(paper, 'div', 'os-sd-more', `还有 ${more.length} ${s.station === 'know' ? '张' : '步'}　${more.slice(0, 4).map(x => SM.labelOf(x, 10)).join('　·　')}${more.length > 4 ? '　…' : ''}`);
  }

  // ---- 图版 ----
  function figureBlock(parent, f, cls, {big = false} = {}) {
    const c = captionOf(f);
    const ph = el(parent, 'div', `os-sd-ph ${cls}`.trim());
    el(ph, 'b', '', c.no); el(ph, 'span', '', c.text);
    if (big) btn(ph, '放大 ⤢', () => new FigureModal(p.app, f, note.path).open(), 'os-sd-z');
    const fig = md(`fig:${f.line}:${f.link}`, f.markdown, 'os-sd-fig');
    // 渲染好的图会在每次换步时挪来挪去，点击只挂一次。
    if (!fig.dataset.zoom) { fig.dataset.zoom = '1'; fig.addEventListener('click', () => new FigureModal(p.app, f, note.path).open()); }
    parent.appendChild(fig);
    return fig;
  }
  function plate(bd, s, st) {
    const aside = el(bd, 'aside', 'os-sd-plate');
    aside.dataset.scroll = 'sd-plate';
    aside.setAttribute('aria-label', '图版');
    const pl = SM.plateOf(route, s, state.record, {all: state.all});
    if (pl.figures.length && pl.stack && pl.figures.length > 1) {
      const ph = el(aside, 'div', 'os-sd-ph');
      el(ph, 'b', '', '图版'); el(ph, 'span', '', `${SM.shortTitle(s.group.title)}　原 → 简化 → 等效`);
      el(ph, 'span', 'os-sd-z', '往下接，前一张留着');
      const figs = el(aside, 'div', 'os-sd-figs');
      figs.style.setProperty('--sd-n', String(pl.figures.length));
      pl.figures.forEach((f, i) => figureBlock(figs, f, i === pl.figures.length - 1 ? 'is-cur' : 'is-old'));
      const last = pl.figures[pl.figures.length - 1];
      if (last.read) aside.appendChild(md(`read:${last.line}`, last.read, 'os-sd-rd'));
      return;
    }
    if (pl.figures.length) {
      const f = pl.figures[pl.figures.length - 1];
      figureBlock(aside, f, '', {big: true}).classList.add('is-one');
      if (f.read) aside.appendChild(md(`read:${f.line}`, f.read, 'os-sd-rd'));
    }
    if (pl.known.length) {
      const known = el(aside, 'div', 'os-sd-known');
      el(known, 'div', 'os-sd-cap', '已揭开');
      for (const k of pl.known) {
        const line = el(known, 'div', 'os-sd-kn');
        el(line, 'span', 'os-sd-no', `(${k.n})`);
        line.appendChild(md(`known:${s.group.title}:${k.n}`, `$$\n${k.tex}\n$$`, 'os-sd-kf'));
      }
    }
    if (pl.figures.length || pl.known.length) return;
    if (s.station === 'link') return linkPlate(aside);
    if (s.station === 'close') return closePlate(aside);
    outlinePlate(aside, s, st);
  }
  function linkPlate(aside) {
    const map = SM.boardMap(route);
    if (map) {
      const ph = el(aside, 'div', 'os-sd-ph');
      el(ph, 'b', '', '板书'); el(ph, 'span', '', `${note.meta.date}　共 ${map.pages} 页`);
      if (map.pdf) btn(ph, '打开原件 ›', () => p.app.workspace.openLinkText(map.pdf, note.path, 'tab'), 'os-sd-z');
      const grid = el(aside, 'div', 'os-sd-pmap');
      grid.style.setProperty('--sd-pages', String(map.pages));
      const blank = new Set(map.segments.filter(x => /空白/.test(x.text)).flatMap(x => Array.from({length: x.to - x.from + 1}, (_, k) => x.from + k)));
      for (let k = 1; k <= map.pages; k++) {
        const pg = btn(grid, `p.${k}`, () => p.app.workspace.openLinkText(`${map.pdf}#page=${k}`, note.path, 'tab'), `os-sd-pg${blank.has(k) ? ' is-blank' : ''}`);
        pg.style.gridColumn = String(k); pg.disabled = !map.pdf;
      }
      map.segments.forEach((x, i) => {
        const bar = el(grid, 'div', `os-sd-pbar${/空白/.test(x.text) ? ' is-blank' : ''}`);
        bar.style.gridColumn = `${x.from}/${x.to + 1}`; bar.style.gridRow = String(i + 2);
        const text = el(grid, 'div', 'os-sd-ptx', x.text);
        text.style.gridColumn = `${x.from}/${map.pages + 1}`; text.style.gridRow = String(i + 2);
      });
      el(aside, 'p', 'os-sd-rd', '页码和内容取自「板书范围」一段；点一页打开原件那一页。');
    }
    if (route.head.links) {
      const ph = el(aside, 'div', 'os-sd-ph is-gap');
      el(ph, 'b', '', '入口'); el(ph, 'span', '', '笔记顶上那一行');
      aside.appendChild(md('head:links', route.head.links.markdown, 'os-sd-nx'));
    }
    if (!map && route.head.summary) {
      const ph = el(aside, 'div', 'os-sd-ph is-gap');
      el(ph, 'b', '', '本课摘要');
      aside.appendChild(md('head:summary', summaryText(), 'os-sd-rd'));
    }
  }
  const summaryText = () => (route.head.summary?.fromFrontmatter ? route.head.summary.markdown : String(route.head.summary?.markdown || note.meta.summary || '').replace(/^>\s?/gm, '').replace(/^\s*\[![^\]]*\][-+]?.*\n/, ''));
  function closePlate(aside) {
    const red = SM.missed(route, state.record);
    const ph = el(aside, 'div', 'os-sd-ph');
    el(ph, 'b', '', '这次标红的'); el(ph, 'span', '', red.length ? `${red.length} 处，回去再看` : '还没有：自评「不会」的会列在这里');
    const list = el(aside, 'div', 'os-sd-rrs');
    for (const x of red.slice(0, 8)) {
      const row = btn(list, '', () => go(x), 'os-sd-rr');
      el(row, 'span', 'os-sd-st', SM.stationOf(route, x.station).name);
      el(row, 'span', 'os-sd-w', SM.labelOf(x, 20));
      el(row, 'span', 'os-sd-why', `${SM.TEXT[x.station].miss.replace(/ ✗$/, '')} ›`);
    }
    if (note.conclusions.length) {
      const h2 = el(aside, 'div', 'os-sd-ph is-gap');
      el(h2, 'b', '', note.conclusions.length === 2 ? '本课的两句结论' : '本课结论');
      aside.appendChild(md('plate:conclusions', note.conclusions.map(c => `==${c.text}==`).join('\n\n'), 'os-sd-rd is-big'));
    }
    const h3 = el(aside, 'div', 'os-sd-ph is-gap');
    el(h3, 'b', '', '接下来');
    const nx = (k, fill) => { const row = el(aside, 'div', 'os-sd-nx'); el(row, 'span', 'os-sd-nk', k); fill(el(row, 'span')); };
    const at = course.notes.findIndex(n => n.path === entry.path), after = course.notes[at + 1];
    nx('下一篇', box => { if (after) btn(box, `${noteLabel(after, course)} ›`, () => switchNote(after.path), 'os-sd-lnk'); else box.textContent = `还没有：${note.meta.date.slice(5)} 是这门课最新的一篇`; });
    const homework = route.steps.find(x => x.raw.role === 'homework');
    nx('作业', box => { if (homework) btn(box, `${SM.labelOf(homework, 16)} ›`, () => go(homework), 'os-sd-lnk'); else box.textContent = '这一篇没有作业节'; });
  }
  /** 认、辨这类条目站：本站的条目在原文里的位置，按主区、小节排；点一条跳过去。 */
  function outlinePlate(aside, s, st) {
    const ph = el(aside, 'div', 'os-sd-ph');
    el(ph, 'b', '', `本站 ${st.steps.length} ${s.station === 'know' ? '张卡' : '条'}`); el(ph, 'span', '', '在原文里的位置');
    btn(ph, '原文 ›', () => openSource(s), 'os-sd-z');
    const box = el(aside, 'div', 'os-sd-otl');
    let area = null;
    for (const g of st.groups) {
      const steps = st.steps.filter(x => x.group === g);
      if (!steps.length) continue;
      if (g.area && g.area !== area) { area = g.area; el(box, 'div', 'os-sd-o1', AREA[area] || area); }
      el(box, 'div', 'os-sd-o2', `${SM.shortTitle(g.title)}${pageText(g) ? `（${pageText(g)}）` : ''}`);
      const chips = el(box, 'div', 'os-sd-o3');
      for (const x of steps) {
        const done = SM.isDone(x, state.record), miss = SM.isMiss(x, state.record);
        btn(chips, `${SM.labelOf(x, 14)}${x === s ? ' →' : miss ? ' ✗' : done ? ' ✓' : ''}`, () => go(x), `os-sd-ci${x === s ? ' is-now' : miss ? ' is-bad' : done ? ' is-done' : ''}`);
      }
    }
    const notes = el(aside, 'div', 'os-sd-known');
    if (s.station === 'know') notes.append('认过的卡进左栏「本课依据」，推、例、辨、收几站都对着它们讲。');
    if (st.waiver) { if (notes.childNodes.length) el(notes, 'br'); notes.append(`免修题：本站最后一条「${SM.labelOf(st.waiver, 16)}」，不看原文讲得出就记 ∎ 跳过。`); }
  }

  // ---- 路线总览（Esc）：这一课六站、每站有哪些步、过了的 ∎ ----
  function overview() {
    const bd = el(frame, 'div', 'os-sd-bd os-sd-over');
    bd.dataset.scroll = 'sd-over';
    const s = cur();
    const top = el(bd, 'div', 'os-sd-otop');
    const intro = el(top, 'div', 'os-sd-intro');
    el(intro, 'h2', 'os-sd-title', note.meta.title || entry.name);
    if (route.head.summary || note.meta.summary) intro.appendChild(md('over:summary', summaryText(), 'os-sd-sum'));
    const go2 = el(top, 'div', 'os-sd-resume');
    el(go2, 'div', 'os-sd-cap', SM.isDone(s, state.record) || state.record.at ? '接着学' : '从这里开始');
    const where = el(go2, 'div', 'os-sd-where');
    el(where, 'b', '', SM.stationOf(route, s.station).name);
    el(where, 'span', '', SM.BY_GROUP.has(s.station) ? SM.shortTitle(s.group.title) : SM.labelOf(s, 16));
    if (/\d/.test(SM.counterOf(route, s))) el(where, 'span', '', SM.counterOf(route, s));
    const acts = el(go2, 'div', 'os-sd-g');
    btn(acts, '接着学', () => go(s), 'os-sd-btn is-pri').append(kbd('Enter'));
    btn(acts, `从${route.stations[0].name}开始`, () => go(route.stations[0].steps[0]), 'os-sd-btn');
    btn(acts, '原文 ›', () => openSource(s), 'os-sd-btn');
    const ready = NS.readiness(note);
    el(go2, 'p', 'os-sd-faint', ready.all ? '六站齐' : `缺${ready.missing.join('、')}：缺哪站就不显示哪站`);
    const cols = el(bd, 'div', 'os-sd-cols');
    cols.style.setProperty('--sd-cols', String(route.stations.length));
    for (const st of route.stations) {
      const col = el(cols, 'section', 'os-sd-col');
      const m = markOf(st);
      const hd = el(col, 'div', 'os-sd-colh');
      btn(hd, `${st.index}　${st.name}`, () => go(st.steps.find(y => !SM.isDone(y, state.record)) || st.steps[0]), 'os-sd-colgo');
      if (m.cls === 'is-waive') btn(hd, '免修 ›', () => startWaiver(st), 'os-sd-s os-sd-waive');
      else el(hd, 'span', `os-sd-s${m.cls === 'is-done' ? ' is-done' : ''}`, st === SM.stationOf(route, s.station) && !SM.stationStatus(st, state.record).passed ? `${SM.stationStatus(st, state.record).done} / ${st.steps.length}` : m.text);
      el(col, 'p', 'os-sd-from', st.text.from);
      const list = el(col, 'div', 'os-sd-colist');
      const many = st.steps.length > 14;
      for (const g of st.groups) {
        const steps = st.steps.filter(y => y.group === g);
        if (!steps.length) continue;
        if (many || (st.groups.length > 1 && SM.BY_GROUP.has(st.key))) {
          const done = steps.filter(y => SM.isDone(y, state.record)).length, here = steps.includes(s);
          const row = btn(list, '', () => go(steps.find(y => !SM.isDone(y, state.record)) || steps[0]), `os-sd-ci is-g${here ? ' is-now' : done === steps.length ? ' is-done' : ''}`);
          el(row, 'span', '', SM.shortTitle(g.title));
          el(row, 'span', 'os-sd-s', g.mode ? SM.MODE[g.mode].tag : `${done}/${steps.length}`);
          if (many) continue;
        }
        for (const y of steps) {
          const done = SM.isDone(y, state.record), miss = SM.isMiss(y, state.record);
          const row = btn(list, '', () => go(y), `os-sd-ci${many || (st.groups.length > 1 && SM.BY_GROUP.has(st.key)) ? ' is-in' : ''}${y === s ? ' is-now' : miss ? ' is-bad' : done ? ' is-done' : ''}`);
          el(row, 'span', '', SM.labelOf(y, 14));
          el(row, 'span', 'os-sd-s', y === s ? '→' : miss ? '✗' : done ? '✓' : '');
        }
      }
      const foot = el(col, 'div', 'os-sd-colf');
      if (st.waiver) { const w = el(foot, 'div'); el(w, 'span', 'os-sd-faint', '免修题　'); btn(w, SM.labelOf(st.waiver, 12), () => startWaiver(st), 'os-sd-lnk'); }
      const rating = (state.record.stations[st.key] || {}).rating;
      el(foot, 'div', 'os-sd-faint', `本站自评　${rating ? SM.LEVEL_LABEL[rating] : '—'}`);
    }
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
  view.studyControl = {route, state, go: id => go(route.byId.get(id)), screen: name => { state.screen = name; paint(); }, reveal: () => reveal(), hint, self, check, toggleAll, primary, next, prev, paint, rate,
    startWaiver: key => startWaiver(SM.stationOf(route, key)), apply: (...ops) => { push(...ops); paint(); }, flush};
  paint({focus: true, reveal: true});
}

module.exports = {renderStudy, studyRevision, captionOf, noteLabel, modes, FigureModal};
