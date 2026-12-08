"use strict";
/**
 * 学习进展（学习进展重构方案 · 7.5.6）要的数。纯函数，不碰 Obsidian；读盘在 progress-view.js。
 *
 * 这一页回答三件事：学到哪了（大纲、章节时间线）、记住了什么（精简笔记）、稳不稳（掌握度）。
 * 不另存任何东西，全部从已有数据现算：
 * - 章节、概念、首次讲授日：概念图谱（agent 写）。
 * - 掌握度：掌握度.json，只追加，每条带 at，所以任何一周都倒推得出来。
 * - 课堂笔记的日期：文件名开头的 YYYY-MM-DD。
 * - 答题：各周作答文件里的首次作答。
 * - 精简笔记截至哪天：frontmatter 的 asof（agent 写）；旧文件从标题、修改时间推。
 *
 * 日期一律是本地的 YYYY-MM-DD 字符串，按 UTC 做加减，免得夏令时切换那天差一天。
 */

const LEVELS = ['applied', 'understood', 'review', 'unknown'];
const LEVEL_LABEL = {applied: '能应用', understood: '已理解', review: '需巩固', unknown: '待自评'};
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const WEEK_MS = 7 * 86400000;
const pad = n => String(n).padStart(2, '0');
const toUTC = key => Date.UTC(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1, Number(key.slice(8, 10)));
const fromUTC = ms => new Date(ms).toISOString().slice(0, 10);
const isDay = key => DAY.test(String(key || ''));

/** 那一周的周一。 */
function monday(key) {
  const t = toUTC(key);
  return fromUTC(t - ((new Date(t).getUTCDay() + 6) % 7) * 86400000);
}
function addDays(key, n) { return fromUTC(toUTC(key) + n * 86400000); }

/** 时刻（ISO 串或毫秒）→ 本地日期键。作答和掌握记录的 at 是 UTC 的 ISO 串，按本地日算周。 */
function localDay(time) {
  const d = new Date(time);
  if (time === '' || time == null || Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** 5/9 这种短写法。 */
const short = key => isDay(key) ? `${Number(key.slice(5, 7))}/${Number(key.slice(8, 10))}` : '';

/**
 * 学期：第一节课那周的周一算第 1 周，最后一节课那周是最后一周。slots：课表时段（from / to 是起止日期）。
 * week：today 是第几周；学期没开始是 0，结束了比 total 大。没有课表返回 null。
 */
function term(slots = [], today) {
  const starts = slots.map(s => s.from).filter(isDay).sort(), ends = slots.map(s => s.to).filter(isDay).sort();
  if (!starts.length) return null;
  const start = monday(starts[0]);
  const weekOf = key => isDay(key) ? Math.floor((toUTC(monday(key)) - toUTC(start)) / WEEK_MS) + 1 : 0;
  return {start, end: ends.at(-1) || '', total: ends.length ? weekOf(ends.at(-1)) : 0, week: Math.max(0, weekOf(today)), weekOf};
}

/** 本周：周一到周日。 */
function weekRange(today) { const start = monday(today); return {start, end: addDays(start, 6)}; }

/** 每个概念在这门课里最新的一条掌握记录。别的课的同名概念 ID 不串过来。 */
function latestFor(records = [], course) {
  const out = new Map();
  for (const r of records || []) {
    if (String(r?.course) !== String(course)) continue;
    const prev = out.get(r.concept);
    if (!prev || String(r.at) >= String(prev.at)) out.set(r.concept, r);
  }
  return out;
}

/**
 * 一个概念现在在哪一档，证据是自测还是自评。
 * tested：最新一条是自测判出来的（带题号）。手动改的、迁移来的、撤销计分的都不算自测证据——
 * 「已理解」可以是自评，但自评不冒充自测验证。需巩固不管从哪来都是需巩固。
 */
function conceptLevel(record) {
  const level = LEVELS.includes(record?.level) ? record.level : 'unknown';
  // 测过：自测答过题，或练习页里练过题再自评（7.8.0）。手动标的不算。
  const tested = level !== 'unknown' && (record?.source === 'quiz' ? (record.basis?.questions || []).length > 0 : record?.source === 'practice' && (record.basis?.attempted || 0) > 0);
  return {level, tested};
}

function counts(concepts) {
  const out = {applied: 0, understood: 0, review: 0, unknown: 0};
  for (const c of concepts) out[c.level]++;
  return out;
}

/**
 * 章节时间线：按图谱的章序。每章带它的概念（按首次讲授日排）、起止日期、四档个数。
 * 没讲到、也还没有概念的章归 planned。图谱里指向不存在的章的概念，收进最后一组「其他」。
 */
function timeline(graph, latest = new Map()) {
  const concepts = (graph?.concepts || []).filter(c => !c.retired).map(c => ({
    id: c.id, title: c.title, chapter: c.chapter, taught: isDay(c.firstTaught) ? c.firstTaught : '',
    record: latest.get(c.id) || null, ...conceptLevel(latest.get(c.id)),
  }));
  const byDate = (a, b) => (a.taught || '9').localeCompare(b.taught || '9');
  const chapters = [...(graph?.chapters || [])].sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0));
  const known = new Set(chapters.map(ch => ch.id));
  const groups = [], planned = [];
  const group = (id, title, list) => {
    const days = list.map(c => c.taught).filter(Boolean).sort();
    groups.push({id, title, from: days[0] || '', to: days.at(-1) || '', concepts: list.sort(byDate), counts: counts(list)});
  };
  for (const ch of chapters) {
    const list = concepts.filter(c => c.chapter === ch.id);
    if (ch.status !== 'learned' && !list.length) planned.push({id: ch.id, title: ch.title});
    else group(ch.id, ch.title, list);
  }
  const loose = concepts.filter(c => !known.has(c.chapter));
  if (loose.length) group('', '其他', loose);
  return {chapters: groups, planned, concepts};
}

