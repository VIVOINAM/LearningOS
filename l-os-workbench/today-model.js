"use strict";
/**
 * 今日页（今日页重构方案）要的数。纯函数，不碰 Obsidian；读盘和画在 today-view.js。
 *
 * 今日页只回答三个问题，按这个顺序：现在该做什么（此刻）、今天的课到哪了、还欠什么。
 *
 * - 此刻：按固定顺序挑第一件成立的事，只给一个主按钮。第二件去「还欠什么」里找，不在这里并排摆。
 * - 还欠什么：一类一行，只出现数不为 0 的。复习、巩固、疑问、考试现在多半是 0，
 *   位置是给 7.6 之后的数据留的：数据一有就出现，不用再改一次页面。
 * - 课表只排周一到周四：一周有三天没课。没课的日子「今天的课」换成下一个上课日，不画空卡。
 */
const TT = require('./timetable-model');
const CL = require('./class-ledger');

/** 下一节课在这么多分钟以内，此刻就提醒「翻上次笔记」。 */
const SOON_MINUTES = 120;
/** 考试在这么多天以内，此刻就提醒。「还欠什么」里的考试放宽到两周。 */
const EXAM_NOW_DAYS = 3, EXAM_DEBT_DAYS = 14;
/** 练习：考试在这么多天以内，没练熟的题型也值得占「此刻」那张卡（和 practice-model.EXAM_DAYS 一致）。 */
const PRACTICE_EXAM_DAYS = 14;
/** 作业截止在这么多天以内才进「还欠什么」；逾期和今天的永远进。 */
const TASK_DAYS = 7;

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const dateOf = key => new Date(`${key}T12:00:00`);
/** 两个 YYYY-MM-DD 相差几天（b - a）。 */
const daysBetween = (a, b) => Math.round((dateOf(b) - dateOf(a)) / 86400000);
const md = key => `${Number(key.slice(5, 7))}/${Number(key.slice(8, 10))}`;
const WEEKDAY = '日一二三四五六';
const weekdayOf = key => `周${WEEKDAY[dateOf(key).getDay()]}`;
/** 「周四 10/1」。 */
const dayLabel = key => key ? `${weekdayOf(key)} ${md(key)}` : '';

/** 任务离截止还有几天；没有截止日返回 null。 */
function dueDays(task, today) {
  return DAY.test(task?.due || '') ? daysBetween(today, task.due) : null;
}
function dueLabel(days) {
  if (days == null) return '';
  if (days < 0) return `逾期 ${-days} 天`;
  if (days === 0) return '今天截止';
  if (days === 1) return '明天截止';
  return `${days} 天后截止`;
}

/**
 * 进「还欠什么」的作业：逾期、今天截止、计划在今天或顺延到今天的（isToday）、7 天内截止的。
 * ranked：按 rankTodayTasks 排好的未完成任务。保持它的顺序。
 */
function urgentTasks(ranked = [], {today, isToday = () => false} = {}) {
  return ranked.filter(t => !t.done && !t.deleted).filter(t => {
    const d = dueDays(t, today);
    return isToday(t, today) || (d != null && d <= TASK_DAYS);
  });
}

/**
 * 这一周自测的进度。blocks：题库里各门课那一段的 quizProgress 结果 [{course, total, answered}]。
 * 全部答完返回 null（不欠）。next：第一门没答完的课。
 */
function quizDebt(blocks = []) {
  const list = blocks.filter(Boolean);
  if (!list.length) return null;
  const total = list.reduce((n, b) => n + b.total, 0), answered = list.reduce((n, b) => n + b.answered, 0);
  if (answered >= total) return null;
  const next = list.find(b => b.answered < b.total);
  return {total, answered, next: next.course, blocks: list};
}

