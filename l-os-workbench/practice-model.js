"use strict";
/*
 * 练习（7.8.0）：互动 HTML 练习页，接过周五自测的位置。
 *
 * 练习页是单文件 HTML。互动题组与其他练习的定稿分别放在互动题组、项目下各自的成品目录。
 * 工作台把这些页面装进受限的 iframe 里运行。
 * 页面原来的 localStorage 由桥接脚本（practice-bridge.js）接管，存进库里 03 知识库/练习/<key>.json；
 * 页面按协议（docs/互动练习协议.md）调用 LOS.report(summary) 的话，进度一并写进这个文件，
 * 今日页、课程主页、学习进展都从这里读。页面不接协议也能看、能存，只是别处读不到进度。
 *
 * 这里是纯函数：认文件、记录文件的格式、校验页面报上来的进度、算「还欠什么」和掌握度。不碰 DOM 和磁盘。
 */
const DIR = '03 知识库/练习';
const EXPORT_DIR = `${DIR}/导出`;
// 页面自评的三档对到掌握度的三档。没自评（null）不写掌握度。
const LEVEL_TO_MASTERY = {learn: 'review', ok: 'understood', solid: 'applied'};
const LEVEL_LABEL = {learn: '待练', ok: '会了', solid: '熟练'};
// 考试前多少天起，没练完的题型也算欠（和今日页「考试」那一行同一个窗口）。
const EXAM_DAYS = 14;
// 练习页固定保留这些课程入口；尚未发布成品时也显示占位。
const PRACTICE_COURSES = [
  {id: '082919', title: '数学分析 I 与几何'},
  {id: '052475', title: '数学分析 II'},
  {id: '097536', title: '化工工程热物理基础'},
  {id: '057274', title: '静力学与结构力学'},
  {id: '086552', title: '电工学'},
  {id: '089257', title: '流体力学与化工基础'},
  {id: '060110', title: '工业实验'},
  {id: '060112', title: '化工过程计算'},
];

/** 固定课程在前，其他课程仍保留；占位只在导航层，不造练习或进度。 */
function practiceGroups(pages = [], catalog = []) {
  const names = new Map(catalog.map(c => [c.id, c.title]));
  const groups = new Map(PRACTICE_COURSES.map(c => [c.id, {...c, title: names.get(c.id) || c.title, pages: []}]));
  for (const page of pages) {
    const fallback = page.project.replace(/^\d{6}\s*/, '') || '未归课';
    const id = page.course || fallback;
    if (!groups.has(id)) groups.set(id, {id, title: names.get(id) || fallback, pages: []});
    groups.get(id).pages.push(page);
  }
  return [...groups.values()];
}

const str = (v, max) => typeof v === 'string' ? v.trim().slice(0, max) : '';
const int = v => Number.isFinite(Number(v)) ? Math.max(0, Math.floor(Number(v))) : 0;
const isDay = d => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ''));

/**
 * 文件名 → key。去掉版本、日期、样稿这些尾巴：成品换了版本，记录照旧接得上。
 * 「数学分析II应试模板-v1.1-2026-10-11.html」→「数学分析II应试模板」。
 */
