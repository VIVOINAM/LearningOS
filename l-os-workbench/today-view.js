"use strict";
const {Notice, Modal} = require('obsidian');
const {el, btn: domBtn} = require('../shared/dom');
const TT = require('./timetable-model');
const TM = require('./task-model');
const TV = require('./task-view');
const CN = require('./class-notes');
const G = require('./knowledge-graph');
const Mastery = require('./mastery');
const CH = require('./course-home-model');
const QStore = require('./quiz-store');
const {isSummaryNote} = require('./summary-notes');
const {loadKnowledge} = require('./course-home-view');
const {dayKey, rankTodayTasks} = require('./console-model');
const {TODAY, toMap, toQuiz, toPractice, toActions, toCourse, toTab, fitBlocks} = require('./page-links');
const PS = require('./practice-store');
const PM = require('./practice-model');
const {renderMarkdown, markdownOwner} = require('../l-os-study/core/markdown-render');
const {toObsidianMarkdown, changesOnPaste} = require('../l-os-study/core/formula-model');
const M = require('./today-model');
const WB = require('./webeep-sync');

/**
 * 今日页（今日页重构方案，7.5.5）：一张玻璃底，左边主区、右边专注栏。
 *
 * - 此刻：现在最该做的一件事和一个按钮（today-model 的 nowCard）。
 * - 今天的课：一节一行，带这篇笔记写到哪（和回顾页课堂账本同一套）。没课的日子换成下一个上课日。
 * - 还欠什么：作业、考试、笔记、自测、复习、巩固、疑问，一类一行，只出现不为 0 的。
 * - 专注栏：专注表盘（计时的每秒一拍在 console-view.tick 里，这里只给它一块地方）、继续、今天（读数和上次 WeBeep 同步）。
 *
 * 每一行点得进去，那一页页头出「← 今日」（page-links.js）。数在 today-model.js，这里只读盘和画。
 */

const btn = (parent, label, action, cls = '') =>
  domBtn(parent, label, action, `os-button ${cls}`, error => new Notice(error.message || String(error)));
const dateForDay = key => new Date(`${key}T12:00:00`);
const itemOf = node => { node.dataset.item = '1'; return node; };
const title = path => String(path || '').split('/').pop().replace(/\.(md|pdf)$/i, '');

// ---------------------------------------------------------------- 读盘

/**
 * 今日页要读盘的都在这里读好：课堂账本（读最近几周的课堂笔记）、图谱、掌握度、最近一周的题库和作答。
 * console-view.refresh 先调它、读完再换页面；signature 和上次一样、又不是手动刷新，就不重画。
 */
async function prepareToday(view) {
  const p = view.plugin, now = new Date();
  const ledger = await Promise.resolve(p.classLedger?.(now)).catch(error => { console.error(error); return null; });
  let knowledge = {graphs: new Map(), latest: new Map(), week: '', quiz: null, answers: null};
  try { knowledge = await loadKnowledge(view); } catch (error) { console.error(error); }
  let practice = {pages: [], days: {}};
  try { practice = await PS.loadPractice(p); } catch (error) { console.error(error); }
  const data = model(view, {now, ledger, knowledge, practice});
  data.webeep = await WB.readRecord(p.app).catch(() => null);
  return {now, ledger, knowledge, data, signature: signature(view, data)};
}

/** 画出来的全部输入。每分钟也变一次：「还剩 N 分」「N 分钟后」跟着走。 */
function signature(view, d) {
  const p = view.plugin, s = view.snapshot, t = p.data.timer || {};
  const plainTask = t => t && [t.id || `${t.path}:${t.index}`, t.text, t.done, t.deleted, t.due, t.scheduled, t.priority];
  const clean = card => card && {...card, action: card.action && {...card.action, task: plainTask(card.action.task), course: card.action.course?.id}, link: card.link && {...card.link, task: plainTask(card.link.task), course: card.link.course?.id}, course: card.course?.id};
  return JSON.stringify([
    Math.floor(Date.now() / 60000), s.timetable?.path || '', clean(d.now), d.status,
    d.classes.map(r => [r.course.id, r.start, r.state, r.status, r.pages, r.last?.path]), d.classDay,
    d.debts.map(r => [r.kind, r.text, r.pill, r.chips?.map(c => c.id), r.task && plainTask(r.task)]), d.agent,
    d.cont, d.numbers, d.webeep, t.task || '', t.taskId || '',
  ]);
}

