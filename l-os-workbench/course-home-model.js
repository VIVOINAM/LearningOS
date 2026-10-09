"use strict";
/**
 * 学习页（学习页重构方案）：总览、课程主页、书架要的数。纯函数，不碰 Obsidian，读盘在 course-home-view.js。
 *
 * 口径：
 * - 「教材」只算在课程设置里单独关联的 PDF。课程文件夹里的 PDF（课件、习题课、真题、往年）是「资料」，
 *   按文件夹下第一层子文件夹分组。原来课程卡上的「N 份教材」把整个文件夹都算进去（静力学 69 份），
 *   「打开教材」打开的是按文件名排第一的那份。
 * - 本学期：课表上有的课，或目录里学期对得上的；其余归「下学期」，折成一行。
 * - 这里不算「本周 N 分钟」：它只统计 PDF 阅读，读课堂笔记不计时，读数基本是 0。
 */
const Q = require('./quiz-model');

const byName = (a, b) => String(a).localeCompare(String(b), 'zh-CN', {numeric: true});
const baseName = path => String(path || '').split('/').pop().replace(/\.(md|pdf)$/i, '');
// 插图、附件目录里的 PDF 不是拿来读的（04 创作/matlab手册/figs 里有四十来张）。只在搜索时出现。
const ASSET_DIR = /^(figs?|figures?|_assets|attachments?|images?)$/i;
const isAsset = path => String(path).split('/').slice(0, -1).some(part => ASSET_DIR.test(part));

/** 本学期 / 下学期。timetableIds：课表上有时间的课。 */
function splitSemester(catalog = [], {semester = 1, timetableIds = new Set()} = {}) {
  const now = [], later = [];
  for (const c of catalog) (timetableIds.has(c.id) || Number(c.semester) === Number(semester) ? now : later).push(c);
  return {now, later};
}

/** 这门课的课堂笔记（isSummaryNote 已筛过的文件），新的在前。课程文件夹名以六位代码开头。 */
function courseNotes(files = [], code) {
  return files.filter(f => (String(f.path).split('/')[4] || '').startsWith(`${code} `))
    .map(f => ({file: f, path: f.path, date: (/^(\d{4}-\d{2}-\d{2})/.exec(f.basename || baseName(f.path)) || [])[1] || ''}))
    .sort((a, b) => b.date.localeCompare(a.date) || byName(b.path, a.path));
}

/** 一本 PDF 读到哪：study 记录里的 position.page、totalPages、pagesSeen。没读过返回 null。 */
function bookProgress(record) {
  if (!record) return null;
  const page = Number(record.position?.page) || 0, total = Number(record.totalPages) || 0;
  const seen = Array.isArray(record.pagesSeen) ? record.pagesSeen.length : Number(record.pagesSeen) || 0;
  if (!page && !seen) return null;
  return {page, total, seen, updatedAt: Number(record.updatedAt) || 0};
}
function progressLabel(progress) {
  if (!progress?.page) return '';
  return progress.total ? `读到 p.${progress.page} / ${progress.total}` : `读到 p.${progress.page}`;
}

/**
 * 课程文件夹里的 PDF 按第一层子文件夹分组：[{key, folder, name, paths, exam}]。
 * 直接放在课程文件夹里的归「未分组」。exam：文件夹名像真题，课程主页上点它进真题索引。
 */
function materialGroups(paths = [], folders = []) {
  const groups = new Map();
  const roots = folders.map(f => String(f).replace(/\/$/, '')).filter(Boolean);
  for (const path of paths) {
    const folder = roots.filter(r => path.startsWith(r + '/')).sort((a, b) => b.length - a.length)[0];
    if (!folder) continue;
    const rest = path.slice(folder.length + 1).split('/');
    const name = rest.length > 1 ? rest[0] : '未分组';
    const key = `${folder}/${rest.length > 1 ? rest[0] : ''}`;
    if (!groups.has(key)) groups.set(key, {key, folder, name, paths: [], exam: /真题|esam|exam|appelli/i.test(name)});
    groups.get(key).paths.push(path);
  }
  for (const g of groups.values()) g.paths.sort(byName);
  return [...groups.values()].sort((a, b) => (a.name === '未分组') - (b.name === '未分组') || byName(a.name, b.name));
}

/** 批注里还没解决的疑问：[{path, page, text, index}]，按书、页排。paths 为空数组时不限书。 */
function openQuestions(records = {}, paths = null) {
  const only = paths ? new Set(paths) : null, out = [];
  for (const [path, r] of Object.entries(records || {})) {
    if (only && !only.has(path)) continue;
    (r?.annotations || []).forEach((a, index) => {
      if (a?.kind === 'question' && !a.resolved) out.push({path, page: Number(a.page) || 1, text: String(a.note || a.text || '未命名疑问'), index});
    });
  }
  return out.sort((a, b) => byName(a.path, b.path) || a.page - b.page);
}

/** 一门课在某周题库里的作答：首次作答了几题、对几题。block 是题库里这门课那一段。 */
function quizProgress(block, doc) {
  if (!block) return null;
  const first = Q.firstAttempts(doc || {attempts: []}, block.course);
  const answered = block.questions.filter(q => first[q.id]);
  const scored = answered.filter(q => !first[q.id].flagged);
  return {total: block.questions.length, answered: answered.length, done: answered.length === block.questions.length,
    correct: scored.filter(q => Q.isCorrect(q, first[q.id])).length, scored: scored.length};
}

/** 掌握度：四档的个数，和需巩固的概念（按图谱顺序）。latest：概念 id → 最新记录。 */
function masterySummary(graph, latest = new Map()) {
  const counts = {applied: 0, understood: 0, review: 0, unknown: 0}, weak = [];
  for (const c of graph?.concepts || []) {
    if (c.retired) continue;
    const level = latest.get(c.id)?.level;
    const key = level in counts ? level : 'unknown';
    counts[key]++;
    if (key === 'review') weak.push({id: c.id, title: c.title});
  }
  return {counts, weak, total: Object.values(counts).reduce((n, v) => n + v, 0)};
}