/**
 * 精简笔记截至哪天。agent 写 asof；旧文件没有，依次从标题里的「截至 09-26」「截至 9 月 26 日」、修改时间推。
 * 标题只写月日：年份取修改时间那年，推出来比修改日还晚就是去年写的。
 */
function outcomeDate({asof = '', title = '', basename = '', mtime = 0} = {}) {
  if (isDay(asof)) return {date: asof, from: 'asof'};
  const saved = mtime ? localDay(mtime) : '';
  const m = /截至\s*(\d{1,2})\s*(?:[-./]|月)\s*(\d{1,2})/.exec(`${title} ${basename}`);
  if (m) {
    const year = saved ? Number(saved.slice(0, 4)) : new Date().getFullYear();
    let date = `${year}-${pad(m[1])}-${pad(m[2])}`;
    if (saved && date > saved) date = `${year - 1}-${pad(m[1])}-${pad(m[2])}`;
    return {date, from: 'title'};
  }
  return {date: saved, from: saved ? 'mtime' : ''};
}

/** 截至那天之后又上了哪几次课：精简笔记还没收进去的。noteDates：这门课课堂笔记的日期。 */
function uncovered(date, noteDates = []) {
  return date ? [...new Set(noteDates.filter(d => isDay(d) && d > date))].sort() : [];
}

/**
 * 正文按 ## / ### 小节切开：卡片里一节一节展开，长推导不一次铺满。
 * 返回 {lead, sections:[{heading, text}]}；lead 是第一个小节之前的那段。代码块、公式块里的 # 不算标题。
 */