function pageKey(name) {
  const stem = String(name || '').replace(/\.html?$/i, '');
  const bare = stem.replace(/[-_ ](v\d[\w.]*|样[稿张]\S*|\d{4}[-.]\d{1,2}(?:[-.]\d{1,2})?)(?:[-_ ].*)?$/i, '').trim() || stem;
  return bare.replace(/[\\/:*?"<>|#^[\]]/g, '_');
}
/** 「数学分析II应试模板-v1.1-2026-10-11.html」→「v1.1 · 2026-10-11」：页头那行小字。 */
function versionLabel(name) {
  const stem = String(name || '').replace(/\.html?$/i, '');
  const v = stem.match(/[-_ ](v\d[\w.]*)/i)?.[1] || '', d = stem.match(/(\d{4}-\d{2}-\d{2})/)?.[1] || '';
  return [v, d].filter(Boolean).join(' · ');
}
/** 项目文件夹名开头的六位课程代码。 */
const courseOf = project => String(project || '').match(/^(\d{6})(?=\s|$)/)?.[1] || '';
const recordPath = key => `${DIR}/${key}.json`;

/**
 * 扫到的 HTML → 练习页。entries：[{project, name, abs, mtime, size}]。
 * 同一个项目里同一个 key 只留最新的一份（成品里偶尔新旧版并排）。
 * 不同项目撞了 key，撞的几个都加上项目名——不能按谁新谁旧决定，不然哪天一更新，两份记录就对调了。
 */
function pickPages(entries = []) {
  const newest = new Map();
  for (const e of [...entries].sort((a, b) => (b.mtime || 0) - (a.mtime || 0))) {
    const id = `${e.project}\u0000${pageKey(e.name)}`;
    if (!newest.has(id)) newest.set(id, e);
  }
  const owners = new Map();
  for (const e of newest.values()) { const k = pageKey(e.name); owners.set(k, (owners.get(k) || 0) + 1); }
  const pages = [...newest.values()].map(e => {
    const bare = pageKey(e.name), key = owners.get(bare) > 1 ? pageKey(`${e.project} ${bare}`) : bare;
    return {key, project: e.project, name: e.name, abs: e.abs, mtime: e.mtime || 0, size: e.size || 0,
      course: courseOf(e.project), title: bare, version: versionLabel(e.name)};
  });
  return pages.sort((a, b) => (a.course || '999999').localeCompare(b.course || '999999') || a.title.localeCompare(b.title, 'zh'));
}

// ---------------------------------------------------------------- 记录文件

const emptyRecord = key => ({version: 1, key, title: '', course: '', source: '', updated: '', report: null, store: {}});
/** 文件不存在或是空的算新记录；内容坏了就报错，绝不拿空记录去覆盖它。 */
function parseRecord(text, key) {
  if (text == null || !String(text).trim()) return emptyRecord(key);
  const doc = JSON.parse(text);
  if (!doc || typeof doc !== 'object' || (doc.store != null && typeof doc.store !== 'object')) throw Error('练习记录格式不对：store 不是对象');
  return {...emptyRecord(key), ...doc, store: cleanStore(doc.store || {})};
}
// 一个字段一行：进度那一段常改、git diff 按行看；页面原样的存档压成最后一行。
function serializeRecord(doc) {
  const head = ['version', 'key', 'title', 'course', 'source', 'updated'].map(k => `"${k}":${JSON.stringify(doc[k] ?? '')}`);
  // code 是写码题的草稿（工作台写，不进 store：store 会原样注入页面，页面能改的东西不能当代码的来源）。
  const code = doc.code && Object.keys(doc.code).length ? [`"code":${JSON.stringify(doc.code)}`] : [];
  return `{\n${[...head, `"report":${JSON.stringify(doc.report ?? null)}`, ...code, `"store":${JSON.stringify(doc.store || {})}`].join(',\n')}\n}\n`;
}
/** 页面存档只收字符串值（localStorage 本来就只有字符串）。 */
function cleanStore(store) {
  const out = {};
  for (const [k, v] of Object.entries(store || {})) if (typeof k === 'string' && k.length <= 200 && typeof v === 'string') out[k] = v;
  return out;
}

/**
 * 页面报上来的进度。页面是不可信输入：字段逐个取、数字夹住、多余的丢掉。没有一个题型就当没报。
 * summary：{title?, course?, units:[{id, title, total, attempted, correct, wrong, level, last, concepts}], days:{YYYY-MM-DD: 题数}}。
 */
function cleanReport(raw, at = new Date().toISOString()) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.units)) return null;
  const seen = new Set(), units = [];
  for (const u of raw.units.slice(0, 300)) {
    const id = str(u?.id, 60);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const total = int(u.total), attempted = Math.min(int(u.attempted), total || Infinity);
    const correct = Math.min(int(u.correct), attempted), wrong = Math.min(int(u.wrong), attempted - correct);
    const last = Number(u.last) > 0 && Number.isFinite(Number(u.last)) ? Math.floor(Number(u.last)) : null;
    const concepts = Array.isArray(u.concepts) ? [...new Set(u.concepts.filter(c => /^c-[\w-]{1,80}$/.test(c)))].slice(0, 20) : [];
    units.push({id, title: str(u.title, 80) || id, total, attempted, correct, wrong,
      level: Object.hasOwn(LEVEL_LABEL, u.level) ? u.level : null, last, ...(concepts.length ? {concepts} : {})});
  }
  if (!units.length) return null;
  const days = {};
  for (const [d, n] of Object.entries(raw.days && typeof raw.days === 'object' ? raw.days : {}).slice(-800)) if (isDay(d) && int(n)) days[d] = int(n);
  const course = /^\d{6}$/.test(String(raw.course || '')) ? String(raw.course) : '';
  return {at, ...(str(raw.title, 80) ? {title: str(raw.title, 80)} : {}), ...(course ? {course} : {}), units, days};
}

