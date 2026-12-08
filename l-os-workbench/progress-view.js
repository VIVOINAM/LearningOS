"use strict";
const {Notice} = require('obsidian');
const {el, btn: domBtn} = require('../shared/dom');
const {renderMarkdown, markdownOwner} = require('../l-os-study/core/markdown-render');
const KStore = require('./knowledge-store');
const QStore = require('./quiz-store');
const Mastery = require('./mastery');
const G = require('./knowledge-graph');
const {isSummaryNote} = require('./summary-notes');
const {outcomeEntry, OUTCOME_TYPES} = require('./learning-hub-model');
const TV = require('./task-view');
const CH = require('./course-home-model');
const {masteryBar} = require('./course-home-view');
const {dayKey} = require('./console-model');
const P = require('./progress-model');
const {fromProgress, toMap, toQuiz, toPractice, toCourse} = require('./page-links');
const PS = require('./practice-store');
const PM = require('./practice-model');

/**
 * 学习进展（学习进展重构方案 · 7.5.6）：全部课程的学期视角。
 *
 * 构图照学习页、行动页：左边列表栏（总览 · 本学期 · 下学期），中间主区，右边一张笔记卡。
 * - 总览：学期条、一门课一行的进度表（大纲、掌握度、本周、精简笔记、下一步）、每周新学的概念。
 * - 一门课：页头几枚事实和下一步；精简笔记一份一行；章节时间线，精简笔记作为里程碑插在它截至的那天。
 * - 笔记卡：先给提示、想好了再看要点，要点按小节一节一节展开；打开全文、加入复习、来源课堂笔记。
 *
 * 精简笔记由 agent 写，这一页只读、不新建。数在 progress-model.js，这里读盘和画。
 * 读盘在 prepareProgress：console-view.refresh 先读完、签名没变就不重画——
 * 库里任何文件一改工作台就刷新，笔记卡开着读到一半不能被冲掉。
 */

const btn = (parent, label, action, cls = '') =>
  domBtn(parent, label, action, `os-button ${cls}`, error => new Notice(error.message || String(error)));
const LEGEND = [['applied', '能应用'], ['understood', '已理解'], ['review', '需巩固'], ['unknown', '待自评']];

/** 5/9–5/12；同一天只写一次。 */
const range = (from, to) => !from ? '' : from === to || !to ? P.short(from) : `${P.short(from)}–${P.short(to)}`;
const dates = list => list.map(P.short).join('、');
const weekText = w => [w.concepts ? `+${w.concepts} 概念` : '', w.notes ? `${w.notes} 篇笔记` : '', w.answered ? `答 ${w.answered} 题` : ''].filter(Boolean).join(' · ');
/** 「本周自测」或「 W39 自测」（前面带空格，接在「做」后面）。 */
const quizName = week => week && week === Mastery.isoWeek() ? '本周自测' : ` ${String(week).replace(/^\d{4}-/, '')} 自测`;