function splitSections(markdown = '') {
  const body = String(markdown).replace(/^﻿?---\r?\n[\s\S]*?\r?\n---\r?\n?/, '').replace(/^\s*# [^\n]*\n/, '');
  const lead = [], sections = [];
  let fence = '', math = false;
  for (const line of body.split(/\r?\n/)) {
    const t = line.trim(), code = /^(```|~~~)/.exec(t);
    const inside = fence || math;
    if (code && !math) fence = fence ? (t.startsWith(fence) ? '' : fence) : code[1];
    else if (!fence && math) { if (t.endsWith('$$')) math = false; }
    // 「$$」单独一行、或「$$ 开头没收尾」开一个公式块；「$$…$$」写在一行里的不算。
    else if (!fence && t.startsWith('$$') && !(t.length > 4 && t.endsWith('$$'))) math = true;
    const heading = !inside && !code && /^#{2,3}\s+(.+?)\s*#*\s*$/.exec(line);
    if (heading) { sections.push({heading: heading[1].replace(/\*\*|__|`/g, ''), lines: []}); continue; }
    (sections.length ? sections.at(-1).lines : lead).push(line);
  }
  const text = lines => lines.join('\n').trim();
  return {lead: text(lead), sections: sections.map(s => ({heading: s.heading, text: text(s.lines)}))};
}

/**
 * 一段时间里做了什么：新学几个概念、几篇课堂笔记、首次作答几题。from / to 含两端。
 * attempts：[{at, first}]，只数首次作答。
 */
function activity({conceptDates = [], noteDates = [], attempts = [], practiceDays = {}}, from, to) {
  const inside = d => isDay(d) && d >= from && d <= to;
  // 答题：自测的首次作答，加上练习页报的每日题数（7.8.0）。
  const practiced = Object.entries(practiceDays || {}).reduce((n, [d, k]) => n + (inside(d) ? Number(k) || 0 : 0), 0);
  return {
    concepts: conceptDates.filter(inside).length,
    notes: noteDates.filter(inside).length,
    answered: attempts.filter(a => a.first && inside(localDay(a.at))).length + practiced,
  };
}

/** 每周一格，从第 1 周到学期最后一周；还没到的周 future。 */
function weekTrend(src, t) {
  if (!t?.total) return [];
  const out = [];
  for (let n = 1; n <= t.total; n++) {
    const from = addDays(t.start, (n - 1) * 7), to = addDays(from, 6);
    out.push({week: n, from, to, future: n > t.week, current: n === t.week, ...(n > t.week ? {concepts: 0, notes: 0, answered: 0} : activity(src, from, to))});
  }
  return out;
}

/**
 * 下一步：按顺序挑第一件成立的。
 * 1. 有需巩固的概念 → 补最早讲的那个（地基先补）。
 * 2. 最近一期自测这门课没做完 → 做 / 继续。
 * 2′ 练习页有错题 → 重做；有题型自评成「待练」→ 练它（只是没自评的不催）。
 * 3. 有到期复习 → 复习。
 * 4. 精简笔记之后又上了课 → 等 agent（不是按钮，自己做不了）。
 * 都不成立返回 null：没有就不硬造一个。
 */
function nextStep({weak = [], quiz = null, practice = null, due = 0, stale = 0} = {}) {
  if (weak.length) return {kind: 'review', label: `补强：${weak[0].title}`, concept: weak[0].id};
  if (quiz && !quiz.done) return {kind: 'quiz', label: quiz.answered ? `继续自测 ${quiz.answered}/${quiz.total}` : `做自测 · ${quiz.total} 题`};
  if (practice?.wrong) return {kind: 'practice', label: `重做错题 ${practice.wrong}`, key: practice.wrongKey};
  if (practice?.learn) return {kind: 'practice', label: `练：${practice.learn.title}`, key: practice.learn.key};
  if (due) return {kind: 'recall', label: `复习 ${due} 项`};
  if (stale) return {kind: 'stale', label: `${stale} 次课待收`};
  return null;
}

/**
 * 一门课的进展。
 * graph：概念图谱或 null；records：全部掌握记录；notes：[{path, date}]；outcomes：这门课的精简笔记（带 date）；
 * attempts：这门课的首次作答；quiz：最近一期自测这门课的进度（course-home-model.quizProgress）；
 * practice：这门课的练习页（practice-store.loadPractice 的 pages，带 progress）；practiceDays：这些页报的每日题数；
 * due：到期复习几项；staleGraph：还没整理进图谱的课堂笔记日期。
 */
