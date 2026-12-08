"use strict";
const {Notice} = require('obsidian');
const {el, btn: domBtn} = require('../shared/dom');
const TT = require('./timetable-model');
const CL = require('./class-ledger');
const KStore = require('./knowledge-store');
const QStore = require('./quiz-store');
const Mastery = require('./mastery');
const G = require('./knowledge-graph');
const {isSummaryNote, summaryEntry} = require('./summary-notes');
const QA = require('../l-os-capture/core/quick-add');
const TV = require('./task-view');
const {dueState} = require('./due');
const {dayKey} = require('./console-model');
const M = require('./course-home-model');
const {fitBlocks, fromCourse, fromShelf, toSummaries, toMap, toOutcomes, toQuiz, toPractice, toActions} = require('./page-links');
const PS = require('./practice-store');
const PM = require('./practice-model');
const MD = require('../l-os-study/core/markdown-render');

/**
 * 学习页（学习页重构方案）：两个分段。
 *
 * - 课程：左边列表栏（总览 · 本学期的课 · 下学期），右边是总览，或一门课的课程主页。
 *   课程主页把这门课散在别处的东西各切一块：课堂笔记、知识掌握、练习（7.8.0 前是周五自测）、作业、资料。
 *   每一块都点得进对应的深层页面，那边页头有「← 课名」一步回来（console-view 的 courseReturn）。
 * - 书架：同一个列表栏；选一门课显示它的资料索引 md（课件、脚本、录播链接点了就开），总览是待解疑问、最近读过、其余 PDF。
 *
 * 数在 course-home-model.js，这里只读盘和画。构图照行动页：列表栏 + 主区，窄于 1280 列表栏收成下拉。
 * 列表栏不放数字（界面不加常驻计数）。
 */

const btn = (parent, label, action, cls = '') =>
  domBtn(parent, label, action, `os-button ${cls}`, error => new Notice(error.message || String(error)));