/** 学习进展要读的都在这里读好：图谱、掌握度、各周作答、最近一期题库、精简笔记。 */
async function prepareProgress(view) {
  const p = view.plugin, s = view.snapshot, files = s.files, catalog = p.courseCatalog?.() || [];
  const st = view.outcomeState ||= {};
  st.course ||= ''; st.path ||= ''; st.revealed ||= [];
  const today = dayKey(), now = Date.now();

  const {graphs, problems} = await KStore.loadGraphs(p, files);
  let records = [], masteryError = '';
  try { records = (await KStore.readMastery(p)).records || []; } catch (error) { masteryError = error.message; }
  // 历次作答照旧读（「本周答 N 题」的历史）；最近一期题库只在周五自测开着时读。
  const weeks = QStore.quizWeeks(files), docs = new Map();
  for (const w of weeks) { try { docs.set(w, await QStore.readAnswers(p, w)); } catch (error) { console.error(error); } }
  const week = QStore.ENABLED ? weeks[0] || '' : '';
  let quiz = null;
  if (week) {
    try { const loaded = await QStore.loadQuiz(p, week, graphs); if (loaded?.quiz && !loaded.errors.length) quiz = loaded.quiz; }
    catch (error) { console.error(error); }
  }

  let practice = {pages: [], days: {}};
  try { practice = await PS.loadPractice(p); } catch (error) { console.error(error); }

  const cache = p.app.metadataCache, outcomes = [];
  for (const f of files) {
    const e = outcomeEntry(f, cache?.getFileCache?.(f)?.frontmatter || {});
    if (e) outcomes.push({...e, ...P.outcomeDate({asof: e.asof, title: e.title, basename: f.basename, mtime: f.stat?.mtime})});
  }
  const notes = files.filter(isSummaryNote);

  // 课：目录里的课分本学期 / 下学期；目录里没有、但有图谱、精简笔记或课堂笔记的，算本学期。
  const slots = s.timetable?.slots || [];
  const {now: thisTerm, later} = CH.splitSemester(catalog, {semester: p.data.courseSemester || 1, timetableIds: new Set(slots.map(x => x.course.id))});
  const known = new Set(catalog.map(c => c.id)), extra = [];
  const add = (id, title) => { id = String(id || ''); if (!id || known.has(id)) return; known.add(id); extra.push({id, title: title || id}); };
  for (const g of graphs.values()) add(g.course, g.title);
  for (const f of notes) { const folder = f.path.split('/')[4] || '', id = folder.split(' ')[0]; if (/^\d{6}$/.test(id)) add(id, folder.slice(id.length).trim()); }
  for (const o of outcomes) add(o.course, o.course);
  for (const x of practice.pages) add(x.course, x.project.replace(/^\d{6}\s*/, ''));

  const term = P.term(slots, today), cards = s.cards || [];
  const build = course => {
    const id = String(course.id), graph = graphs.get(id) || null;
    const own = CH.courseNotes(notes, id);
    const mine = outcomes.filter(o => o.course === id);
    const attempts = [...docs.values()].flatMap(d => (d.attempts || []).filter(a => String(a.course) === id));
    const block = quiz?.courses?.find(b => String(b.course) === id);
    const drills = practice.pages.filter(x => x.course === id);
    const paths = new Set([...own.map(n => n.path), ...mine.map(o => o.path)]);
    const dueKeys = cards.filter(k => paths.has(k.path || k.key) && k.due <= now).map(k => k.key || k.path);
    const staleGraph = graph ? G.staleNotes(graph, own.map(n => n.file)).map(f => own.find(n => n.file === f)?.date).filter(Boolean) : [];
    return {course, id, dueKeys, ...P.courseProgress({course: id, graph, records, notes: own, outcomes: mine, attempts,
      quiz: block ? CH.quizProgress(block, docs.get(week)) : null, practice: drills, practiceDays: PM.mergeDays(drills.map(x => x.report)),
      due: dueKeys.length, staleGraph, today, term})};
  };
  const current = [...thisTerm, ...extra].map(build), next = later.map(build);
  const byId = new Map([...current, ...next].map(c => [c.id, c]));
  const outcomeByPath = new Map(outcomes.map(o => [o.path, byId.get(o.course)?.outcomes.find(x => x.path === o.path) || o]));

  // 从别处点一份精简笔记过来（概念卡的「记忆线索」、复习页的「查看关联内容」）：落到它那门课。
  if (st.path && !outcomeByPath.has(st.path)) st.path = '';
  if (st.path && !st.course) st.course = outcomeByPath.get(st.path).course;
  if (st.course && !byId.has(st.course)) st.course = '';

  const active = current.filter(c => c.active);
  const overview = P.overview(active, term, {records: records.length});
  const status = [
    term ? term.week < 1 ? '学期还没开始' : term.week > term.total ? '学期已结束' : `第 ${term.week} 周 · 共 ${term.total} 周` : '',
    `${active.length} 门课在学`,
    overview.review ? `需巩固 ${overview.review}` : overview.noRecords && !masteryError ? '还没有自测记录' : '',
  ].filter(Boolean).join(' · ');

  const watched = f => isSummaryNote(f) || /^03 知识库\/(知识地图|周五自测|学习成果|练习)\//.test(f.path);
  const signature = JSON.stringify([
    st.course, !!st.later, today, p.data.courseSemester, s.timetable?.path || '', catalog.map(c => c.id),
    files.filter(watched).map(f => [f.path, f.stat?.mtime, f.stat?.size]),
    outcomes.map(o => [o.path, o.updatedAt, o.date]),
    cards.map(k => [k.key || k.path, k.due <= now]), masteryError, problems.length,
    practice.pages.map(x => [x.key, x.course, x.mtime]),
  ]);
  return {current, later: next, byId, outcomeByPath, term, week, quiz, overview, masteryError, problems, status, signature};
}