/** 这门课没完成的任务：有截止的按截止排在前，其余按优先级。 */
function courseTasks(tasks = [], id, courseOf) {
  return tasks.filter(t => !t.done && !t.deleted && courseOf(t) === id)
    .sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999') || (Number(b.priority) || 0) - (Number(a.priority) || 0) || byName(a.text, b.text));
}

/**
 * 书架：
 * - recent：最近读过的几本（study 记录按 updatedAt），库里已经没有的不列。
 * - courses：每门课的教材（单独关联的）和资料分组（关联文件夹）。
 * - others：不属于任何一门课的 PDF，`课程文件/<往年的课>` 各成一组，其余按顶层文件夹分；插图目录不列。
 * paths：库里全部 PDF 路径。states：课程代码 → {books, folders}。
 */
function shelf({paths = [], catalog = [], states = {}, records = {}, recent = 5} = {}) {
  const live = new Set(paths), claimed = new Set();
  const courses = catalog.map(course => {
    const state = states[course.id] || {};
    const books = (state.books || []).filter(p => live.has(p));
    const folders = (state.folders || []).map(f => String(f).replace(/\/$/, ''));
    const inFolders = paths.filter(p => folders.some(f => p.startsWith(f + '/')) && !books.includes(p) && !isAsset(p));
    for (const p of [...books, ...inFolders]) claimed.add(p);
    return {course, books, groups: materialGroups(inFolders, folders)};
  });
  const rest = new Map();
  for (const path of paths) {
    if (claimed.has(path) || isAsset(path)) continue;
    const parts = path.split('/');
    const key = parts.length < 2 ? '' : parts[0] === '课程文件' && parts.length > 2 ? `${parts[0]}/${parts[1]}` : parts[0];
    if (!rest.has(key)) rest.set(key, {key, name: key ? key.split('/').pop() : '库根目录', paths: []});
    rest.get(key).paths.push(path);
  }
  const others = [...rest.values()].map(g => ({...g, paths: g.paths.sort(byName)})).sort((a, b) => (a.key === '') - (b.key === '') || byName(a.key, b.key));
  const read = Object.entries(records || {}).filter(([p]) => live.has(p))
    .map(([path, r]) => ({path, progress: bookProgress(r)})).filter(x => x.progress?.updatedAt)
    .sort((a, b) => b.progress.updatedAt - a.progress.updatedAt).slice(0, recent);
  return {recent: read, courses, others};
}

/**
 * 这门课的资料索引：`课程文件/<代码 课名>/<代码> 资料索引.md`，WeBeep 同步时写好的，按课件、习题课、真题分节，
 * PDF、.m、docx、录播链接都在里面。书架直接显示它——原来书架只扫 PDF、按文件夹自己拼分组，脚本和链接都丢了。
 * 优先关联文件夹里的那份，其次 `课程文件/` 下的。
 */
function materialIndex(files = [], course, folders = []) {
  const name = `${course?.id} 资料索引.md`;
  const hits = files.filter(f => String(f.path).split('/').pop() === name);
  const roots = folders.map(f => String(f).replace(/\/$/, '')).filter(Boolean);
  return hits.find(f => roots.some(r => f.path.startsWith(r + '/'))) || hits.find(f => f.path.startsWith('课程文件/')) || hits[0] || null;
}

/** 索引正文去掉属性区和开头的一级标题（「060112 化工过程计算 · 课程资料」）：书架页头已经写着课名。 */
function indexBody(text) {
  return String(text || '').replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/, '').replace(/^\s*# [^\n]*\n/, '').replace(/^\s+/, '');
}

/**
 * 书架只显示最新学年。资料索引按二级标题分学年（「本学年 2026-27（45 个文件）」「往年 2025-26」「2025-26」），
 * 每年的课件差不多又列一遍；「我的整理」这类不带学年的节是历年通用，照常显示一次。
 * 最新学年还没有文件（课没开始，只有一行「暂时还没有资料」和录播链接）时，连带显示有文件的最近一年。
 * 返回 {text, hidden}：hidden 是没显示的学年标题（「往年 2025-26（29 个文件）」），书架底下提一句。
 */
function latestYear(markdown) {
  const text = String(markdown || '');
  const parts = text.split(/^(?=## )/m);
  const preamble = parts[0].startsWith('## ') ? '' : parts.shift();
  const sections = parts.map(body => {
    const title = body.slice(3, body.indexOf('\n') < 0 ? undefined : body.indexOf('\n')).trim();
    const year = /(\d{4})\s*[-–]\s*\d{2,4}/.exec(title);
    const count = /（\s*(\d+)\s*个文件/.exec(title);
    const files = count ? Number(count[1]) : (body.match(/^\s*- .*\[\[/gm) || []).length;
    return {body, title, year: year ? Number(year[1]) : null, files};
  });
  const years = sections.filter(x => x.year != null).sort((a, b) => b.year - a.year);
  if (years.length < 2) return {text, hidden: []};
  const keep = new Set([years[0], years.find(x => x.files > 0) || years[0]]);
  return {
    text: preamble + sections.filter(x => x.year == null || keep.has(x)).map(x => x.body).join(''),
    hidden: years.filter(x => !keep.has(x)).map(x => x.title),
  };
}

module.exports = {splitSemester, courseNotes, bookProgress, progressLabel, materialGroups, openQuestions, quizProgress, masterySummary, courseTasks, shelf, materialIndex, indexBody, latestYear, isAsset, baseName};