// ---------------------------------------------------------------- 进度

/**
 * 一个练习页的进度。没报过进度返回 null。
 * todo：还没练熟的题型（待练或没自评）；next：下一步练哪个（先有错题的，再待练的，再没碰过的）。
 */
function pageProgress(report) {
  if (!report?.units?.length) return null;
  const sum = k => report.units.reduce((n, u) => n + (u[k] || 0), 0);
  const levels = {learn: 0, ok: 0, solid: 0, none: 0};
  for (const u of report.units) levels[u.level || 'none']++;
  const todo = report.units.filter(u => !u.level || u.level === 'learn');
  const last = report.units.reduce((m, u) => Math.max(m, u.last || 0), 0) || null;
  const next = report.units.filter(u => u.wrong).sort((a, b) => b.wrong - a.wrong)[0]
    || report.units.find(u => u.level === 'learn')
    || report.units.find(u => !u.level && u.attempted < u.total) || null;
  return {total: sum('total'), attempted: sum('attempted'), correct: sum('correct'), wrong: sum('wrong'),
    units: report.units.length, levels, todo: todo.length, last, next};
}

/** 几个练习页的每日题数加在一起。 */
function mergeDays(reports = []) {
  const out = {};
  for (const r of reports) for (const [d, n] of Object.entries(r?.days || {})) out[d] = (out[d] || 0) + n;
  return out;
}
const daysBetween = (days, from, to) => Object.entries(days || {}).reduce((n, [d, k]) => n + (d >= from && d <= to ? k : 0), 0);

/**
 * 今日页「还欠什么」里的练习行。pages：[{key, title, course, progress}]；examDays：课程 id → 离考试几天（没考试不给）。
 * 欠 = 有做错的题，或还有题型待练 / 没自评。快考试的在前，其余错题多的在前。
 * urgent：值得占「此刻」那张卡的——有错题，或两周内要考、还有题型没练熟。
 */
function practiceDebts(pages = [], examDays = {}) {
  const rows = [];
  for (const page of pages) {
    const pr = page.progress;
    if (!pr || (!pr.wrong && !pr.todo)) continue;
    const exam = Number.isFinite(examDays[page.course]) && examDays[page.course] >= 0 ? examDays[page.course] : null;
    rows.push({page, wrong: pr.wrong, todo: pr.todo, exam, urgent: pr.wrong > 0 || (exam != null && exam <= EXAM_DAYS)});
  }
  return rows.sort((a, b) => (a.exam ?? 9999) - (b.exam ?? 9999) || b.wrong - a.wrong || b.todo - a.todo || a.page.title.localeCompare(b.page.title, 'zh'));
}

/** 「练过 12/57 · 错题 3」。 */
function progressText(pr, {short = false} = {}) {
  if (!pr) return '';
  const parts = [`练过 ${pr.attempted}/${pr.total}`];
  if (pr.wrong) parts.push(`错题 ${pr.wrong}`);
  if (!short && pr.todo) parts.push(`待练 ${pr.todo} 个题型`);
  return parts.join(' · ');
}

/**
 * 自评变了的题型，写进掌握度。只写页面标了概念、而且概念在这门课图谱里的；自评没变不重复写。
 * known：这门课图谱里的概念 id 集合。返回掌握度记录的字段（mastery.masteryRecord 再校验一遍）。
 */
function masteryChanges(prev, next, {key, course, known = new Set(), at = new Date().toISOString()} = {}) {
  if (!next?.units || !course) return [];
  const before = new Map((prev?.units || []).map(u => [u.id, u]));
  const out = [];
  for (const u of next.units) {
    const level = LEVEL_TO_MASTERY[u.level];
    if (!level || !u.concepts?.length) continue;
    const old = before.get(u.id);
    if (old && old.level === u.level && String(old.concepts) === String(u.concepts)) continue;
    for (const concept of u.concepts) if (known.has(concept))
      out.push({concept, course, level, source: 'practice', at, basis: {page: key, unit: u.id, title: u.title, attempted: u.attempted, correct: u.correct}});
  }
  return out;
}

module.exports = {DIR, EXPORT_DIR, LEVEL_TO_MASTERY, LEVEL_LABEL, EXAM_DAYS, PRACTICE_COURSES, practiceGroups, pageKey, versionLabel, courseOf, recordPath, pickPages,
  emptyRecord, parseRecord, serializeRecord, cleanStore, cleanReport, pageProgress, mergeDays, daysBetween, practiceDebts, progressText, masteryChanges};