/** 从 snapshot 和读好的盘算出这一页要画的全部东西。 */
function model(view, {now, ledger, knowledge, practice = {pages: [], days: {}}}) {
  const p = view.plugin, s = view.snapshot, today = dayKey(now.getTime());
  const catalog = p.courseCatalog?.() || [], byId = new Map(catalog.map(c => [c.id, c]));
  const ctx = TV.context(view);
  const t = s.timetable, slots = t?.slots || [];
  const agenda = t ? TT.todayAgenda(slots, now) : [], next = t ? TT.nextClass(slots, now) : null;
  const {now: current} = CH.splitSemester(catalog, {semester: p.data.courseSemester || 1, timetableIds: new Set(slots.map(x => x.course.id))});

  // 上次笔记：今天有这门课，就是今天以前的；今天没这门课，今天的也算。
  const notes = s.files.filter(isSummaryNote);
  const classToday = new Set(agenda.map(a => a.slot.course.id));
  const lastNote = id => {
    const hit = CH.courseNotes(notes, id).find(n => n.date && (classToday.has(id) ? n.date < today : n.date <= today));
    return hit ? {key: hit.date, path: hit.path} : null;
  };
  const courseInfo = task => { const id = ctx.courseOf(task); return id ? byId.get(id) || {id, title: id} : null; };

  const ranked = rankTodayTasks({
    tasks: (s.allTasks || []).filter(TM.isOpen), courses: p.courseUrgencyMap?.() || {},
    courseOf: ctx.courseOf, currentTask: p.data.timer?.task || '', now: now.getTime(),
  });
  const tasks = M.urgentTasks(ranked, {today, isToday: TM.isToday});
  const exams = current.map(c => ({course: c, date: String(p.courseStateFor?.(c)?.exam || '')}))
    .filter(e => /^\d{4}-\d{2}-\d{2}$/.test(e.date)).map(e => ({...e, days: M.daysBetween(today, e.date)}));

  const thisWeek = Mastery.isoWeek(now.getTime());
  let quiz = null;
  if (knowledge.quiz?.courses) {
    quiz = M.quizDebt(knowledge.quiz.courses.map(b => ({course: b.course, ...CH.quizProgress(b, knowledge.answers)})));
    if (quiz) {
      quiz.week = knowledge.week;
      quiz.label = knowledge.week === thisWeek ? '本周' : knowledge.week === Mastery.isoWeek(now.getTime() - 7 * 86400000) ? '上周' : knowledge.week;
      quiz.courses = Object.fromEntries(quiz.blocks.map(b => [b.course, {...(byId.get(b.course) || {id: b.course, title: b.course}), short: ctx.shortOf(b.course)}]));
    }
  }
  // 练习：一个练习页一行，快考试的在前（practice-model.practiceDebts）。课程对上目录里的课，好上课程色。
  const examDays = Object.fromEntries(exams.map(e => [e.course.id, e.days]));
  const practiceRows = PM.practiceDebts(practice.pages, examDays).map(r => ({...r, course: r.page.course ? byId.get(r.page.course) || {id: r.page.course, title: r.page.course} : null}));
  const unfinished = M.unfinishedNotes(ledger, {agenda});
  const weak = [], stale = [];
  for (const c of current) {
    const graph = knowledge.graphs?.get?.(c.id), mine = CH.courseNotes(notes, c.id).map(n => n.file);
    if (graph) {
      const concepts = CH.masterySummary(graph, knowledge.latest).weak;
      if (concepts.length) weak.push({course: c, concepts});
      if (G.staleNotes(graph, mine).length) stale.push(c.id);
    } else if (mine.length) stale.push(c.id);
  }
  const due = (s.cards || []).filter(card => card.due <= now.getTime()).length;
  const questions = CH.openQuestions(p.study?.data?.records || {}).length;
  const card = M.nowCard({now, today, agenda, next, rooms: t?.rooms || {}, tasks, exams, quiz, practice: practiceRows, notes: unfinished, lastNote, courseInfo});
  const debts = M.debts({now, today, tasks, exams, notes: unfinished, quiz, practice: practiceRows, weak, due, questions, courseInfo});
  // 周五到周日还没有本周的题库：该叫 agent 出题了。
  const agent = M.agentLine({notMapped: stale.length, quizMissing: QStore.ENABLED && [5, 6, 0].includes(now.getDay()) && knowledge.week !== thisWeek});

  // 今天的课：一节一行。同一门课一天几节，笔记状态每行都写（是同一篇）。
  const status = new Map((ledger?.today?.rows || []).map(r => [r.course.id, r]));
  const classes = agenda.map(({slot, state, startsIn, endsIn}) => {
    const row = status.get(slot.course.id);
    return {course: slot.course, slot, start: slot.start, end: slot.end, room: slot.room, state, startsIn, endsIn,
      status: row?.status || '', pages: row?.note?.pages ?? null, row};
  });
  // 没课的日子换成下一个上课日的课，每门一行，点了翻上次笔记。
  const nextDay = ledger?.next?.key ? {key: ledger.next.key, rows: ledger.next.rows.map(r => ({course: r.course, start: r.sessions[0]?.start || '', room: r.sessions[0]?.room || '', last: r.last || null}))} : null;

  // 继续：最近翻页读过的课堂笔记（没有记录就取最新一篇），最近的 PDF。
  const recorded = p.data.lastClassNote?.path && p.app.vault.getAbstractFileByPath?.(p.data.lastClassNote.path) ? p.data.lastClassNote.path : '';
  const latest = recorded || notes.map(f => ({path: f.path, ...CN.parseNotePath(f.path)})).filter(n => n.key && n.key <= today).sort((a, b) => b.key.localeCompare(a.key))[0]?.path || '';
  const book = p.data.lastTextbook || '', record = book ? p.study?.data?.records?.[book] : null;
  const cont = {
    note: latest ? {path: latest, recorded: !!recorded, ...(CN.parseNotePath(latest) || {})} : null,
    pdf: book ? {path: book, page: Number(record?.position?.page) || 0, total: Number(record?.totalPages) || 0} : null,
  };
  const numbers = M.todayLine({focusMinutes: s.focus?.todayMinutes || 0, answered: M.answeredOn(knowledge.answers, today, ms => dayKey(ms)) + (practice.days[today] || 0), pdfPages: s.study?.todayPages || 0});
  return {now: card, status: M.statusLine({now, agenda, next, week: t ? TT.weekNumber(slots, now) : 0}), classes, classDay: nextDay, hasTimetable: !!t,
    debts, agent, cont, numbers, colorOf: ctx.colorOf, ctx, week: knowledge.week};
}