function renderProgress(view, prep) {
  const st = view.outcomeState, ctx = TV.context(view);
  const course = st.course ? prep.byId.get(st.course) : null;

  const panel = view.panel(view.content, '学习进展', '', 'os-fill os-progress-panel');
  panel.head.hidden = true;
  const body = panel.body; body.classList.add('os-progress'); delete body.dataset.scroll; body.tabIndex = -1;
  const choose = async id => { st.course = id; st.path = ''; await view.refresh(true); };

  // ---- 列表栏：和学习页同一种行，不放数字（界面不加常驻计数） ----
  const nav = el(body, 'nav', 'os-action-lists os-learn-lists'); nav.setAttribute('aria-label', '课程');
  const item = (id, label, color = 0) => {
    const on = st.course === id;
    const b = btn(nav, '', () => choose(id), `os-action-list${on ? ' is-active' : ''}${color ? ` is-c${color}` : ''}`);
    b.setAttribute('aria-current', on ? 'true' : 'false');
    if (id) el(b, 'span', 'os-dot');
    el(b, 'span', 'os-action-list-label', label);
  };
  item('', '总览');
  if (prep.current.length) {
    el(nav, 'h3', 'os-action-lists-title', '本学期');
    for (const c of prep.current) item(c.id, c.course.title, ctx.colorOf(c.id));
  }
  if (prep.later.length) {
    const open = st.later || prep.later.some(c => c.id === st.course);
    const toggle = btn(nav, `下学期 ${open ? '▾' : '▸'}`, async () => { st.later = !open; await view.refresh(true); }, 'os-action-lists-title os-learn-later-toggle');
    toggle.setAttribute('aria-expanded', String(open));
    if (open) for (const c of prep.later) item(c.id, c.course.title);
  }

  // ---- 主区 ----
  const main = el(body, 'section', 'os-learn-main os-progress-main');
  const bar = el(main, 'header', 'os-action-bar os-learn-bar');
  const color = course ? ctx.colorOf(course.id) : 0;
  const heading = el(bar, 'h2', `os-action-title${color ? ` is-c${color}` : ''}`);
  if (course) el(heading, 'span', 'os-dot');
  el(heading, 'span', '', course ? course.course.title : '总览');
  if (course) el(bar, 'span', 'os-learn-id', [course.id, course.hasGraph ? `已学 ${course.chapters.learned} / ${course.chapters.total} 章` : ''].filter(Boolean).join(' · '));
  // 窄窗口里列表栏收起，换成这一个下拉。
  const picker = el(bar, 'select', 'os-input os-action-picker'); picker.setAttribute('aria-label', '切换课程');
  el(picker, 'option', '', '总览').value = '';
  for (const [title, list] of [['本学期', prep.current], ['下学期', prep.later]]) {
    if (!list.length) continue;
    const group = el(picker, 'optgroup'); group.label = title;
    for (const c of list) el(group, 'option', '', c.course.title).value = c.id;
  }
  picker.value = st.course;
  picker.addEventListener('change', () => choose(picker.value).catch(e => new Notice(e.message)));
  const tools = el(bar, 'div', 'os-action-tools');
  if (course) {
    btn(tools, '课程主页 →', () => toCourse(view, course.course, fromProgress(course.course)), 'os-quiet');
  }
  const scroller = el(main, 'div', `os-learn-scroll os-progress-scroll ${course ? 'is-course' : 'is-overview'}`); scroller.dataset.scroll = `progress-${st.course || 'overview'}`; scroller.tabIndex = 0;

  // ---- 笔记卡 ----
  const host = el(body, 'aside', 'os-task-card-host os-progress-card-host');
  const card = noteCard(view, {body, host, prep, ctx});
  // Esc 另外挂在 Obsidian 的按键作用域上（main.js），这里是没有 app.scope 时的后备，同行动页。
  body.addEventListener('keydown', e => { if (e.key === 'Escape' && !e.isComposing && view.closeTaskCard?.()) e.preventDefault(); });

  if (course) renderCourse(view, scroller, course, {prep, card});
  else renderOverview(view, scroller, {prep, ctx, card, choose});

  // 点名要看的那份直接打开。不自动开最新一份：卡片是盖在右边的浮层，一进来就盖住时间线，一屏看不全。
  const wanted = st.path && prep.outcomeByPath.get(st.path);
  if (wanted) card.open(wanted);
}

/** 下一步：补强、自测、练习、复习是按钮；「等 agent」只是一行字，自己做不了。 */
function nextAction(view, parent, c, prep, {primary = false} = {}) {
  const n = c.next;
  if (!n) { el(parent, 'span', 'os-progress-none', '—'); return null; }
  if (n.kind === 'stale') { el(parent, 'span', 'os-progress-wait', `${n.label} · 等 agent`); return null; }
  const run = n.kind === 'review' ? () => toMap(view, c.course, n.concept, fromProgress(c.course))
    : n.kind === 'quiz' ? () => toQuiz(view, c.course, prep.week, fromProgress(c.course))
    : n.kind === 'practice' ? () => toPractice(view, n.key || '', fromProgress(c.course))
    : () => view.owner('l-os-recall')?.review(c.dueKeys[0]);
  return btn(parent, n.label, run, `${primary ? 'os-primary' : 'os-quiet'} os-progress-next`);
}

// ---------------------------------------------------------------- 总览