/** 首次作答里有几题是今天答的。doc：作答文件；dayOf：时间戳 → YYYY-MM-DD（按本地时区）。 */
function answeredOn(doc, today, dayOf) {
  const seen = new Set();
  let n = 0;
  for (const a of Array.isArray(doc?.attempts) ? doc.attempts : []) {
    const key = `${a?.course}/${a?.question}`;
    if (!a?.first || !a.at || seen.has(key)) continue;
    seen.add(key);
    if (dayOf(Date.parse(a.at)) === today) n++;
  }
  return n;
}

/** 账本里还没写完的笔记（不含正在量页数的）：今天已上完的在前，然后上一个上课日、更早的。 */
function unfinishedNotes(ledger, {agenda = []} = {}) {
  if (!ledger) return [];
  const ended = new Set(agenda.filter(a => a.state === 'done').map(a => a.slot.course.id));
  // 同一门课一天几节，最后一节上完才算这篇该写了。
  const running = new Set(agenda.filter(a => a.state !== 'done').map(a => a.slot.course.id));
  const today = (ledger.today?.rows || []).filter(r => ended.has(r.course.id) && !running.has(r.course.id));
  const rows = [...today, ...(ledger.prev?.rows || []), ...(ledger.backlog || [])];
  const label = r => r.status === 'short' && r.note?.pages != null ? `${Math.round(r.note.pages * 10) / 10} / ${CL.TARGET_PAGES} 页` : CL.STATUS_LABEL[r.status];
  return rows.filter(r => r.status !== 'done' && r.status !== 'measuring').map(r => ({...r, label: label(r)}));
}

/**
 * 此刻。按下表挑第一件成立的事：
 *
 * 1 正在上课 → 记今天的笔记
 * 2 作业今天截止或已逾期 → 开始专注（带这条任务）
 * 3 下一节课在两小时内 → 翻上次笔记
 * 4 三天内有考试 → 课程主页
 * 5 本周自测没答完 → 继续自测；周五起提到第 2 位（7.8.0 起自测收起，quiz 恒为空）
 * 5′ 练习有错题，或两周内考试、还有题型没练熟 → 练习页（practice：practiceDebts 的行，带 course）
 * 6 今天上完的课有笔记没写完 → 打开那篇
 * 7 下一节课（哪天都行）→ 翻上次笔记；连下一节都没有 → 课表
 *
 * 返回 {kind, course, kicker, title, meta, action:{id, label, ...}, link:{id, label, ...}|null}。
 * action / link 的 id 由 today-view 解释成跳转。
 */