// ---------------------------------------------------------------- 画

/** prep：prepareToday 的结果。这里只画，不读盘。 */
function renderToday(view, prep) {
  const d = prep.data;
  const panel = view.panel(view.content, '今日', '', 'os-fill os-today-panel');
  panel.head.hidden = true;
  const body = panel.body; body.classList.add('os-today'); delete body.dataset.scroll; body.tabIndex = -1;
  const main = el(body, 'div', 'os-today-main');
  renderNow(view, main, d);
  const pair = el(main, 'div', 'os-today-pair');
  renderClasses(view, pair, d);
  renderDebts(view, pair, d);
  const side = el(body, 'aside', 'os-today-side'); side.setAttribute('aria-label', '专注与继续');
  view.renderFocus(side);
  renderContinue(view, side, d);
  renderNumbers(view, side, d);
  fitBlocks(view, body, 'todayCleanup');
}

function block(parent, heading, links = [], cls = '') {
  const section = el(parent, 'section', `os-today-block ${cls}`);
  const head = el(section, 'header', 'os-today-block-head');
  el(head, 'h3', '', heading);
  const more = el(head, 'span', 'os-today-more-count'); more.hidden = true;
  const tools = el(head, 'div', 'os-today-block-tools');
  for (const [label, fn] of links.filter(Boolean)) btn(tools, label, fn, 'os-quiet os-today-link');
  const bodyEl = el(section, 'div', 'os-today-block-body'); bodyEl.dataset.fit = '';
  // 一屏放不下的行收起来，块头写「还有 N 项」。
  bodyEl.onFit = n => { more.hidden = !n; more.textContent = n ? `还有 ${n} 项` : ''; };
  return {section, head, tools, body: bodyEl};
}