function renderOverview(view, root, {prep, ctx, card, choose}) {
  const o = prep.overview, t = prep.term;
  const active = prep.current.filter(c => c.active), waiting = prep.current.filter(c => !c.active);

  // ---- 学期条 ----
  const strip = el(root, 'div', 'os-progress-strip'); strip.setAttribute('role', 'list');
  const stat = (value, label, cls = '') => { const s = el(strip, 'div', `os-progress-stat ${cls}`); s.setAttribute('role', 'listitem'); el(s, 'b', '', value); el(s, 'span', '', label); };
  if (t) stat(t.week < 1 ? '未开学' : t.week > t.total ? '已结束' : `第 ${t.week} 周`, t.total ? `共 ${t.total} 周` : '这学期');
  stat(`${o.chapters.learned} / ${o.chapters.total}`, '章已学');
  stat(`${o.concepts.tested} / ${o.concepts.total}`, '个概念自测过');
  stat(String(o.weekConcepts), '本周新学概念');
  stat(String(o.review), '需巩固', o.review ? 'is-warm' : '');

  // ---- 还没有自测记录：整页只说一次 ----
  if (prep.masteryError || prep.problems.length) {
    el(root, 'p', 'os-progress-notice is-warn', prep.masteryError ? `掌握度记录读不出来：${prep.masteryError}` : '有的概念图谱读不出来，那几门课暂不显示章节和掌握度。');
  } else if (o.noRecords && o.concepts.total) {
    const n = el(root, 'div', 'os-progress-notice');
    el(n, 'p', '', '还没有自测记录，掌握度一律是「待自评」。做一次周五自测，这里才分得出哪些会、哪些要补。');
    if (prep.quiz) btn(n, `做${quizName(prep.week)}`, () => toQuiz(view, null, prep.week, fromProgress(null)), 'os-primary os-progress-notice-go');
  }

  // ---- 进度表 ----
  const table = el(root, 'div', 'os-progress-table'); table.setAttribute('role', 'list');
  const head = el(table, 'div', 'os-progress-thead'); head.setAttribute('aria-hidden', 'true');
  for (const h of ['课程', '大纲', '掌握度', '本周', '精简笔记', '下一步']) el(head, 'span', '', h);
  for (const c of active) {
    const color = ctx.colorOf(c.id);
    const row = el(table, 'div', `os-progress-row${color ? ` is-c${color}` : ''}`);
    row.setAttribute('role', 'listitem'); row.tabIndex = 0; row.dataset.course = c.id;
    row.addEventListener('click', () => choose(c.id).catch(e => new Notice(e.message)));
    row.addEventListener('keydown', e => { if (e.target === row && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); choose(c.id).catch(err => new Notice(err.message)); } });
    const cell = (label, cls = '') => { const s = el(row, 'span', `os-progress-cell ${cls}`); s.dataset.label = label; return s; };

    const name = cell('课程', 'is-name'); el(name, 'span', 'os-dot'); el(name, 'strong', '', c.course.title);

    const outline = cell('大纲', c.hasGraph ? 'is-outline' : 'is-none');
    if (c.hasGraph) {
      const segs = el(outline, 'span', 'os-progress-outline');
      const current = c.outline.find(ch => ch.id === c.chapters.current);
      // 悬停只出一个提示（Obsidian 把 aria-label 画成提示）：一章一格不再各带 title，免得两个提示叠在一起。
      segs.setAttribute('aria-label', `大纲 ${c.chapters.total} 章，已学 ${c.chapters.learned} 章${current ? `，学到「${current.title}」` : ''}`);
      for (const ch of c.outline) el(segs, 'i', `${ch.learned ? 'is-learned' : ''}${ch.id === c.chapters.current ? ' is-current' : ''}`);
      el(outline, 'span', 'os-progress-outline-count', `${c.chapters.learned}/${c.chapters.total} 章`);
    } else outline.textContent = '未整理';

    const mastery = cell('掌握度', c.hasGraph ? 'is-mastery' : 'is-none');
    if (c.hasGraph) {
      masteryBar(mastery, {counts: c.counts});
      el(mastery, 'span', c.counts.review ? 'os-learn-weak' : 'os-progress-sub', c.counts.review ? `需巩固 ${c.counts.review}` : `测过 ${c.tested} / ${c.total}`);
    } else mastery.textContent = '—';

    const week = weekText(c.week);
    cell('本周', week ? '' : 'is-none').textContent = week || '—';

    const latest = c.outcomes[0], outcome = cell('精简笔记', latest ? 'is-outcome' : 'is-none');
    if (latest) {
      const link = btn(outcome, '', () => card.open(latest, {focus: true}), 'os-progress-outcome-link');
      link.dataset.outcome = latest.path; link.setAttribute('aria-label', `打开精简笔记：${latest.title}`);
      el(link, 'span', '', latest.date ? `截至 ${P.short(latest.date)}` : latest.title);
      if (latest.uncovered.length) el(outcome, 'span', 'os-progress-wait', `之后 ${latest.uncovered.length} 次课未收`);
    } else outcome.textContent = '还没有';

    nextAction(view, cell('下一步', 'is-next'), c, prep);
  }
  if (!active.length) view.empty(table, '这学期还没有学习记录', '上完课写课堂笔记，agent 整理成概念图谱和精简笔记之后，这里汇总进展。');

  // ---- 每周新学的概念 ----
  if (t?.total && active.some(c => c.hasGraph)) renderTrend(root, active.filter(c => c.hasGraph), t, ctx);

  // 下学期的课左栏「下学期」里有，这里不再写一行。
  if (waiting.length) el(root, 'p', 'os-learn-later', `还没有记录：${waiting.map(c => c.course.title).join('、')}。`);
}