function nowCard({now = new Date(), today, agenda = [], next = null, rooms = {}, tasks = [], exams = [], quiz = null, practice = [], notes = [], lastNote = () => null, courseInfo = t => t.courseInfo || null} = {}) {
  const courseLink = course => ({id: 'course-home', label: '课程主页', course});
  const place = slot => [slot.room, rooms[slot.room]?.address?.split(' · ').slice(1).join(' · ')].filter(Boolean).join(' · ');
  const lastLine = course => { const last = lastNote(course.id); return last ? `上次笔记 ${md(last.key)}` : '还没有笔记'; };
  const prep = (course, kicker, meta) => {
    const last = lastNote(course.id);
    return {kind: 'soon', course, kicker, title: course.title, meta,
      action: last ? {id: 'open-note', label: '翻上次笔记', path: last.path} : {id: 'course-home', label: '课程主页', course},
      link: last ? courseLink(course) : null};
  };

  const pickers = [];
  // 1 正在上课
  pickers.push(() => {
    const cur = agenda.find(a => a.state === 'now');
    if (!cur) return null;
    const {slot} = cur;
    return {kind: 'class', course: slot.course, kicker: '正在上', title: slot.course.title,
      meta: [`进行中，还剩 ${cur.endsIn} 分`, place(slot)].filter(Boolean).join(' · '),
      action: {id: 'class-note', label: '记今天的笔记', course: slot.course}, link: courseLink(slot.course)};
  });
  // 2 作业今天截止或逾期
  pickers.push(() => {
    const task = tasks.find(t => { const d = dueDays(t, today); return d != null && d <= 0; });
    if (!task) return null;
    const d = dueDays(task, today);
    return {kind: 'task', course: courseInfo(task), kicker: d < 0 ? `作业 · ${dueLabel(d)}` : '作业 · 今天截止', title: task.text,
      meta: [courseInfo(task)?.title, task.due ? `截止 ${md(task.due)}` : ''].filter(Boolean).join(' · '),
      action: {id: 'task-focus', label: '开始专注', task}, link: {id: 'task', label: '任务卡', task}};
  });
  // 3 下一节课在两小时内
  pickers.push(() => {
    const soon = agenda.find(a => a.state === 'next' && a.startsIn <= SOON_MINUTES);
    if (!soon) return null;
    const {slot} = soon;
    return prep(slot.course, `下一节 · ${soon.startsIn < 60 ? `${soon.startsIn} 分钟后` : TT.relative({inDays: 0, startsIn: soon.startsIn, slot})}`,
      [`${slot.start}–${slot.end}`, place(slot), lastLine(slot.course)].filter(Boolean).join(' · '));
  });
  // 4 三天内的考试
  pickers.push(() => {
    const exam = exams.filter(e => e.days >= 0 && e.days <= EXAM_NOW_DAYS).sort((a, b) => a.days - b.days)[0];
    if (!exam) return null;
    return {kind: 'exam', course: exam.course, kicker: exam.days === 0 ? '考试 · 就是今天' : `考试 · 还有 ${exam.days} 天`, title: exam.course.title,
      meta: `考试 ${md(exam.date)}`, action: {id: 'course-home', label: '课程主页', course: exam.course}, link: null};
  });
  // 5 本周自测
  const quizPick = () => {
    if (!quiz) return null;
    const course = quiz.courses?.[quiz.next] || null;
    return {kind: 'quiz', course: null, kicker: '周五自测', title: `${quiz.label || '本周'} ${quiz.answered} / ${quiz.total}`,
      meta: quiz.blocks.map(b => `${quiz.courses?.[b.course]?.short || quiz.courses?.[b.course]?.title || b.course} ${b.answered}/${b.total}`).join(' · '),
      action: {id: 'quiz', label: '继续自测', course}, link: {id: 'quiz-all', label: '看这周的题'}};
  };
  if (now.getDay() === 5) pickers.splice(1, 0, quizPick); else pickers.push(quizPick);
  // 5′ 练习：只挑值得占这张卡的（有错题，或快考试了还没练熟）；只是有题型没自评，留在「还欠什么」里。
  pickers.push(() => {
    const row = practice.find(r => r.urgent);
    if (!row) return null;
    const {page} = row, soon = row.exam != null && row.exam <= PRACTICE_EXAM_DAYS;
    return {kind: 'practice', course: row.course || null,
      kicker: soon ? `练习 · ${row.exam === 0 ? '今天考试' : `考试还有 ${row.exam} 天`}` : `练习 · 错题 ${row.wrong}`,
      title: page.title, meta: [row.course?.title, practiceText(page.progress)].filter(Boolean).join(' · '),
      action: {id: 'practice', label: row.wrong ? '重做错题' : '继续练', key: page.key}, link: {id: 'practice-all', label: '全部练习'}};
  });
  // 6 今天上完的课，笔记没写完
  pickers.push(() => {
    const ended = new Set(agenda.filter(a => a.state === 'done').map(a => a.slot.course.id));
    const mine = notes.filter(r => r.key === today && ended.has(r.course.id));
    if (!mine.length) return null;
    const first = mine[0], allDone = agenda.length && agenda.every(a => a.state === 'done');
    const courses = new Set(agenda.map(a => a.slot.course.id)).size;
    return {kind: 'notes', course: first.course,
      kicker: allDone ? `今天 ${courses} 门课，${mine.length} 篇还没总结` : `上完的课还有 ${mine.length} 篇没写完`,
      title: first.course.title, meta: `笔记 · ${first.label || ''}${mine.length > 1 ? ` · 还有 ${mine.slice(1).map(r => r.course.title).join('、')}` : ''}`,
      action: {id: 'class-note', label: first.status === 'missing' ? '建今天的笔记' : '接着写', course: first.course}, link: {id: 'daily', label: '课堂回顾'}};
  });
  // 7 下一节
  pickers.push(() => {
    if (!next) return {kind: 'idle', course: null, kicker: agenda.length ? '今天的课上完了' : '今天没课', title: '接下来没有课',
      meta: '课表上这学期的课都上完了。', action: {id: 'schedule', label: '看课表'}, link: null};
    const when = next.inDays === 1 ? `明天 ${next.slot.start}` : `${dayLabel(next.key)} ${next.slot.start}`;
    // 今天还有课、只是离得远（早上七点半看中午的课）：写几小时后，不写「上完了」。
    const kicker = next.inDays === 0 ? `下一节 · ${TT.relative(next)}` : `${agenda.length ? '今天的课上完了' : '今天没课'} · 下一节 ${when}`;
    return prep(next.slot.course, kicker,
      [next.slot.room, lastLine(next.slot.course)].filter(Boolean).join(' · '));
  });
  for (const pick of pickers) { const card = pick(); if (card) return card; }
  return null;
}