/** 按 today-model 给的动作 id 跳转。 */
function run(view, action) {
  const p = view.plugin;
  switch (action?.id) {
    case 'class-note': return p.openClassNote(action.course);
    case 'task-focus': return p.startTaskFocus(action.task);
    case 'task': return toActions(view, null, action.task);
    case 'open-note': return p.open(action.path);
    case 'course-home': return toCourse(view, action.course);
    case 'quiz': return toQuiz(view, action.course || null, view.todayWeek || '', TODAY);
    case 'quiz-all': return toQuiz(view, null, view.todayWeek || '', TODAY);
    case 'practice': return toPractice(view, action.key || '', TODAY);
    case 'practice-all': return toPractice(view, '', TODAY);
    case 'daily': return toTab(view, 'daily');
    case 'schedule': return toTab(view, 'schedule');
    // 间隔复习页暂时收起（7.5.6）：直接开最早到期那一篇的复习。
    case 'recall': { const due = (view.snapshot.cards || []).filter(c => c.due <= Date.now()); return due[0] ? view.owner('l-os-recall')?.review(due[0].key || due[0].path) : null; }
    case 'books': return toTab(view, 'books', TODAY, () => { view.pendingQuestions = true; });
    case 'map': return toMap(view, action.course, action.key || '', TODAY);
    case 'note': return p.openClassNote(action.row.course, dateForDay(action.row.key));
    default: return null;
  }
}

function renderNow(view, parent, d) {
  view.todayWeek = d.week;
  const card = d.now;
  const color = card?.course ? d.colorOf(card.course.id) : 0;
  const section = el(parent, 'section', `os-today-now${color ? ` is-c${color}` : ''} is-${card?.kind || 'idle'}`);
  section.setAttribute('aria-label', '此刻');
  if (!card) { el(section, 'p', 'os-today-now-kicker', d.hasTimetable ? '今天' : '还没有课表'); return; }
  const text = el(section, 'div', 'os-today-now-text');
  el(text, 'p', 'os-today-now-kicker', card.kicker);
  el(text, 'h2', 'os-today-now-title', card.title);
  if (card.meta) el(text, 'p', 'os-today-now-meta', card.meta);
  const go = el(section, 'div', 'os-today-now-go');
  if (card.link) btn(go, `${card.link.label} →`, () => run(view, card.link), 'os-quiet os-today-now-link');
  btn(go, card.action.label, () => run(view, card.action), 'os-primary os-today-now-action');
}

// 和回顾页课堂账本同一套字；不足两页时写出量到的页数。
const NOTE_TONE = {done: 'is-green', short: 'is-warm', empty: 'is-warm', measuring: 'is-quiet', missing: 'is-alert'};
const NOTE_LABEL = {missing: '未建', empty: '空壳', short: '不足两页', done: '已总结', measuring: '量页数中'};
function notePill(parent, status, pages) {
  if (!status) return;
  const label = status === 'short' && pages != null ? `${Math.round(pages * 10) / 10} / 2 页` : NOTE_LABEL[status];
  el(parent, 'span', `os-pill ${NOTE_TONE[status] || ''}`, label);
}