/** 一门课一行，一周一格；柱高是那周第一次讲到的概念数。还没到的周画成空格，看得出学期走了多少。 */
function renderTrend(root, list, t, ctx) {
  const block = el(root, 'section', 'os-learn-block os-progress-trend');
  const head = el(block, 'header', 'os-learn-block-head'); el(head, 'h3', '', '每周新学的概念');
  el(head, 'span', 'os-progress-sub', '柱高是那周第一次讲到的概念数；悬停看笔记和答题');
  const grid = el(block, 'div', 'os-progress-trend-grid'); grid.style.setProperty('--weeks', String(t.total));
  const max = Math.max(1, ...list.flatMap(c => c.trend.map(w => w.concepts)));
  for (const c of list) {
    const color = ctx.colorOf(c.id);
    const label = el(grid, 'span', `os-progress-trend-name${color ? ` is-c${color}` : ''}`); el(label, 'span', 'os-dot'); el(label, 'span', '', c.course.title);
    const row = el(grid, 'span', `os-progress-trend-row${color ? ` is-c${color}` : ''}`);
    // 一行不带 aria-label：Obsidian 会把它画成提示，和格子自己的提示叠成两层。说明放在每一格上。
    for (const w of c.trend) {
      const cell = el(row, 'span', `os-progress-week${w.future ? ' is-future' : ''}${w.current ? ' is-current' : ''}`);
      cell.setAttribute('aria-label', w.future ? `${c.course.title} · 第 ${w.week} 周（${range(w.from, w.to)}）` : `${c.course.title} · 第 ${w.week} 周（${range(w.from, w.to)}）：新学 ${w.concepts} 个概念 · ${w.notes} 篇课堂笔记 · 首次答 ${w.answered} 题`);
      cell.setAttribute('data-tooltip-position', 'top');
      if (w.concepts) el(cell, 'i').style.height = `${Math.max(12, Math.round(w.concepts / max * 100))}%`;
    }
  }
  el(grid, 'span', 'os-progress-trend-name is-axis', '周');
  const axis = el(grid, 'span', 'os-progress-trend-row is-axis'); axis.setAttribute('aria-hidden', 'true');
  for (let n = 1; n <= t.total; n++) el(axis, 'span', `os-progress-week-no${n === t.week ? ' is-current' : ''}`, String(n));
}

// ---------------------------------------------------------------- 一门课

/**
 * 一门课，一屏排完：页头一行；左栏是精简笔记和掌握度（含「等 agent」、还没讲的章），右边是章节时间线，
 * 章并排成两三列，精简笔记是横跨一整行的里程碑。窄于 1100 或矮于 620 时退回一栏、整页滚动。
 */