/**
 * 还欠什么。一类一行（作业、笔记一条一行），只出现不为 0 的。顺序：作业、考试、笔记、自测、复习、巩固、疑问；
 * 周五到周日自测提到作业后面。每行：{kind, label, course, text, pill:[文字, 语气]|null, go, ...}。
 * 语气：alert（有问题）、warm（属性）、''（中性）。
 */
function debts({now = new Date(), today, tasks = [], exams = [], notes = [], quiz = null, practice = [], weak = [], due = 0, questions = 0, courseInfo = t => t.courseInfo || null} = {}) {
  const out = {tasks: [], exams: [], notes: [], quiz: [], practice: [], recall: [], weak: [], questions: []};
  for (const task of tasks) {
    const d = dueDays(task, today);
    out.tasks.push({kind: 'task', label: '作业', course: courseInfo(task), task, text: task.text,
      pill: d == null ? null : [dueLabel(d), d <= 1 ? 'alert' : ''], go: {id: 'task', task}});
  }
  for (const e of exams.filter(e => e.days >= 0 && e.days <= EXAM_DEBT_DAYS).sort((a, b) => a.days - b.days))
    out.exams.push({kind: 'exam', label: '考试', course: e.course, text: e.course.title,
      pill: [e.days === 0 ? '今天考试' : `考试还有 ${e.days} 天`, e.days <= EXAM_NOW_DAYS ? 'alert' : 'warm'], go: {id: 'course-home', course: e.course}});
  for (const r of notes)
    out.notes.push({kind: 'note', label: '笔记', course: r.course, text: `${md(r.key)} ${r.course.title}`,
      pill: [r.label, r.status === 'missing' ? 'alert' : 'warm'], go: {id: 'note', row: r}});
  if (quiz) out.quiz.push({kind: 'quiz', label: '自测', course: null, text: `${quiz.label || '本周'} ${quiz.answered} / ${quiz.total}${quiz.courses?.[quiz.next] ? ` · 下一门 ${quiz.courses[quiz.next].title}` : ''}`,
    pill: ['继续', ''], go: {id: 'quiz', course: quiz.courses?.[quiz.next] || null}});
  // 练习：一个练习页一行。有错题写错题，否则写几个题型待练；三天内考试标红。
  for (const r of practice) {
    const close = r.exam != null && r.exam <= EXAM_NOW_DAYS;
    out.practice.push({kind: 'practice', label: '练习', course: r.course || null, text: r.page.title,
      pill: r.wrong ? [`错题 ${r.wrong}`, close ? 'alert' : 'warm'] : [`待练 ${r.todo} 个题型`, close ? 'alert' : ''], go: {id: 'practice', key: r.page.key}});
  }
  if (due > 0) out.recall.push({kind: 'recall', label: '复习', course: null, text: `${due} 篇到期复习`, pill: ['间隔复习', ''], go: {id: 'recall'}});
  for (const w of weak.filter(w => w.concepts.length))
    out.weak.push({kind: 'weak', label: '巩固', course: w.course, text: `${w.concepts.length} 个概念需巩固`, chips: w.concepts.slice(0, 3), pill: null, go: {id: 'map', course: w.course}});
  if (questions > 0) out.questions.push({kind: 'question', label: '疑问', course: null, text: `${questions} 个待解疑问`, pill: ['书架', ''], go: {id: 'books'}});
  const weekend = [5, 6, 0].includes(now.getDay());
  const order = weekend ? ['tasks', 'quiz', 'exams', 'notes', 'practice', 'recall', 'weak', 'questions'] : ['tasks', 'exams', 'notes', 'quiz', 'practice', 'recall', 'weak', 'questions'];
  return order.flatMap(k => out[k]);
}