function renderClasses(view, parent, d) {
  const p = view.plugin;
  if (!d.hasTimetable) {
    const box = block(parent, '今天的课', [['课表 →', () => toTab(view, 'schedule')]], 'is-classes');
    el(box.body, 'p', 'os-today-empty', '库里还没有课表笔记。');
    return;
  }
  const noClass = !d.classes.length;
  const heading = noClass ? (d.classDay ? `下次上课 · ${M.dayLabel(d.classDay.key)}` : '今天没课') : '今天的课';
  const box = block(parent, heading, [['课表 →', () => toTab(view, 'schedule')]], 'is-classes');
  if (noClass) {
    for (const r of d.classDay?.rows || []) {
      const color = d.colorOf(r.course.id);
      const row = itemOf(el(box.body, 'div', `os-today-row${color ? ` is-c${color}` : ''}`));
      rowAction(row, () => r.last ? p.open(r.last.path) : toCourse(view, r.course), `${r.course.title}，${r.last ? '翻上次笔记' : '还没有笔记，打开课程主页'}`);
      const time = el(row, 'span', 'os-today-row-time'); el(time, 'strong', '', r.start);
      const main = el(row, 'span', 'os-today-row-main');
      courseLink(view, main, r.course);
      el(main, 'span', '', [r.room, r.last ? `上次 ${M.md(r.last.key)}` : '还没有笔记'].filter(Boolean).join(' · '));
      el(el(row, 'span', 'os-today-row-end'), 'span', 'os-today-go', r.last ? '翻上次 →' : '主页 →');
    }
    if (!d.classDay?.rows?.length) el(box.body, 'p', 'os-today-empty', '接下来没有课。');
    return;
  }
  for (const c of d.classes) {
    const color = d.colorOf(c.course.id);
    const row = itemOf(el(box.body, 'div', `os-today-row${color ? ` is-c${color}` : ''} is-${c.state}`));
    rowAction(row, () => p.openClassNote(c.course), `${c.start} 到 ${c.end}，${c.course.title}，教室 ${c.room}${c.state === 'done' ? '，已结束' : ''}，打开今天的课堂笔记`);
    const time = el(row, 'span', 'os-today-row-time'); el(time, 'strong', '', c.start); el(time, 'span', '', c.end);
    const main = el(row, 'span', 'os-today-row-main');
    courseLink(view, main, c.course);
    el(main, 'span', '', c.room);
    const end = el(row, 'span', 'os-today-row-end');
    if (c.state === 'now') el(end, 'span', 'os-pill is-green', `进行中 · 还剩 ${c.endsIn} 分`);
    else if (c.state === 'next') el(end, 'span', 'os-pill is-warm', c.startsIn < 60 ? `${c.startsIn} 分钟后` : '下一节');
    notePill(end, c.state === 'later' || c.state === 'next' ? (c.status === 'missing' ? '' : c.status) : c.status, c.pages);
  }
  // 块底一行：下一个上课日，每门课一个「翻上次 →」。
  if (d.classDay?.rows?.length) {
    const line = itemOf(el(box.body, 'div', 'os-today-nextline'));
    el(line, 'strong', '', `下次 ${M.dayLabel(d.classDay.key)}`);
    for (const r of d.classDay.rows) {
      const color = d.colorOf(r.course.id);
      const b = btn(line, `${d.ctx.shortOf(r.course.id)} ${r.last ? '翻上次' : '主页'} →`, () => r.last ? p.open(r.last.path) : toCourse(view, r.course), `os-quiet os-today-next${color ? ` is-c${color}` : ''}`);
      b.setAttribute('aria-label', `${r.course.title}：${r.last ? `翻上次笔记（${M.md(r.last.key)}）` : '打开课程主页'}`);
    }
  }
}

/** 整行点了做 fn；行里的课名是另一个按钮（进课程主页），不触发整行。 */
function rowAction(row, fn, label) {
  row.tabIndex = 0; row.setAttribute('role', 'button'); row.setAttribute('aria-label', label);
  const go = () => Promise.resolve().then(fn).catch(e => new Notice(e.message || String(e)));
  row.addEventListener('click', e => { if (!e.target.closest?.('.os-today-course, .os-today-chip')) go(); });
  row.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target === row) { e.preventDefault(); go(); } });
}
function courseLink(view, parent, course) {
  const b = btn(parent, course.title, () => toCourse(view, course), 'os-today-course');
  b.setAttribute('aria-label', `${course.title}：打开课程主页`);
  return b;
}

function renderDebts(view, parent, d) {
  const box = block(parent, '还欠什么', [['行动 →', () => toActions(view, null, null)]], 'is-debts');
  if (!d.debts.length) el(box.body, 'p', 'os-today-empty', '今天不欠什么。');
  for (const r of d.debts) {
    if (r.kind === 'task') {
      itemOf(TV.taskRow(view, box.body, r.task, d.ctx, {
        onOpen: t => toActions(view, null, t).catch(e => new Notice(e.message)),
        onCheck: (t, row) => TV.toggleDone(view, t, row),
      }));
      continue;
    }
    const color = r.course ? d.colorOf(r.course.id) : 0;
    const row = itemOf(el(box.body, 'div', `os-today-row is-debt is-${r.kind}${color ? ` is-c${color}` : ''}`));
    rowAction(row, () => run(view, r.go), `${r.label}：${r.text}`);
    el(row, 'span', 'os-today-kind', r.label);
    const main = el(row, 'span', 'os-today-row-main');
    el(main, 'strong', '', r.text);
    if (r.chips?.length) {
      const chips = el(main, 'span', 'os-today-chips');
      for (const c of r.chips) {
        const chip = btn(chips, c.title, () => toMap(view, r.course, c.id, TODAY), 'os-pill is-warm os-today-chip');
        chip.title = `在知识地图里打开「${c.title}」`;
      }
    }
    const end = el(row, 'span', 'os-today-row-end');
    if (r.pill) el(end, 'span', `os-pill ${r.pill[1] ? `is-${r.pill[1]}` : 'is-quiet'}`, r.pill[0]);
    else el(end, 'span', 'os-today-go', r.kind === 'weak' ? '知识地图 →' : '→');
  }
  if (d.agent) el(box.section, 'p', 'os-today-agent', d.agent);
}