function renderCourse(view, root, c, {prep, card}) {
  const p = view.plugin;

  // ---- 页头：几枚事实，和下一步 ----
  const head = el(root, 'section', 'os-learn-head os-progress-head');
  const facts = el(head, 'div', 'os-learn-facts');
  if (c.hasGraph) el(facts, 'span', 'os-pill is-course', `已学 ${c.chapters.learned} / ${c.chapters.total} 章`);
  const week = weekText(c.week);
  el(facts, 'span', 'os-pill is-quiet', week ? `本周 ${week}` : '本周还没有新内容');
  if (c.quiz) el(facts, 'span', 'os-pill is-quiet', `${quizName(prep.week).trim()} ${c.quiz.answered}/${c.quiz.total}${c.quiz.done ? ` · 对 ${c.quiz.correct}/${c.quiz.scored}` : ''}`);
  if (c.practice) el(facts, 'span', `os-pill ${c.practice.wrong ? 'is-warm' : 'is-quiet'}`, `练习 ${c.practice.attempted}/${c.practice.total}${c.practice.wrong ? ` · 错题 ${c.practice.wrong}` : ''}`);
  const go = el(head, 'div', 'os-progress-go');
  if (c.next) { el(go, 'span', 'os-card-label', '下一步'); nextAction(view, go, c, prep, {primary: true}); }

  const layout = el(root, 'div', 'os-progress-layout');
  const side = el(layout, 'div', 'os-progress-side');

  // ---- 精简笔记：这一页的主角，放左上 ----
  const notes = el(side, 'section', 'os-learn-block os-progress-notes');
  const nh = el(notes, 'header', 'os-learn-block-head'); el(nh, 'h3', '', '精简笔记');
  if (c.outcomes.length) el(nh, 'span', 'os-progress-sub', `${c.outcomes.length} 份 · 先想提示，再看要点`);
  if (!c.outcomes.length) {
    el(notes, 'p', 'os-learn-empty', '还没有精简笔记');
    el(notes, 'p', 'os-learn-hint', `agent 按阶段写进「03 知识库/学习成果/${c.id} ${c.course.title}/」，写好就出现在这里。`);
  }
  for (const o of c.outcomes) {
    const row = btn(notes, '', () => card.open(o, {focus: true}), 'os-progress-outcome');
    row.dataset.outcome = o.path;
    const date = el(row, 'span', 'os-learn-date');
    if (o.date) { el(date, 'b', '', String(Number(o.date.slice(8)))); el(date, 'small', '', `${Number(o.date.slice(5, 7))}月 · 截至`); }
    const text = el(row, 'span', 'os-progress-outcome-main');
    el(text, 'strong', '', o.title);
    if (o.cue && o.cue !== o.title) el(text, 'span', 'os-progress-outcome-cue', o.cue);
    const meta = el(text, 'span', 'os-learn-note-meta');
    el(meta, 'span', 'os-pill is-quiet', OUTCOME_TYPES[o.kind] || '精简笔记');
    if (o.uncovered.length) el(meta, 'span', 'os-pill is-warm', `之后 ${o.uncovered.length} 次课未收`);
  }

  // ---- 掌握度：色带、图例，和等 agent 的两件事、还没讲的章 ----
  const sum = el(side, 'section', 'os-learn-block os-progress-summary');
  const sh = el(sum, 'header', 'os-learn-block-head'); el(sh, 'h3', '', '掌握度');
  if (c.hasGraph) {
    el(sh, 'span', 'os-progress-sub', `自测过 ${c.tested} / ${c.total}`);
    masteryBar(sum, {counts: c.counts});
    const legend = el(sum, 'p', 'os-learn-legend');
    for (const [id, label] of LEGEND) { const i = el(legend, 'span', `is-${id}`); el(i, 'i'); el(i, 'span', 'os-learn-legend-text', `${label} ${c.counts[id]}`); }
  } else {
    el(sum, 'p', 'os-learn-wait', c.notes.length ? '还没整理成概念图谱 · 等 agent。整理好之后右边按章排出每个概念和它的掌握度。' : '还没有课堂笔记。');
  }
  const latest = c.outcomes[0];
  if (latest?.uncovered.length) el(sum, 'p', 'os-learn-wait', `${dates(latest.uncovered)} 的课还没收进精简笔记 · 等 agent`);
  if (c.hasGraph && c.staleGraph.length) el(sum, 'p', 'os-learn-wait', `${dates(c.staleGraph)} 的笔记还没整理进概念图谱 · 等 agent`);
  if (c.timeline.planned.length) {
    const d = el(sum, 'details', 'os-progress-planned');
    el(d, 'summary', '', `还没讲 · ${c.timeline.planned.length} 章`);
    const ol = el(d, 'ol');
    for (const ch of c.timeline.planned) el(ol, 'li', '', ch.title);
  }

  // ---- 章节时间线 ----
  const line = el(layout, 'section', 'os-learn-block os-progress-line');
  const lh = el(line, 'header', 'os-learn-block-head'); el(lh, 'h3', '', c.hasGraph ? '章节时间线' : '课堂笔记');
  const lt = el(lh, 'div', 'os-learn-block-tools');
  if (c.hasGraph) btn(lt, '知识地图 →', () => toMap(view, c.course, '', fromProgress(c.course)), 'os-quiet os-learn-more');

  const list = el(line, 'ol', 'os-progress-chapters');
  const stones = [...c.outcomes].sort((a, b) => (a.date || '9').localeCompare(b.date || '9'));
  let at = 0;
  const milestone = o => {
    const li = el(list, 'li', 'os-progress-stone');
    const b = btn(li, '', () => card.open(o, {focus: true}), 'os-progress-milestone');
    b.dataset.outcome = o.path;
    el(b, 'span', 'os-progress-milestone-mark').setAttribute('aria-hidden', 'true');
    const text = el(b, 'span', 'os-progress-milestone-main');
    el(text, 'strong', '', o.title);
    el(text, 'span', '', [o.date && !/截至/.test(o.title) ? `截至 ${P.short(o.date)}` : '', OUTCOME_TYPES[o.kind] || '精简笔记'].filter(Boolean).join(' · '));
  };
  // 截至日在这一段开始之前的里程碑，排在这一段前面。
  const flush = before => { while (at < stones.length && (before == null || (stones[at].date && stones[at].date < before))) milestone(stones[at++]); };

  if (c.hasGraph) {
    for (const ch of c.timeline.chapters) {
      flush(ch.from || '9999');
      const li = el(list, 'li', `os-progress-chapter${ch.id && ch.id === c.chapters.current ? ' is-current' : ''}`);
      const h = el(li, 'div', 'os-progress-chapter-head');
      el(h, 'h4', '', ch.title);
      el(h, 'span', 'os-progress-chapter-date', range(ch.from, ch.to) || '—');
      if (ch.counts.review) el(h, 'span', 'os-learn-weak', `需巩固 ${ch.counts.review}`);
      const ul = el(li, 'ul', 'os-progress-concepts');
      for (const k of ch.concepts) {
        const b = btn(el(ul, 'li'), '', () => toMap(view, c.course, k.id, fromProgress(c.course)), `os-progress-concept is-${k.level}`);
        // 一个提示：Obsidian 把 aria-label 画成提示；不再另加 title。
        b.setAttribute('aria-label', `${k.title} · 依据：${Mastery.basisLabel(k.record)}`);
        b.setAttribute('data-tooltip-position', 'top');
        el(b, 'span', 'os-progress-concept-date', P.short(k.taught));
        el(b, 'span', 'os-progress-concept-title', k.title);
        const lv = el(b, 'span', 'os-progress-level'); el(lv, 'i');
        el(lv, 'span', '', `${P.LEVEL_LABEL[k.level]}${k.level === 'applied' || k.level === 'understood' ? (k.tested ? ' · 自测' : ' · 自评') : ''}`);
      }
    }
  } else {
    for (const n of [...c.notes].reverse()) {
      flush(n.date || '9999');
      const b = btn(el(list, 'li', 'os-progress-chapter'), '', () => p.open(n.path), 'os-progress-concept is-note');
      el(b, 'span', 'os-progress-concept-date', P.short(n.date));
      el(b, 'span', 'os-progress-concept-title', '课堂笔记');
    }
  }
  flush(null);
}