function courseProgress({graph = null, records = [], notes = [], outcomes = [], attempts = [], quiz = null, practice = [], practiceDays = {}, due = 0, staleGraph = [], today, term: t = null, course = ''} = {}) {
  const latest = latestFor(records, course || graph?.course);
  const line = timeline(graph, latest);
  const learned = line.chapters.filter(ch => ch.id && (graph.chapters.find(c => c.id === ch.id)?.status === 'learned'));
  const noteDates = notes.map(n => n.date).filter(isDay);
  const src = {conceptDates: line.concepts.map(c => c.taught), noteDates, attempts, practiceDays};
  const drill = practiceSummary(practice);
  const week = weekRange(today);
  const sorted = [...outcomes].map(o => ({...o, uncovered: uncovered(o.date, noteDates)})).sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.updatedAt || 0) - (a.updatedAt || 0));
  const weak = line.concepts.filter(c => c.level === 'review').sort((a, b) => (a.taught || '9').localeCompare(b.taught || '9'));
  const stale = sorted[0]?.uncovered.length || 0;
  return {
    hasGraph: !!graph,
    chapters: {learned: learned.length, total: line.chapters.filter(ch => ch.id).length + line.planned.length, current: learned.at(-1)?.id || ''},
    outline: [...line.chapters.filter(ch => ch.id).map(ch => ({id: ch.id, title: ch.title, learned: learned.includes(ch)})), ...line.planned.map(ch => ({id: ch.id, title: ch.title, learned: false}))],
    timeline: line,
    counts: counts(line.concepts), total: line.concepts.length, tested: line.concepts.filter(c => c.tested).length,
    weak,
    week: activity(src, week.start, week.end),
    trend: weekTrend(src, t),
    notes: [...notes].sort((a, b) => (b.date || '').localeCompare(a.date || '')),
    outcomes: sorted,
    staleGraph: [...staleGraph].filter(isDay).sort(),
    quiz, practice: drill, due,
    next: nextStep({weak, quiz, practice: drill, due, stale}),
    active: !!graph || notes.length > 0 || outcomes.length > 0 || !!drill,
  };
}

/**
 * 一门课几个练习页加起来：练过几题、错题几道（错题最多的那页 wrongKey），第一个自评成「待练」的题型 learn。
 * 没有一页报过进度返回 null。
 */
function practiceSummary(pages = []) {
  const live = pages.filter(p => p?.progress);
  if (!live.length) return null;
  const sum = k => live.reduce((n, p) => n + (p.progress[k] || 0), 0);
  const worst = [...live].sort((a, b) => b.progress.wrong - a.progress.wrong)[0];
  let learn = null;
  for (const p of live) { const u = (p.report?.units || []).find(u => u.level === 'learn'); if (u) { learn = {key: p.key, title: u.title}; break; } }
  return {pages: live.length, attempted: sum('attempted'), total: sum('total'), wrong: sum('wrong'), wrongKey: worst.progress.wrong ? worst.key : '', learn};
}

/** 页头的学期条：几门课加总。 */
function overview(list = [], t = null, {records = 0} = {}) {
  const sum = key => list.reduce((n, c) => n + key(c), 0);
  return {
    week: t?.week || 0, total: t?.total || 0,
    chapters: {learned: sum(c => c.chapters.learned), total: sum(c => c.chapters.total)},
    concepts: {tested: sum(c => c.tested), total: sum(c => c.total)},
    weekConcepts: sum(c => c.week.concepts),
    review: sum(c => c.counts.review),
    noRecords: !records,
  };
}

module.exports = {LEVELS, LEVEL_LABEL, monday, addDays, localDay, short, term, weekRange, latestFor, conceptLevel, timeline, outcomeDate, uncovered, splitSections, activity, weekTrend, nextStep, practiceSummary, courseProgress, overview};
