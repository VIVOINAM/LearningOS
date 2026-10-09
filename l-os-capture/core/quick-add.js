"use strict";

/**
 * 快速添加：一行字直接建任务，认出三样——课程、日期、优先级（行动模块重构方案 · 二）。
 *
 *   parse("明天交静力学作业 !", {courses, today: "2026-09-29"})
 *   → {title: "交静力学作业", course: "057274", due: "2026-09-30", priority_level: "P2", parts: [...]}
 *
 * - 课程：课名、简称（课名在「与」「和」前面那一段）或六位代码。课表由调用方传进来，capture 自己不认识课程。
 *   写成六位代码或 `#课名` 的从标题里拿掉；光写课名的留在标题里——「交静力学作业」拿掉课名就读不通了。
 *   一个简称对上两门课（「数学分析」）就不认。
 * - 日期：今天、明天、后天、周一到周日、下周X、10-3、10/3、10月3日，记作截止日。
 *   跟在「题」「例」「第」「章」「节」「页」后面的 3-12 是题号，不认。
 * - 优先级：单独的 `!` 是重要（P2），`!!` 是紧急（P1）；全角感叹号也算。
 *
 * parts 是认出来的片段，界面把它画成药丸；点掉一个，把它的 kind 放进 skip 重新解析，那段字就留在标题里。
 * 纯函数，不依赖 Obsidian。
 */

const WEEK = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 日: 0, 天: 0 };
const pad = (n) => String(n).padStart(2, "0");
const key = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const at = (today) => { const [y, m, d] = today.split("-").map(Number); return new Date(y, m - 1, d, 12); };
const shift = (today, days) => { const d = at(today); d.setDate(d.getDate() + days); return key(d); };
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** 课名在「与」「和」「及」前的那一段，至少两个字；「数学分析 I 与几何」取「数学分析」。 */
function shortName(title) {
  const head = String(title).split(/[与和及·]/)[0].trim().replace(/\s+[IVX]+$/, "").trim();
  return head.length >= 2 && head !== title ? head : "";
}

function courseNames(courses) {
  const names = [];
  for (const c of courses || []) {
    if (!c?.id || !c?.title) continue;
    names.push({ id: c.id, name: c.title });
    for (const alias of [shortName(c.title), ...(c.aliases || [])]) if (alias) names.push({ id: c.id, name: alias });
  }
  // 同一个名字指向两门课的，不认。
  const owners = new Map();
  for (const n of names) owners.set(n.name, new Set([...(owners.get(n.name) || []), n.id]));
  return names.filter((n) => owners.get(n.name).size === 1).sort((a, b) => b.name.length - a.name.length);
}

function findCourse(text, courses) {
  const ids = new Set((courses || []).map((c) => c.id));
  for (const m of text.matchAll(/(?<!\d)(\d{6})(?!\d)/g)) {
    if (ids.has(m[1])) return { id: m[1], start: m.index, end: m.index + m[0].length, remove: true, label: m[1] };
  }
  for (const { id, name } of courseNames(courses)) {
    const m = new RegExp(`(#)?${escape(name)}`).exec(text);
    if (m) return { id, start: m.index, end: m.index + m[0].length, remove: !!m[1], label: name };
  }
  return null;
}

const NUMBER_GUARD = /[题例第章节页pP§.]\s*$/;
function validDay(y, m, d) { const t = new Date(y, m - 1, d, 12); return t.getMonth() === m - 1 && t.getDate() === d; }

function findDate(text, today) {
  const hits = [];
  const add = (m, due, label) => { if (m && due) hits.push({ start: m.index, end: m.index + m[0].length, due, label }); };
  for (const m of text.matchAll(/今天|明天|后天/g)) add(m, shift(today, { 今天: 0, 明天: 1, 后天: 2 }[m[0]]), m[0]);
  const weekday = at(today).getDay(), monday = (weekday + 6) % 7;
  for (const m of text.matchAll(/(下)?(?:周|星期|礼拜)([一二三四五六日天])/g)) {
    const target = WEEK[m[2]], offset = (target + 6) % 7; // 周一 = 0 … 周日 = 6
    let days = offset - monday;
    if (m[1]) days += 7;
    else if (days < 0) days += 7;
    add(m, shift(today, days), m[0]);
  }
  for (const m of text.matchAll(/(?<![\d.])(\d{1,2})\s*(?:月\s*(\d{1,2})\s*[日号]|[-/](\d{1,2}))(?![\d.])/g)) {
    if (NUMBER_GUARD.test(text.slice(0, m.index))) continue;
    const month = Number(m[1]), date = Number(m[2] || m[3]);
    let year = Number(today.slice(0, 4));
    if (!validDay(year, month, date)) continue;
    if (`${year}-${pad(month)}-${pad(date)}` < today) year += 1;
    if (!validDay(year, month, date)) continue;
    add(m, `${year}-${pad(month)}-${pad(date)}`, m[0]);
  }
  // 「下周一」同时对上「周一」和「下周一」：取最先出现、最长的那个。
  return hits.sort((a, b) => a.start - b.start || b.end - a.end)[0] || null;
}

function findPriority(text) {
  const m = /(?:^|\s)([!！]{1,2})(?=\s|$)/.exec(text);
  if (!m) return null;
  const start = m.index + m[0].length - m[1].length;
  return { start, end: start + m[1].length, level: m[1].length === 2 ? "P1" : "P2", label: m[1].length === 2 ? "紧急" : "重要" };
}

function parse(input, { courses = [], today, skip = [] } = {}) {
  const text = String(input || "").replace(/[\r\n]+/g, " ");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(today || "")) throw Error("quick-add: today 须为 YYYY-MM-DD");
  const skipped = new Set(skip), parts = [], cut = [];
  const out = { title: "", course: "", due: "", priority_level: "", parts };

  const course = skipped.has("course") ? null : findCourse(text, courses);
  if (course) {
    out.course = course.id;
    parts.push({ kind: "course", value: course.id, label: course.label, text: text.slice(course.start, course.end) });
    if (course.remove) cut.push(course);
  }
  const date = skipped.has("due") ? null : findDate(text, today);
  if (date) { out.due = date.due; parts.push({ kind: "due", value: date.due, label: date.label, text: text.slice(date.start, date.end) }); cut.push(date); }
  const priority = skipped.has("priority") ? null : findPriority(text);
  if (priority) { out.priority_level = priority.level; parts.push({ kind: "priority", value: priority.level, label: priority.label, text: text.slice(priority.start, priority.end) }); cut.push(priority); }

  // 从后往前拿掉，前面的下标不受影响；重叠的（课名里正好有「周日」这类）只拿一次。
  let title = text, last = Infinity;
  for (const c of cut.sort((a, b) => b.start - a.start)) {
    if (c.end > last) continue;
    title = title.slice(0, c.start) + " " + title.slice(c.end);
    last = c.start;
  }
  out.title = title.replace(/\s+/g, " ").replace(/^[\s,，、:：]+|[\s,，、]+$/g, "").trim();
  return out;
}

module.exports = { parse, shortName };