// ---------------------------------------------------------------- 笔记卡

/**
 * 右边的精简笔记卡，外壳和行动页的任务卡一样（1280 以下变浮层）。
 * 先给提示，想好了再看要点；要点按 ## / ### 小节切开，展开哪节才渲染哪节。
 */
function noteCard(view, {body, host, prep, ctx}) {
  const p = view.plugin, st = view.outcomeState;
  let owner = null, current = null, token = 0;
  const mark = () => {
    for (const b of body.querySelectorAll('[data-outcome]')) {
      const on = !!current && b.dataset.outcome === current.path;
      b.classList.toggle('is-selected', on); b.setAttribute('aria-pressed', String(on));
    }
  };
  const close = () => {
    owner?.unload(); owner = null; ++token;
    current = null; st.path = ''; host.replaceChildren(); body.classList.remove('has-card'); mark();
  };
  view.closeTaskCard = () => {
    if (!current) return false;
    const path = current.path; close();
    body.querySelector(`[data-outcome="${CSS.escape(path)}"]`)?.focus();
    return true;
  };
  view.outcomeCleanup = () => { owner?.unload(); owner = null; ++token; };

  function open(entry, {focus = false} = {}) {
    owner?.unload(); owner = markdownOwner(); const mine = ++token;
    current = entry; st.path = entry.path;
    host.replaceChildren(); body.classList.add('has-card'); mark();
    const info = prep.byId.get(entry.course), color = ctx.colorOf(entry.course);
    const root = el(host, 'section', `os-task-card os-progress-card${color ? ` is-c${color}` : ''}`);
    // 不用 aria-label：Obsidian 会把它画成提示，鼠标在卡上任何地方都冒出来。
    root.setAttribute('role', 'region'); root.setAttribute('aria-labelledby', `os-progress-card-${mine}`);

    const head = el(root, 'header', 'os-card-head');
    el(head, 'p', 'os-card-where', `${OUTCOME_TYPES[entry.kind] || '精简笔记'} · ${info?.course.title || entry.course}`);
    const x = btn(head, '×', () => view.closeTaskCard(), 'os-quiet os-card-close');
    x.setAttribute('aria-label', '关闭（Esc）');
    el(root, 'h2', 'os-progress-card-title', entry.title).id = `os-progress-card-${mine}`;
    const covered = entry.date ? (info?.notes || []).filter(n => n.date && n.date <= entry.date).length : 0;
    const meta = [entry.date ? `截至 ${P.short(entry.date)}${entry.from === 'mtime' ? '（按修改日期）' : ''}` : '', covered ? `收了 ${covered} 次课` : ''].filter(Boolean).join(' · ');
    if (meta) el(root, 'p', 'os-card-note', meta);
    if (entry.uncovered?.length) el(root, 'p', 'os-card-conflict', `之后又上了 ${entry.uncovered.length} 次课（${dates(entry.uncovered)}），等 agent 把它们收进来。`);

    // ---- 先想一想 ----
    const gated = !!entry.cue && entry.cue !== entry.title;
    const content = el(root, 'div', 'os-progress-points');
    content.addEventListener('click', event => {
      const link = event.target.closest?.('a.internal-link'); if (!link) return;
      event.preventDefault(); event.stopPropagation();
      const target = link.getAttribute('data-href') || link.getAttribute('href');
      if (target) Promise.resolve(p.app.workspace.openLinkText(target, entry.path, false)).catch(e => new Notice(e.message));
    });
    let loaded = false;
    const load = async () => {
      if (loaded) return; loaded = true;
      el(content, 'p', 'os-card-note', '正在读取…');
      let text = '';
      try { text = await p.app.vault.cachedRead(entry.file); }
      catch (error) { if (mine === token) { content.replaceChildren(); el(content, 'p', 'os-card-note', `读取失败：${error.message}`); } return; }
      if (mine !== token) return;
      content.replaceChildren();
      const {lead, sections} = P.splitSections(text);
      if (lead) renderMarkdown(p.app, owner, el(content, 'div', 'os-progress-md'), lead, entry.path);
      sections.forEach((s, i) => {
        const d = el(content, 'details', 'os-progress-section');
        el(d, 'summary', '', s.heading);
        const box = el(d, 'div', 'os-progress-md');
        let done = false;
        const fill = () => { if (done || !d.open || mine !== token) return; done = true; renderMarkdown(p.app, owner, box, s.text || '（这一节是空的）', entry.path); };
        d.addEventListener('toggle', fill);
        if (i === 0) { d.open = true; fill(); }
      });
      if (!lead && !sections.length) el(content, 'p', 'os-card-note', '这份笔记还没有正文。');
    };
    let toggle = null;
    if (gated) {
      const cue = el(root, 'div', 'os-card-block os-progress-cue');
      root.insertBefore(cue, content);
      el(cue, 'p', 'os-card-label', '先想一想');
      el(cue, 'p', 'os-progress-cue-text', entry.cue);
      const revealed = () => st.revealed.includes(entry.path);
      const paint = () => {
        const on = revealed();
        content.hidden = !on;
        toggle.textContent = on ? '收起要点' : '想好了，看要点';
        toggle.className = `os-button ${on ? 'os-quiet' : 'os-primary'} os-progress-reveal`;
        toggle.setAttribute('aria-expanded', String(on));
        if (on) load().catch(console.error);
      };
      toggle = btn(cue, '', () => {
        st.revealed = revealed() ? st.revealed.filter(x => x !== entry.path) : [...st.revealed, entry.path];
        paint();
      });
      paint();
    } else load().catch(console.error);

    // ---- 操作 ----
    const actions = el(root, 'div', 'os-card-actions os-progress-card-actions');
    btn(actions, '打开全文 ↗', () => p.open(entry.path), 'os-quiet');
    if (entry.source) btn(actions, '来源课堂笔记', () => p.app.workspace.openLinkText(entry.source, entry.path, false), 'os-quiet');
    const recall = view.owner('l-os-recall');
    if (recall) {
      const queued = (view.snapshot.cards || []).find(k => !k.cardId && (k.path || k.key) === entry.path);
      if (queued && queued.due <= Date.now()) btn(actions, '复习到期 · 开始回忆', () => recall.review(queued.key || queued.path), 'os-primary');
      else if (queued) el(actions, 'span', 'os-card-note', `在复习队列里 · ${new Date(queued.due).toLocaleDateString('zh-CN', {month: 'numeric', day: 'numeric'})} 到期`);
      else btn(actions, '加入复习', async () => { await recall.add(entry.path); new Notice('已加入间隔复习'); await view.refresh(true); }, 'os-quiet');
    }

    // ---- 这门课的其他几份 ----
    const others = (info?.outcomes || []).filter(o => o.path !== entry.path);
    if (others.length) {
      const more = el(root, 'div', 'os-progress-others');
      el(more, 'p', 'os-card-label', '这门课的其他精简笔记');
      for (const o of others) {
        const b = btn(more, '', () => open(o, {focus: true}), 'os-progress-other');
        b.dataset.outcome = o.path;
        el(b, 'span', '', o.title);
        if (o.date) el(b, 'small', '', `截至 ${P.short(o.date)}`);
      }
      mark();
    }
    host.scrollTop = 0;
    if (focus) (toggle || x).focus();
  }
  return {open, close};
}

module.exports = {prepareProgress, renderProgress};