function renderContinue(view, parent, d) {
  const p = view.plugin, {note, pdf} = d.cont;
  const box = block(parent, '继续', [['书架 →', () => toTab(view, 'books')]], 'is-continue');
  if (note) {
    const color = note.course ? d.colorOf(note.course.id) : 0;
    const row = itemOf(el(box.body, 'div', `os-today-row is-cont${color ? ` is-c${color}` : ''}`));
    rowAction(row, () => p.open(note.path), `继续读课堂笔记：${title(note.path)}`);
    el(row, 'span', 'os-today-kind', '笔记');
    const main = el(row, 'span', 'os-today-row-main');
    el(main, 'strong', '', note.key ? `${M.md(note.key)} ${note.course?.title || ''}` : title(note.path));
    el(main, 'span', '', note.recorded ? '翻页阅读' : '最新一篇 · 翻页阅读');
  }
  if (pdf) {
    const row = itemOf(el(box.body, 'div', 'os-today-row is-cont'));
    rowAction(row, () => p.openLastTextbook(), `继续读 PDF：${title(pdf.path)}`);
    el(row, 'span', 'os-today-kind', 'PDF');
    const main = el(row, 'span', 'os-today-row-main');
    el(main, 'strong', '', title(pdf.path));
    el(main, 'span', '', pdf.page ? (pdf.total ? `第 ${pdf.page} / ${pdf.total} 页` : `上次停在第 ${pdf.page} 页`) : '打开接着读');
    // 进度条只在知道总页数时画：用「已读 / 未知」凑一根条，画出来的位置是假的。
    if (pdf.page && pdf.total) {
      const track = el(main, 'span', 'os-read-track'), fill = el(track, 'span', 'os-read-fill');
      fill.style.width = `${(Math.max(0, Math.min(1, pdf.page / pdf.total)) * 100).toFixed(1)}%`;
      track.setAttribute('role', 'progressbar'); track.setAttribute('aria-valuemin', '0'); track.setAttribute('aria-valuemax', String(pdf.total)); track.setAttribute('aria-valuenow', String(pdf.page));
      track.setAttribute('aria-label', `阅读进度：第 ${pdf.page} 页，共 ${pdf.total} 页`);
    }
  }
  if (!note && !pdf) el(box.body, 'p', 'os-today-empty', '翻页读过的课堂笔记、打开过的 PDF 会出现在这里。');
}

/**
 * 今天：没有块头，两行都是整行按钮——读数（点了去回顾页）、上次 WeBeep 同步（点开同步记录）。
 * 原来是块头「今天 · 回顾 →」加一行读数和近 12 周的小热力图，右栏在 900 高的窗口里要滚；热力只在回顾页看。
 */
function renderNumbers(view, parent, d) {
  const box = el(parent, 'section', 'os-today-block is-numbers');
  box.setAttribute('aria-label', '今天');
  const stats = btn(box, '', () => toTab(view, 'daily'), 'os-quiet os-today-stat');
  el(stats, 'strong', 'os-today-stat-label', '今天');
  const line = el(stats, 'span', 'os-today-numbers');
  d.numbers.forEach(([label, value, unit], i) => {
    el(line, 'span', '', `${i ? ' · ' : ''}${label}`); el(line, 'strong', '', String(value)); if (unit) el(line, 'span', '', unit);
  });
  el(stats, 'span', 'os-today-go', '回顾 →');
  stats.setAttribute('aria-label', `今天${d.numbers.map(([l, v, u]) => ` ${l} ${v}${u}`).join('，')}，打开回顾`);
  const w = d.webeep;
  if (!w) return;
  const when = `${w.key === dayKey() ? '今天' : M.md(w.key)} ${w.time}`;
  const what = [w.summary.replace(/，/g, ' · '), w.announcements ? `公告 ${w.announcements}` : ''].filter(Boolean).join(' · ');
  const sync = btn(box, '', () => view.plugin.open(WB.RECORD), 'os-quiet os-today-stat os-today-sync');
  sync.setAttribute('aria-label', `WeBeep 上次同步 ${when}：${what}，打开同步记录`);
  el(sync, 'strong', 'os-today-stat-label', 'WeBeep');
  el(sync, 'span', '', `${when} · ${what}`);
  el(sync, 'span', 'os-today-go', '→');
}