/** 「等 agent」那一行：人不欠，是该叫 agent 干活。notMapped：有笔记还没进图谱的课数；quizMissing：本周题库还没出。 */
function agentLine({notMapped = 0, quizMissing = false} = {}) {
  const parts = [];
  if (notMapped) parts.push(`${notMapped} 门课有笔记还没整理进图谱`);
  if (quizMissing) parts.push('本周自测还没出题');
  return parts.length ? `等 agent：${parts.join(' · ')}` : '';
}

/** 页头状态行：「9月30日 周三 · 第 3 周 · 3 节课，下一节 14:15」。 */
function statusLine({now = new Date(), agenda = [], next = null, week = 0} = {}) {
  const date = `${now.getMonth() + 1}月${now.getDate()}日 周${WEEKDAY[now.getDay()]}`;
  const parts = [date];
  if (week) parts.push(`第 ${week} 周`);
  const courses = new Set(agenda.map(a => a.slot.course.id)).size;
  const upcoming = agenda.find(a => a.state === 'now' || a.state === 'next');
  const whenNext = next ? (next.inDays === 1 ? `明天 ${next.slot.start}` : `${dayLabel(next.key)} ${next.slot.start}`) : '';
  if (!agenda.length) parts.push(whenNext ? `今天没课 · 下一节 ${whenNext}` : '今天没课');
  else if (upcoming?.state === 'now') parts.push(`${courses} 门课 · 正在上 ${upcoming.slot.course.title}`);
  else if (upcoming) parts.push(`${courses} 门课，下一节 ${upcoming.slot.start}`);
  else parts.push(`今天的课上完了${whenNext ? ` · 下一节 ${whenNext}` : ''}`);
  return parts.join(' · ');
}

/** 「练过 12/57 · 错题 3」：和练习页、课程主页同一种写法（practice-model.progressText 的短版）。 */
function practiceText(pr) {
  if (!pr) return '';
  return [`练过 ${pr.attempted}/${pr.total}`, pr.wrong ? `错题 ${pr.wrong}` : ''].filter(Boolean).join(' · ');
}

/** 「今天」那一行：专注 N 分 · 答题 N · PDF N 页。 */
function todayLine({focusMinutes = 0, answered = 0, pdfPages = 0} = {}) {
  return [['专注', focusMinutes, '分'], ['答题', answered, ''], ['PDF', pdfPages, '页']];
}

module.exports = {SOON_MINUTES, EXAM_NOW_DAYS, EXAM_DEBT_DAYS, TASK_DAYS, daysBetween, dayLabel, md, dueDays, dueLabel,
  urgentTasks, quizDebt, practiceText, answeredOn, unfinishedNotes, nowCard, debts, agentLine, statusLine, todayLine};