const md = d => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
const WEEKDAY = '日一二三四五六';
const weekday = d => WEEKDAY[new Date(`${d}T12:00:00`).getDay()];
const plain = s => String(s || '').replace(/\*\*|`|\$/g, '');
// 目录里教师名是意大利文件里的全大写（SPADACINI GIORDANO），页头上改成首字母大写。
const person = s => String(s || '').toLowerCase().replace(/(^|[\s'’-])(\p{L})/gu, (_, a, b) => a + b.toUpperCase());
const NOTE_TONE = {done: '', short: 'is-warm', empty: 'is-warm', measuring: 'is-quiet', missing: 'is-quiet'};

/** 图谱、掌握度、最近一周的题库和作答。图谱按修改时间缓存（knowledge-store），其余是几个小 JSON。 */
async function loadKnowledge(view) {
  const p = view.plugin, files = view.snapshot.files;
  const {graphs} = await KStore.loadGraphs(p, files);
  let records = [];
  try { records = (await KStore.readMastery(p)).records || []; } catch (error) { console.error(error); }
  const week = QStore.ENABLED ? QStore.quizWeeks(files)[0] || '' : '';
  let quiz = null, answers = null;
  if (week) {
    try {
      const loaded = await QStore.loadQuiz(p, week, graphs);
      if (loaded?.quiz && !loaded.errors.length) { quiz = loaded.quiz; answers = await QStore.readAnswers(p, week); }
    } catch (error) { console.error(error); }
  }
  return {graphs, latest: Mastery.latestByConcept(records), week, quiz, answers};
}

/** 一篇课堂笔记写到哪一步（和回顾页的课堂账本同一套四级），加摘要。没量过页数的排进后台去量。 */
async function noteState(view, file) {
  const p = view.plugin;
  let text = '';
  try { text = await p.app.vault.cachedRead(file); } catch (error) { console.error(error); }
  const shell = CL.isShell(text);
  let pages = shell ? 0 : p.cachedPages?.(file);
  if (pages === undefined) pages = null;
  if (pages == null) p.queueMeasure?.(file);
  const status = CL.noteStatus({exists: true, shell, pages});
  const entry = summaryEntry(file, p.app.metadataCache?.getFileCache?.(file)?.frontmatter || {}, text, p.courseCatalog?.() || []);
  return {status, label: CL.STATUS_LABEL[status], summary: plain(entry.summary), topics: entry.topics, time: entry.time};
}

/** 课程主页一次最多列几篇笔记、几条待办：一屏布局里放不下的由 fitBlocks 收起，这里只是上限。 */
const NOTE_MAX = 8, TASK_MAX = 8;

/**
 * 学习页要读盘的都在这里读好。console-view.refresh 先调它、读完再清空页面换上新的——
 * 原来是先清空再读，中间空一帧；库里任何文件一改工作台就刷新，于是一直在闪。
 * signature 是这一页画出来的全部输入：和上次一样、又不是手动刷新，就不重画。
 */
async function prepareLearn(view) {
  const p = view.plugin, catalog = p.courseCatalog?.() || [];
  const st = view.learnState ||= {course: p.data.learnCourse || '', later: false};
  if (st.course && !catalog.some(c => c.id === st.course)) st.course = '';
  const knowledge = await loadKnowledge(view);
  const notes = view.snapshot.files.filter(isSummaryNote);
  const wanted = st.course ? M.courseNotes(notes, st.course).slice(0, NOTE_MAX) : catalog.map(c => M.courseNotes(notes, c.id)[0]).filter(Boolean);
  const states = new Map(await Promise.all(wanted.map(async n => [n.path, await noteState(view, n.file)])));
  let practice = {pages: [], days: {}};
  try { practice = await PS.loadPractice(p); } catch (error) { console.error(error); }
  return {knowledge, notes, states, practice, signature: learnSignature(view, states, practice)};
}

function learnSignature(view, states, practice = {pages: []}) {
  const p = view.plugin, s = view.snapshot, catalog = p.courseCatalog?.() || [];
  const courseOf = t => p.courseIdFor?.(t) || '';
  const watched = f => isSummaryNote(f) || f.path.startsWith('03 知识库/知识地图/') || f.path.startsWith('03 知识库/周五自测/') || f.path.startsWith(`${PM.DIR}/`);
  const pdfs = s.files.filter(f => f.extension === 'pdf');
  const records = Object.entries(p.study?.data?.records || {}).map(([path, r]) => [path, r?.updatedAt || 0, (r?.annotations || []).filter(a => a.kind === 'question' && !a.resolved).length]);
  return JSON.stringify([
    view.learnState, dayKey(), Math.floor(Date.now() / 60000), p.data.courseSemester, s.timetable?.path || '',
    catalog.map(c => [c.id, p.courseStateFor?.(c)]),
    s.files.filter(watched).map(f => [f.path, f.stat?.mtime, f.stat?.size]),
    [...states],
    (s.allTasks || []).filter(t => courseOf(t) || t.course).map(t => [t.id || `${t.path}:${t.index}`, t.text, t.done, t.deleted, t.due, t.priority, courseOf(t) || t.course]),
    records, pdfs.length, pdfs.reduce((n, f) => n + f.path.length, 0),
    practice.pages.map(x => [x.key, x.course, x.mtime, x.title]),
  ]);
}

// 一屏收行（fitBlocks）和跳到别的页再「← 课名」回来（toMap、toQuiz……）挪进了 page-links.js，今日页也用。

// ---------------------------------------------------------------- 课程

/** learn：prepareLearn 的结果。这里只画，不读盘。 */
function renderLearn(view, learn) {
  const p = view.plugin, st = view.learnState;
  const catalog = p.courseCatalog?.() || [];
  const ctx = TV.context(view);
  const slots = view.snapshot.timetable?.slots || [];
  const {now: current, later} = M.splitSemester(catalog, {semester: p.data.courseSemester || 1, timetableIds: new Set(slots.map(s => s.course.id))});
  const course = catalog.find(c => c.id === st.course) || null;

  const panel = view.panel(view.content, '课程', '', 'os-fill os-learn-panel');
  panel.head.hidden = true;
  const body = panel.body; body.classList.add('os-learn'); delete body.dataset.scroll; body.tabIndex = -1;
  const choose = async id => {
    await view.flushEdits();
    st.course = id; p.data.learnCourse = id;
    await p.save?.(); await view.refresh(true);
  };

  const {main, tools} = courseFrame(view, body, {st, current, later, ctx, course, choose});
  if (course) {
    btn(tools, '课程笔记 ↗', () => p.openCourse(course), 'os-quiet');
    btn(tools, '设置', () => p.configureCourse(course), 'os-quiet');
  }
  mapButton(view, tools, course, fromCourse(course || OVERVIEW));

  const scroller = el(main, 'div', `os-learn-scroll${course ? ' is-home' : ''}`); scroller.dataset.scroll = `learn-${st.course || 'overview'}`; scroller.tabIndex = 0;
  if (course) renderCourseHome(view, scroller, {course, ctx, learn, slots});
  else renderOverview(view, scroller, {current, later, ctx, learn, slots, choose});
  fitBlocks(view, scroller);
}

/** 学习的总览（没选课）：知识地图从这里进去，回来落在总览。 */
const OVERVIEW = {id: '', title: '学习'};
/**
 * 知识地图的入口（7.11.0 并进学习，不再占侧栏）：课程、书架的页头右端各一个，选着哪门课就打开哪门课的地图，
 * 总览打开全部课程。地图是学习底下的二级页，页头「← 学习 / 课名 / 书架」回到点它的地方。
 */
function mapButton(view, tools, course, back) {
  const b = btn(tools, '知识地图 ›', () => toMap(view, course || OVERVIEW, '', back), 'os-quiet os-learn-map');
  b.title = course ? `打开「${course.title}」的知识地图` : '打开全部课程的知识地图';
}

/**
 * 课程和书架共用的架子：左边列表栏（总览 · 本学期 · 下学期），右边主区页头（课名、课程身份、窄窗口的下拉、工具）。
 * st：{course, later}，各页自己的选择。返回主区和页头工具栏。
 */
function courseFrame(view, body, {st, current, later, ctx, course, choose}) {
  // ---- 列表栏 ----
  const nav = el(body, 'nav', 'os-action-lists os-learn-lists'); nav.setAttribute('aria-label', '课程');
  const item = (id, label, color = 0) => {
    const on = st.course === id;
    const b = btn(nav, '', () => choose(id), `os-action-list${on ? ' is-active' : ''}${color ? ` is-c${color}` : ''}`);
    b.setAttribute('aria-current', on ? 'true' : 'false');
    if (id) el(b, 'span', 'os-dot');
    el(b, 'span', 'os-action-list-label', label);
  };
  item('', '总览');
  if (current.length) {
    el(nav, 'h3', 'os-action-lists-title', '本学期');
    for (const c of current) item(c.id, c.title, ctx.colorOf(c.id));
  }
  if (later.length) {
    const open = st.later || later.some(c => c.id === st.course);
    const toggle = btn(nav, `下学期 ${open ? '▾' : '▸'}`, async () => { st.later = !open; await view.refresh(true); }, 'os-action-lists-title os-learn-later-toggle');
    toggle.setAttribute('aria-expanded', String(open));
    if (open) for (const c of later) item(c.id, c.title);
  }

  // ---- 主区 ----
  const main = el(body, 'section', 'os-learn-main');
  const bar = el(main, 'header', 'os-action-bar os-learn-bar');
  const heading = el(bar, 'h2', `os-action-title${course && ctx.colorOf(course.id) ? ` is-c${ctx.colorOf(course.id)}` : ''}`);
  if (course) el(heading, 'span', 'os-dot');
  el(heading, 'span', '', course ? course.title : '总览');
  // 课程身份写在标题旁边一行小字，不另占一行。
  if (course) el(bar, 'span', 'os-learn-id', [course.id, course.semester ? `第 ${course.semester} 学期` : '', course.credits ? `${course.credits} 学分` : '', person(course.teacher)].filter(Boolean).join(' · '));
  // 窄窗口里列表栏收起，换成这一个下拉。
  const picker = el(bar, 'select', 'os-input os-action-picker'); picker.setAttribute('aria-label', '切换课程');
  el(picker, 'option', '', '总览').value = '';
  for (const [title, list] of [['本学期', current], ['下学期', later]]) {
    if (!list.length) continue;
    const group = el(picker, 'optgroup'); group.label = title;
    for (const c of list) el(group, 'option', '', c.title).value = c.id;
  }
  picker.value = st.course;
  picker.addEventListener('change', () => choose(picker.value).catch(e => new Notice(e.message)));
  const tools = el(bar, 'div', 'os-action-tools');
  return {main, bar, tools};
}

/** 总览：本学期一门课一行，下学期并成一行字。点一行进课程主页。 */
function renderOverview(view, root, {current, later, ctx, learn, slots, choose}) {
  const p = view.plugin, {notes, states} = learn, data = learn.knowledge, tasks = view.snapshot.allTasks || [];
  const table = el(root, 'div', 'os-learn-table'); table.setAttribute('role', 'list');
  const head = el(table, 'div', 'os-learn-thead'); head.setAttribute('aria-hidden', 'true');
  for (const h of ['课程', '下次课', '最近笔记', '掌握度', QStore.ENABLED ? '自测' : '练习', '作业', '考试']) el(head, 'span', '', h);
  for (const c of current) {
    const latest = M.courseNotes(notes, c.id)[0], note = latest ? states.get(latest.path) : null;
    const color = ctx.colorOf(c.id), state = p.courseStateFor?.(c) || {};
    const row = el(table, 'div', `os-learn-row${color ? ` is-c${color}` : ''}`);
    row.setAttribute('role', 'listitem'); row.tabIndex = 0;
    row.addEventListener('click', () => choose(c.id).catch(e => new Notice(e.message)));
    row.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(c.id).catch(err => new Notice(err.message)); } });
    const cell = (label, cls = '') => { const s = el(row, 'span', `os-learn-cell ${cls}`); s.dataset.label = label; return s; };
    const name = cell('课程', 'is-name'); el(name, 'span', 'os-dot'); el(name, 'strong', '', c.title);
    row.setAttribute('aria-label', `${c.title}，打开课程主页`);

    const next = TT.nextClass(slots.filter(s => s.course.id === c.id));
    cell('下次课', next ? '' : 'is-none').textContent = next ? `${TT.relative(next)}${next.slot.room ? ` · ${next.slot.room}` : ''}` : '—';

    const noteCell = cell('最近笔记', note ? '' : 'is-none');
    if (note) { el(noteCell, 'span', '', latest.date ? md(latest.date) : M.baseName(latest.path)); el(noteCell, 'span', `os-pill ${NOTE_TONE[note.status]}`, note.label); }
    else noteCell.textContent = '—';

    const graph = data.graphs.get(c.id), mastery = graph ? M.masterySummary(graph, data.latest) : null;
    const masteryCell = cell('掌握度', graph ? 'is-mastery' : 'is-none');
    if (mastery) {
      masteryBar(masteryCell, mastery);
      if (mastery.counts.review) el(masteryCell, 'span', 'os-learn-weak', `需巩固 ${mastery.counts.review}`);
    } else masteryCell.textContent = latest ? '未整理' : '—';

    if (QStore.ENABLED) {
      const block = data.quiz?.courses?.find(b => b.course === c.id), quiz = M.quizProgress(block, data.answers);
      cell('自测', quiz ? '' : 'is-none').textContent = quiz ? (quiz.done ? `${quiz.correct}/${quiz.scored} 对` : `${quiz.answered}/${quiz.total}`) : '—';
    } else {
      // 练习：这门课几个练习页加起来练过几题。没报过进度的页面不算（写「—」）。
      const mine = learn.practice.pages.filter(x => x.course === c.id && x.progress);
      const sum = k => mine.reduce((n, x) => n + x.progress[k], 0);
      const pc = cell('练习', mine.length ? '' : 'is-none');
      pc.textContent = mine.length ? `${sum('attempted')}/${sum('total')}` : '—';
      if (mine.length) pc.title = mine.map(x => `${x.title}：${PM.progressText(x.progress)}`).join('\n');
    }

    const open = M.courseTasks(tasks, c.id, ctx.courseOf);
    const taskCell = cell('作业', open.length ? '' : 'is-none');
    taskCell.textContent = open.length ? `${open.length} 项` : '—';
    const firstDue = dueState(open[0]?.due);
    if (firstDue && firstDue.days <= 1) taskCell.classList.add('is-alert');

    const exam = dueState(state.exam);
    const examCell = cell('考试', exam && exam.days >= 0 ? '' : 'is-none');
    examCell.textContent = exam && exam.days >= 0 ? (exam.days === 0 ? '今天' : `${exam.days} 天`) : '—';
    if (exam && exam.days >= 0 && exam.days <= 14) examCell.classList.add('is-alert');
  }
  if (!current.length) view.empty(table, '这学期还没有课', '在课表笔记里写上课程，或在课程设置里调学期。');
  if (later.length) el(root, 'p', 'os-learn-later', `下学期：${later.map(c => c.title).join('、')}。点左栏「下学期」展开。`);
}

function masteryBar(parent, mastery) {
  const bar = el(parent, 'span', 'os-map-mastery os-learn-mastery');
  const {applied, understood, review, unknown} = mastery.counts;
  bar.setAttribute('aria-label', `能应用 ${applied} 个，已理解 ${understood} 个，需巩固 ${review} 个，待自评 ${unknown} 个`);
  for (const id of ['applied', 'understood', 'review', 'unknown']) if (mastery.counts[id]) el(bar, 'i', `is-${id}`).style.flexGrow = String(mastery.counts[id]);
  return bar;
}

/** 练习块：这门课的练习页一页一行——标题、进度条、练过几题和自评。点一行进练习页，页头出「← 课名」。 */
function renderPracticeBlock(view, grid, c, pages) {
  const box = block(grid, '练习', [['练习页 →', () => toPractice(view, '', fromCourse(c))]], 'is-practice');
  if (!pages.length) {
    el(box.body, 'p', 'os-learn-empty', '还没有这门课的练习页');
    el(box.body, 'p', 'os-learn-hint', `互动 HTML 定稿放进「项目/${c.id} …/成品/」，这里就会出现。`);
    return;
  }
  for (const page of pages) {
    const row = itemOf(el(box.body, 'button', 'os-learn-practice')); row.type = 'button';
    row.setAttribute('aria-label', `打开练习：${page.title}`);
    row.addEventListener('click', () => toPractice(view, page.key, fromCourse(c)).catch(e => new Notice(e.message)));
    el(row, 'strong', 'os-learn-quiz', page.title);
    const pr = page.progress;
    if (!pr) { el(row, 'span', 'os-learn-practice-meta', '还没有进度'); continue; }
    const bar = el(row, 'span', 'os-quiz-progress'); el(bar, 'i').style.width = `${Math.round(pr.attempted / Math.max(1, pr.total) * 100)}%`;
    const rated = ['solid', 'ok', 'learn'].filter(k => pr.levels[k]).map(k => `${PM.LEVEL_LABEL[k]} ${pr.levels[k]}`);
    el(row, 'span', 'os-learn-practice-meta', [PM.progressText(pr, {short: true}), ...rated].join(' · '));
  }
}

/** 一块：块头（标题 + 右边几个链接）和内容区。内容区带 data-fit，一屏布局里按高度收行。 */
function block(parent, title, links = [], cls = '') {
  const section = el(parent, 'section', `os-learn-block ${cls}`);
  const head = el(section, 'header', 'os-learn-block-head');
  el(head, 'h3', '', title);
  const tools = el(head, 'div', 'os-learn-block-tools');
  const buttons = links.filter(Boolean).map(([label, fn]) => btn(tools, label, fn, 'os-quiet os-learn-more'));
  const body = el(section, 'div', 'os-learn-block-body'); body.dataset.fit = '';
  return {section, body, buttons};
}
const itemOf = node => { node.dataset.item = '1'; return node; };

/** 一门课的课程主页：页头一行（下次课、考试、下一步），下面五块。 */
function renderCourseHome(view, root, {course: c, ctx, learn, slots}) {
  const p = view.plugin, data = learn.knowledge, state = {next: '', exam: '', books: [], folders: [], ...(p.courseStateFor?.(c) || {})};
  const today = dayKey(), color = ctx.colorOf(c.id);

  // ---- 页头：下次课、考试、记今天的笔记、下一步，一行排下 ----
  const head = el(root, 'section', `os-learn-head${color ? ` is-c${color}` : ''}`);
  const facts = el(head, 'div', 'os-learn-facts');
  const own = slots.filter(s => s.course.id === c.id);
  const next = TT.nextClass(own);
  if (next) el(facts, 'span', 'os-pill is-course', `下次课 ${TT.relative(next)}${next.slot.room ? ` · ${next.slot.room}` : ''}`);
  else if (!own.length) el(facts, 'span', 'os-pill is-quiet', '课表上没有这门课');
  const exam = dueState(state.exam);
  if (exam && exam.days >= 0) el(facts, 'span', `os-pill ${exam.days <= 14 ? 'is-alert' : 'is-quiet'}`, `考试 ${md(state.exam)} · ${exam.days === 0 ? '就是今天' : `还有 ${exam.days} 天`}`);
  else btn(facts, '＋ 考试日期', () => p.configureCourse(c), 'os-quiet os-learn-fact-button');
  if (own.some(s => TT.activeOn(s, today)) && p.openClassNote) btn(facts, '记今天的笔记', () => p.openClassNote(c), 'os-primary os-learn-fact-button');

  const nextRow = el(head, 'label', 'os-learn-next');
  el(nextRow, 'span', 'os-card-label', '下一步');
  const nextInput = el(nextRow, 'input', 'os-input'); nextInput.type = 'text'; nextInput.value = state.next;
  nextInput.placeholder = '这门课接下来做什么（回车保存）'; nextInput.setAttribute('aria-label', `${c.title} 的下一步`);
  const nextNote = el(nextRow, 'span', 'os-card-status'); nextNote.setAttribute('role', 'status');
  let savedNext = state.next;
  const saveNext = async () => {
    const value = nextInput.value.trim();
    if (value === savedNext || !p.setCourseNext) return;
    nextNote.textContent = '保存中…';
    try { await p.setCourseNext(c, value); savedNext = value; nextNote.textContent = '已保存'; }
    catch (error) { nextNote.textContent = '未保存：' + error.message; }
  };
  nextInput.addEventListener('change', () => saveNext());
  nextInput.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); nextInput.blur(); } });
  view.editors.add({open: false, flush: saveNext});

  const grid = el(root, 'div', 'os-learn-grid');

  // ---- 课堂笔记 ----
  const notes = M.courseNotes(learn.notes, c.id);
  const noteBlock = block(grid, '课堂笔记', [notes.length ? [`全部 ${notes.length} 篇 →`, () => toSummaries(view, c)] : null], 'is-notes');
  if (!notes.length) {
    el(noteBlock.body, 'p', 'os-learn-empty', '还没有课堂笔记');
    el(noteBlock.body, 'p', 'os-learn-hint', own.length ? '上课那天在今日页或回顾页点这门课，按模板建一篇。' : '这门课不在本学期课表上。');
  }
  for (const n of notes.slice(0, NOTE_MAX)) {
    const s = learn.states.get(n.path);
    if (!s) continue;
    const row = itemOf(el(noteBlock.body, 'button', 'os-learn-note')); row.type = 'button';
    row.setAttribute('aria-label', `打开 ${n.date || M.baseName(n.path)} 的课堂笔记`);
    row.addEventListener('click', () => Promise.resolve(p.open(n.path)).catch(e => new Notice(e.message)));
    const date = el(row, 'span', 'os-learn-date');
    if (n.date) { el(date, 'b', '', String(Number(n.date.slice(8)))); el(date, 'small', '', `${Number(n.date.slice(5, 7))}月 周${weekday(n.date)}`); }
    const copy = el(row, 'span', 'os-learn-note-main');
    const meta = el(copy, 'span', 'os-learn-note-meta');
    el(meta, 'span', `os-pill ${NOTE_TONE[s.status]}`, s.label);
    if (s.time) el(meta, 'span', '', s.time);
    // 不写摘要：一篇一行，只看日期、写到哪一步、上课时间。摘要一行一截，挤而且读不完，要看进总结笔记。
  }

  // ---- 知识掌握 ----
  const graph = data.graphs.get(c.id);
  const mapBlock = block(grid, '知识掌握', [['学习进展', () => toOutcomes(view, c)], ['知识地图 →', () => toMap(view, c)]], 'is-map');
  if (graph) {
    const mastery = M.masterySummary(graph, data.latest);
    masteryBar(mapBlock.body, mastery);
    const legend = el(mapBlock.body, 'p', 'os-learn-legend');
    for (const [id, label] of [['applied', '能应用'], ['understood', '已理解'], ['review', '需巩固'], ['unknown', '待自评']]) {
      const item = el(legend, 'span', `is-${id}`); el(item, 'i'); el(item, 'span', 'os-learn-legend-text', `${label} ${mastery.counts[id]}`);
    }
    const stale = G.staleNotes(graph, notes.map(n => n.file));
    if (stale.length) el(mapBlock.body, 'p', 'os-learn-wait', `${stale.map(f => { const d = M.courseNotes([f], c.id)[0]?.date; return d ? md(d) : f.basename; }).join('、')} 的笔记还没整理进图谱 · 等 agent`);
    if (mastery.weak.length) {
      el(mapBlock.body, 'p', 'os-learn-sub', '需巩固');
      for (const w of mastery.weak.slice(0, 8)) {
        const chip = itemOf(btn(mapBlock.body, w.title, () => toMap(view, c, w.id), 'os-pill is-warm os-learn-weak-chip'));
        chip.title = `在知识地图里打开「${w.title}」`;
      }
    }
  } else {
    el(mapBlock.body, 'p', 'os-learn-empty', notes.length ? '还没整理成概念图谱' : '还没有概念图谱');
    el(mapBlock.body, 'p', 'os-learn-hint', notes.length ? '等 agent 把课堂笔记整理进 03 知识库/知识地图。' : '有课堂笔记之后，agent 会把它整理成概念图谱。');
  }

  // ---- 练习（7.8.0 接过周五自测这一块）----
  if (!QStore.ENABLED) renderPracticeBlock(view, grid, c, learn.practice.pages.filter(x => x.course === c.id));
  // ---- 自测 ----
  else {
  const quizBlock = block(grid, '周五自测', [['周五自测 →', () => toQuiz(view, c, '')]], 'is-quiz');
  const quizCourse = data.quiz?.courses?.find(b => b.course === c.id), quiz = M.quizProgress(quizCourse, data.answers);
  if (quiz) {
    const label = data.week === Mastery.isoWeek() ? '本周' : data.week;
    el(quizBlock.body, 'p', 'os-learn-quiz', quiz.done ? `${label} · 首次作答 ${quiz.correct} / ${quiz.scored} 对` : `${label} · 已答 ${quiz.answered} / ${quiz.total}`);
    const bar = el(quizBlock.body, 'span', 'os-quiz-progress'); el(bar, 'i').style.width = `${Math.round(quiz.answered / Math.max(1, quiz.total) * 100)}%`;
    btn(quizBlock.body, quiz.done ? '查看结果' : quiz.answered ? '继续' : '开始', () => toQuiz(view, c, data.week), `${quiz.done ? 'os-quiet' : 'os-primary'} os-learn-inline`);
  } else {
    el(quizBlock.body, 'p', 'os-learn-empty', data.week ? `${data.week} 没有这门课的题` : '还没有出过题');
    el(quizBlock.body, 'p', 'os-learn-hint', graph ? '周五总结完本周笔记后，让 agent 出题。' : '先有概念图谱，才能按概念出题。');
  }
  }

  // ---- 作业 ----
  const tasks = M.courseTasks(view.snapshot.allTasks || [], c.id, ctx.courseOf);
  const taskBlock = block(grid, '作业与行动', [['行动页 →', () => toActions(view, c)]], 'is-tasks');
  const list = taskBlock.body; list.classList.add('os-learn-tasks'); list.setAttribute('role', 'listbox'); list.setAttribute('aria-label', `${c.title} 的待办`);
  for (const task of tasks.slice(0, TASK_MAX)) itemOf(TV.taskRow(view, list, task, ctx, {
    onOpen: t => toActions(view, c, t).catch(e => new Notice(e.message)),
    onCheck: (t, row) => TV.toggleDone(view, t, row),
  }));
  if (!tasks.length) el(list, 'p', 'os-learn-empty', '没有待交的');
  // 放不下的几条：块头的「行动页 →」改写成「还有 N 项 →」。
  const more = taskBlock.buttons[0], extra = Math.max(0, tasks.length - TASK_MAX);
  list.onFit = hidden => { more.textContent = hidden + extra ? `还有 ${hidden + extra} 项 →` : '行动页 →'; };
  const capture = view.owner('l-os-capture');
  if (capture?.createTask) quickAdd(view, taskBlock.section, c, ctx, capture);

  // ---- 资料 ----
  renderMaterials(view, grid, c, state);
}

/** 作业块底下那一行：回车就建，课程默认就是这门课；日期、「!」照行动页的快速添加识别。 */
function quickAdd(view, parent, c, ctx, capture) {
  const form = el(parent, 'form', 'os-learn-add');
  const input = el(form, 'input', 'os-input'); input.type = 'text';
  input.placeholder = '＋ 给这门课加一项（可写「周五」「!」）'; input.setAttribute('aria-label', `给 ${c.title} 加一项`);
  form.addEventListener('submit', async e => {
    e.preventDefault();
    if (input.disabled || !input.value.trim()) return;
    const parsed = QA.parse(input.value, {courses: ctx.catalog, today: ctx.today, skip: []});
    if (!parsed.title) { new Notice('只认出了日期或课程，还差任务本身'); return; }
    input.disabled = true;
    try {
      await view.flushEdits();
      await capture.createTask({title: parsed.title, due: parsed.due, priority_level: parsed.priority_level || 'P3', course: parsed.course || c.id, scheduled: 'backlog'});
      input.value = '';
      await view.refresh(true);
    } catch (error) { new Notice(error.message); }
    finally { input.disabled = false; }
  });
}

function bookRow(view, parent, path, record, {own = false, where = true} = {}) {
  const p = view.plugin, file = view.snapshot.files.find(f => f.path === path);
  const row = el(parent, 'div', 'os-file-row os-learn-book');
  const main = el(row, 'div', 'os-row-main');
  const name = el(main, 'strong', '', M.baseName(path));
  if (own) el(name, 'span', 'os-pill is-quiet os-learn-own', '自编');
  const progress = M.progressLabel(M.bookProgress(record));
  // 文件夹里的行不再写一遍路径：文件夹名就在上面。
  if (progress || where) el(main, 'p', 'os-learn-meta', progress || path);
  if (own) btn(row, '编写进度', () => view.setTab('ownbooks'), 'os-quiet');
  btn(row, '阅读', () => p.openTextbook(file), 'os-quiet');
  return row;
}

function questionRow(view, parent, q) {
  const p = view.plugin, row = el(parent, 'div', 'os-file-row os-learn-question');
  const main = el(row, 'div', 'os-row-main');
  el(main, 'strong', '', q.text);
  el(main, 'p', 'os-learn-meta', `${M.baseName(q.path)} · 第 ${q.page} 页`);
  btn(row, '查看', () => p.study?.overview?.(q.path), 'os-quiet');
  btn(row, '转为行动', async () => { await p.addPlan('解决：' + q.text, {path: q.path, page: q.page}); new Notice('已加入今天'); }, 'os-quiet');
  return row;
}

/** 资料：单独关联的教材（带读到哪）、课程文件夹按子文件夹分组、这门课 PDF 里的待解疑问。 */
function renderMaterials(view, grid, c, state) {
  const p = view.plugin, records = p.study?.data?.records || {};
  const pdfs = view.snapshot.files.filter(f => f.extension === 'pdf').map(f => f.path);
  const live = new Set(pdfs);
  const books = (state.books || []).filter(path => live.has(path));
  const folders = (state.folders || []).map(f => String(f).replace(/\/$/, ''));
  const inFolders = pdfs.filter(path => folders.some(f => path.startsWith(f + '/')) && !books.includes(path) && !M.isAsset(path));
  const groups = M.materialGroups(inFolders, folders);
  const materials = block(grid, '教材与资料', [['书架 →', () => { view.shelfState = {course: c.id, later: false, open: [], anchor: ''}; return view.setTab('books'); }]], 'is-materials is-wide');
  const section = materials.body;

  // 一行文件夹药丸在最上面（点一下就到），下面一行一本教材，最后是疑问。不另写「教材」「课程文件夹」小标题：药丸和书行自己看得出是什么。
  if (groups.length) {
    const chips = el(section, 'div', 'os-learn-folders');
    for (const g of groups) {
      const chip = btn(chips, '', () => g.exam && p.openExamIndex ? p.openExamIndex(c) : (view.shelfState = {course: c.id, later: false, open: [g.key], anchor: g.name}, view.setTab('books')), 'os-learn-folder');
      el(chip, 'span', '', g.name); el(chip, 'span', 'os-learn-folder-count', `${g.paths.length}`);
      chip.title = g.exam ? '打开真题索引' : '在书架里打开这一节';
      chip.setAttribute('aria-label', `${g.name}，${g.paths.length} 份 PDF，${chip.title}`);
    }
    if (p.openCourseFolder) { const open = btn(chips, '资源管理器 ↗', () => p.openCourseFolder(c), 'os-learn-folder is-open'); open.title = '在资源管理器打开课程文件夹'; }
  } else if (!folders.length) {
    const none = el(section, 'div', 'os-learn-none');
    el(none, 'span', 'os-learn-hint', '没有关联课程文件夹。');
    btn(none, '关联文件夹', () => p.configureCourse(c), 'os-quiet');
  }

  if (books.length) for (const path of books) itemOf(bookRow(view, section, path, records[path], {own: path.startsWith('book/')}));
  else {
    const none = el(section, 'div', 'os-learn-none');
    el(none, 'span', 'os-learn-hint', '没有单独关联教材。');
    btn(none, '关联教材', () => p.configureCourse(c), 'os-quiet');
  }

  const questions = M.openQuestions(records, [...books, ...inFolders]);
  if (questions.length) {
    el(section, 'p', 'os-learn-sub', '待解疑问');
    for (const q of questions) itemOf(questionRow(view, section, q));
  }
  const more = materials.buttons[0];
  section.onFit = hidden => { more.textContent = hidden ? `还有 ${hidden} 项 · 书架 →` : '书架 →'; };
}

// ---------------------------------------------------------------- 书架

/**
 * 书架：列表栏和课程页一样。选一门课，右边就是这门课的「资料索引.md」原样渲染——标题分节，
 * PDF、.m、docx、录播链接都在，点了就开（PDF 进阅读器，链接后面写着读到哪）。索引是唯一来源：改 md，书架跟着变。
 * 索引上面是单独关联的教材和这门课的待解疑问。没有索引的课退回按文件夹折叠的 PDF。
 * 总览：待解疑问、最近读过、不属于任何一门课的 PDF。搜索时退回全库 PDF 平铺。
 *
 * 原来的书架只扫 PDF、按文件夹自己拼分组：脚本、docx、录播链接都没有，课件要一层层点开，
 * 不如资料索引那篇 md 一打开就是全部跳转链接。
 */
const isIndex = f => f.extension === 'md' && / 资料索引\.md$/.test(f.path);

/** 书架画出来的全部输入。和上次一样、又不是手动刷新，console-view 就不重画（展开的文件夹、滚动位置都不动）。 */
function shelfSignature(view) {
  const p = view.plugin, catalog = p.courseCatalog?.() || [];
  const pdfs = view.snapshot.files.filter(f => f.extension === 'pdf');
  const records = Object.entries(p.study?.data?.records || {}).map(([path, r]) => [path, r?.position?.page || 0, r?.updatedAt || 0, (r?.annotations || []).filter(a => a.kind === 'question' && !a.resolved).map(a => a.note || a.text)]);
  // anchor 画完就清掉，不算进来：否则画完下一次刷新签名就变了，又重画一遍。
  return JSON.stringify([view.query, {...view.shelfState, anchor: undefined}, p.data.courseSemester, view.snapshot.timetable?.path || '',
    catalog.map(c => [c.id, p.courseStateFor?.(c)]), pdfs.length, pdfs.reduce((n, f) => n + f.path.length, 0), records,
    view.snapshot.files.filter(isIndex).map(f => [f.path, f.stat?.mtime, f.stat?.size])]);
}

/** 渲染出来的一个链接指向库里哪个文件。fixture 里没有 metadataCache，按路径找。 */
function linkFile(view, link, source) {
  const href = link.getAttribute('data-href') || link.getAttribute('href') || '';
  const path = href.split('#')[0].split('|')[0];
  if (!path) return {href, file: null};
  const files = view.snapshot.files;
  const file = view.plugin.app.metadataCache?.getFirstLinkpathDest?.(path, source)
    || files.find(f => f.path === path) || files.find(f => f.path === `${path}.md`) || null;
  return {href, file};
}

/** 索引里的内部链接：PDF 进阅读器（记读到哪），其余在新标签打开；外链交给 Obsidian。 */
function wireLinks(view, box, source) {
  const p = view.plugin;
  box.addEventListener('click', event => {
    const link = event.target.closest?.('a.internal-link');
    if (!link) return;
    event.preventDefault(); event.stopPropagation();
    const {href, file} = linkFile(view, link, source);
    const go = file?.extension === 'pdf' ? p.openTextbook(file)
      : file ? p.open(file.path) : p.app.workspace.openLinkText(href, source, 'tab');
    Promise.resolve(go).catch(e => new Notice(e.message || String(e)));
  });
}

/** 读过的 PDF，链接后面加一小段「读到 p.38 / 210」。 */
function markProgress(view, box, source, records) {
  for (const link of box.querySelectorAll('a.internal-link')) {
    const {file} = linkFile(view, link, source);
    const label = file?.extension === 'pdf' ? M.progressLabel(M.bookProgress(records[file.path])) : '';
    if (label) link.after(el(null, 'span', 'os-shelf-progress', label));
  }
}

/** 滚到某一节。等 console-view 把上次的滚动位置还原完再滚，不然被它盖掉。 */
const reveal = node => setTimeout(() => { if (node.isConnected) node.scrollIntoView?.({block: 'start'}); }, 0);

async function renderShelf(view) {
  const p = view.plugin, catalog = p.courseCatalog?.() || [];
  const st = view.shelfState ||= {course: view.learnState?.course ?? p.data.learnCourse ?? '', later: false, open: [], anchor: ''};
  st.open ||= [];
  if (st.course && !catalog.some(c => c.id === st.course)) st.course = '';
  const ctx = TV.context(view);
  const records = p.study?.data?.records || {};
  const pdfs = view.snapshot.files.filter(f => f.extension === 'pdf').map(f => f.path).sort((a, b) => a.localeCompare(b, 'zh-CN', {numeric: true}));
  const live = new Set(pdfs);
  const states = Object.fromEntries(catalog.map(c => [c.id, p.courseStateFor?.(c) || {}]));
  const slots = view.snapshot.timetable?.slots || [];
  const {now: current, later} = M.splitSemester(catalog, {semester: p.data.courseSemester || 1, timetableIds: new Set(slots.map(s => s.course.id))});
  const course = catalog.find(c => c.id === st.course) || null;
  const state = course ? states[course.id] : {};
  const folders = (state.folders || []).map(f => String(f).replace(/\/$/, ''));
  const index = course ? M.materialIndex(view.snapshot.files, course, folders) : null;
  let indexText = '';
  if (index) try { indexText = await p.app.vault.cachedRead(index); } catch (error) { console.error(error); }

  const panel = view.panel(view.content, '书架', '', 'os-fill os-learn-panel os-shelf-panel');
  panel.head.hidden = true;
  const body = panel.body; body.classList.add('os-learn'); delete body.dataset.scroll; body.tabIndex = -1;
  const choose = async id => { st.course = id; st.anchor = ''; await view.refresh(true); };
  const {main, tools} = courseFrame(view, body, {st, current, later, ctx, course, choose});
  view.search(tools, '搜索全库 PDF（文件名或文件夹）', () => draw()).classList.add('os-shelf-search');
  if (course) {
    btn(tools, '课程主页 →', async () => { view.learnState = {...(view.learnState || {}), course: course.id}; p.data.learnCourse = course.id; await view.setTab('courses'); }, 'os-quiet');
    if (index) btn(tools, '编辑索引 ↗', () => p.open(index.path), 'os-quiet').title = '在 Obsidian 里打开这篇资料索引';
    if (folders.length && p.openCourseFolder) btn(tools, '资源管理器 ↗', () => p.openCourseFolder(course), 'os-quiet');
  }
  mapButton(view, tools, course, fromShelf(course));
  const scroller = el(main, 'div', 'os-learn-scroll os-shelf-scroll'); scroller.dataset.scroll = `shelf-${st.course || 'overview'}`; scroller.tabIndex = 0;

  let owner = null;
  view.learnCleanup = () => { owner?.unload(); owner = null; };

  const groupDetails = (parent, g) => {
    const d = el(parent, 'details', 'os-shelf-group');
    d.open = st.open.includes(g.key);
    const summary = el(d, 'summary');
    el(summary, 'span', '', g.name); el(summary, 'span', 'os-shelf-count', `${g.paths.length} 份`);
    const list = el(d, 'div', 'os-shelf-list');
    const fill = () => { if (!list.childElementCount) for (const path of g.paths) bookRow(view, list, path, records[path], {where: false}); };
    if (d.open) fill();
    d.addEventListener('toggle', () => {
      st.open = d.open ? [...new Set([...st.open, g.key])] : st.open.filter(k => k !== g.key);
      if (d.open) fill();
    });
    return d;
  };
  const section = (title, cls = '') => {
    const s = el(scroller, 'section', `os-shelf-section ${cls}`);
    if (title) el(s, 'h3', 'os-shelf-title', title);
    return s;
  };

  function drawOverview() {
    let target = null;
    const questions = M.openQuestions(records);
    if (questions.length) {
      const s = section('待解疑问'); s.id = 'os-shelf-questions';
      for (const x of questions) questionRow(view, s, x);
      if (view.pendingQuestions) target = s;
    }
    view.pendingQuestions = false;
    const model = M.shelf({paths: pdfs, catalog: [...current, ...later], states, records});
    if (model.recent.length) {
      const s = section('最近读过');
      for (const r of model.recent) bookRow(view, s, r.path, records[r.path]);
    }
    // 一门课一枚，点进去是这门课的资料索引。窄窗口里列表栏收起了，这一行就是入口。
    const s = section('资料索引');
    const chips = el(s, 'div', 'os-learn-folders');
    for (const c of [...current, ...later]) {
      if (!M.materialIndex(view.snapshot.files, c, (states[c.id].folders || []))) continue;
      const color = ctx.colorOf(c.id);
      const chip = btn(chips, '', () => choose(c.id), `os-learn-folder${color ? ` is-c${color}` : ''}`);
      el(chip, 'span', '', c.title);
    }
    if (!chips.childElementCount) el(s, 'p', 'os-learn-hint', '还没有哪门课有资料索引（课程文件夹里的「代码 资料索引.md」，同步 WeBeep 时生成）。');
    if (model.others.length) {
      const o = section('其他 PDF');
      el(o, 'p', 'os-learn-hint', '不在任何一门课的关联文件夹里。插图目录里的 PDF 不列，搜索时能找到。');
      for (const g of model.others) groupDetails(o, g);
    }
    if (target) reveal(target);
  }

  async function drawCourse() {
    const books = (state.books || []).filter(path => live.has(path));
    const inFolders = pdfs.filter(path => folders.some(f => path.startsWith(f + '/')) && !books.includes(path) && !M.isAsset(path));
    if (books.length) {
      const s = section('教材');
      for (const path of books) bookRow(view, s, path, records[path], {own: path.startsWith('book/')});
    }
    const questions = M.openQuestions(records, [...books, ...inFolders]);
    if (questions.length) {
      const s = section('待解疑问');
      for (const q of questions) questionRow(view, s, q);
    }
    let target = null;
    if (index) {
      const s = section('', 'os-shelf-index');
      const box = el(s, 'div', 'os-shelf-md');
      wireLinks(view, box, index.path);
      owner = MD.markdownOwner();
      // 只显示最新学年，往年的在 md 里，底下提一句。
      const {text, hidden} = M.latestYear(M.indexBody(indexText));
      await MD.renderMarkdown(p.app, owner, box, text || '这篇资料索引是空的。', index.path);
      if (!box.isConnected) return;
      markProgress(view, box, index.path, records);
      // 写在索引上面：一眼看得出往年的为什么不在。
      const note = hidden.length ? el(null, 'p', 'os-learn-hint os-shelf-hidden', `只显示最新学年。${hidden.join('、')}在索引里，点「编辑索引 ↗」看全部。`) : null;
      if (note) s.insertBefore(note, box);
      // 课程主页点「01 课件」进来：滚到索引里这一节。点的是往年文件夹（「往年 2025-26」），落到底下那句话。
      if (st.anchor) target = [...box.querySelectorAll('h2,h3,h4')].find(h => h.textContent.trim().startsWith(st.anchor))
        || (note && hidden.some(h => h.includes(st.anchor)) ? note : null);
    } else {
      const s = section('课程文件夹');
      el(s, 'p', 'os-learn-hint', `还没有资料索引（课程文件夹里的「${course.id} 资料索引.md」，同步 WeBeep 时生成）。先列出关联文件夹里的 PDF。`);
      for (const g of M.materialGroups(inFolders, folders)) {
        const d = groupDetails(s, g);
        if (st.anchor && g.name === st.anchor) target = d;
      }
      if (!folders.length) {
        const none = el(s, 'div', 'os-learn-none');
        el(none, 'span', 'os-learn-hint', '没有关联课程文件夹。');
        btn(none, '关联文件夹', () => p.configureCourse(course), 'os-quiet');
      }
    }
    if (target) reveal(target);
    st.anchor = '';
  }

  async function draw() {
    owner?.unload(); owner = null;
    scroller.replaceChildren();
    const q = view.query.trim().toLowerCase();
    if (q) {
      const hits = pdfs.filter(path => path.toLowerCase().includes(q));
      if (!hits.length) view.empty(scroller, '没有匹配的 PDF', '缩短关键词，或换成所在文件夹的名字。');
      view.pageRows(scroller, hits, path => bookRow(view, scroller, path, records[path]));
      return;
    }
    if (course) await drawCourse();
    else drawOverview();
  }
  await draw();
}

module.exports = {prepareLearn, renderLearn, renderShelf, shelfSignature, loadKnowledge, masteryBar};