// ---------------------------------------------------------------- 闪念

/**
 * 闪念：原来常驻今日页中栏、占 330px，上线以来只用过一天。收成专注块头上的一个按钮，
 * 点开是一个玻璃弹层，里面还是那个输入框和排版预览。草稿照旧自动保存，照旧「存入日记」，Ctrl+Enter 也是。
 */
class QuickNotesModal extends Modal {
  constructor(view) { super(view.plugin.app); this.view = view; }
  onOpen() {
    const view = this.view, p = view.plugin, root = this.contentEl;
    this.modalEl?.classList?.add('os-quick-notes-modal');
    root.replaceChildren();
    el(root, 'h2', 'os-quick-notes-title', '闪念');
    el(root, 'p', 'os-quick-notes-hint', '随手记一句，不切页、不碰计时。自动保存；存入日记时才写进今天的日记。');
    const input = el(root, 'textarea', 'os-scratchpad-input');
    input.rows = 5; input.value = p.data.quickNotesDraft || '';
    input.placeholder = '丢下一句想法；粘贴 \\( \\) 或 \\[ \\] 公式会自动排版…';
    input.setAttribute('aria-label', '快捷闪念草稿'); input.spellcheck = false;
    const preview = el(root, 'div', 'os-scratchpad-preview');
    preview.setAttribute('aria-live', 'polite'); preview.setAttribute('aria-label', '闪念排版预览');
    this.owner = markdownOwner();
    const paint = () => {
      const markdown = toObsidianMarkdown(input.value);
      if (!markdown) { preview.replaceChildren(); preview.classList.remove('markdown-rendered', 'is-raw'); el(preview, 'span', 'os-scratchpad-placeholder', 'LaTeX 与 Markdown 预览'); return; }
      renderMarkdown(p.app, this.owner, preview, markdown, `05 日记/${dayKey()}.md`);
    };
    const persist = () => {
      p.data.quickNotesDraft = input.value.slice(0, 20000);
      clearTimeout(this.timer);
      this.timer = setTimeout(() => p.save().catch(error => new Notice(`闪念未保存：${error.message}`)), 320);
    };
    const archive = async () => {
      clearTimeout(this.timer);
      const markdown = toObsidianMarkdown(input.value);
      if (!markdown) { new Notice('先写下一点内容。'); input.focus(); return; }
      await p.archiveQuickNote(markdown); input.value = ''; paint(); new Notice('闪念已写入今日日记。'); this.close();
    };
    const clear = async () => { clearTimeout(this.timer); input.value = ''; p.data.quickNotesDraft = ''; await p.save(); paint(); input.focus(); };
    input.addEventListener('input', () => { persist(); clearTimeout(this.previewTimer); this.previewTimer = setTimeout(paint, 220); });
    input.addEventListener('paste', event => { const text = event.clipboardData?.getData('text/plain'); if (!text || !changesOnPaste(text)) return; event.preventDefault(); input.setRangeText(toObsidianMarkdown(text), input.selectionStart || 0, input.selectionEnd || 0, 'end'); persist(); paint(); });
    input.addEventListener('keydown', event => { if (!event.isComposing && event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); archive().catch(error => new Notice(error.message)); } });
    const actions = el(root, 'div', 'os-quick-notes-actions');
    btn(actions, '清空', clear, 'os-quiet').setAttribute('aria-label', '清空快捷闪念草稿');
    btn(actions, '存入日记', archive, 'os-primary').setAttribute('aria-label', '把快捷闪念写入今日日记');
    paint();
    setTimeout(() => input.focus(), 0);
  }
  onClose() {
    clearTimeout(this.previewTimer);
    if (this.timer) { clearTimeout(this.timer); this.view.plugin.save().catch(console.error); }
    this.owner?.unload?.();
    this.contentEl.replaceChildren();
  }
}
const openQuickNotes = view => new QuickNotesModal(view).open();

module.exports = {prepareToday, renderToday, openQuickNotes, model};
