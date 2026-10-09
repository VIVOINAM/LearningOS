"use strict";

/**
 * 行动页的纯函数（行动模块重构方案 · 一、四、五）：课程归属、「今天」口径、日期分组、列表筛选。
 * 从 capture 的全部任务（index.all()）算，capture 的 listTasks 过滤器不动。
 * 不依赖 Obsidian，可直接 node --test。
 */

const CN = require("./class-notes");

const pad = (n) => String(n).padStart(2, "0");
const key = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const at = (day) => { const [y, m, d] = day.split("-").map(Number); return new Date(y, m - 1, d, 12); };
const shift = (day, days) => { const d = at(day); d.setDate(d.getDate() + days); return key(d); };
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const code = (value) => { const s = String(value ?? "").trim(); return /^\d{1,6}$/.test(s) ? s.padStart(6, "0") : ""; };

/** 任务行尾 `<!-- plan:… -->` 里的 JSON：待解疑问转来的任务带课程、PDF 和页码。 */
function planInfo(task) {
  try {
    const match = String(task?.raw || "").match(/<!-- plan:([^ ]+) -->/);
    return match ? JSON.parse(decodeURIComponent(match[1])) || {} : {};
  } catch { return {}; }
}

/**
 * 任务是哪门课的：显式 `course` → `plan:` 注释 → 自动任务标签 → 课堂笔记路径 → 所属项目。
 * projectCourse(path) 由调用方给，读项目笔记 frontmatter 的 course；没有就不看项目。
 */
function courseOf(task, { projectCourse } = {}) {
  if (!task) return "";
  const project = task.project || (String(task.path || "").startsWith("02 项目/") ? task.path : "");
  return code(task.course)
    || code(planInfo(task).course)
    || CN.courseOfTask(task)
    || CN.parseNotePath(task.path)?.course.id
    || (project && projectCourse ? code(projectCourse(project)) : "")
    || "";
}

const isOpen = (task) => !!task && !task.done && !task.deleted;
const planned = (task) => (DAY.test(task?.scheduled || "") ? task.scheduled : "");

/**
 * 「今天」的口径：计划日是今天、截止日不晚于今天、计划日已过还没做完（顺延）。
 * 返回 null 表示不在今天；否则 {carried}：顺延来的写原来的计划日，照常排到今天的是 ''。
 */
function todayState(task, today) {
  if (!isOpen(task)) return null;
  const s = planned(task), due = DAY.test(task.due || "") ? task.due : "";
  if (s === today || (due && due <= today)) return { carried: "" };
  if (s && s < today) return { carried: s };
  return null;
}
const isToday = (task, today) => !!todayState(task, today);

/** 任务落在哪一天：截止日和计划日取早的；顺延的算今天。没有日期返回 ''。 */
function dateOf(task, today) {
  const due = DAY.test(task?.due || "") ? task.due : "", s = planned(task);
  const state = todayState(task, today);
  if (state?.carried && !(due && due < today)) return today;
  return [due, s].filter(Boolean).sort()[0] || "";
}

/** 本周日（周一开头的一周）。 */
function weekEnd(today) { const d = at(today); return shift(today, (7 - d.getDay()) % 7); }

const GROUPS = [
  ["overdue", "逾期"], ["today", "今天"], ["tomorrow", "明天"], ["week", "本周"], ["later", "以后"], ["none", "没有日期"],
];
function bucketOf(task, today) {
  const due = DAY.test(task.due || "") ? task.due : "";
  if (due && due < today) return "overdue";
  if (isToday(task, today)) return "today";
  const d = dateOf(task, today);
  if (!d) return "none";
  if (d === shift(today, 1)) return "tomorrow";
  if (d <= weekEnd(today)) return "week";
  return "later";
}

/** 同一组里：优先级高的在前，截止早的在前，再按来源和行号，刷新时不在手底下重排。 */
function compare(a, b) {
  return (Number(b.priority) || 0) - (Number(a.priority) || 0)
    || (a.due || "9999").localeCompare(b.due || "9999")
    || String(a.path).localeCompare(String(b.path))
    || (a.index || 0) - (b.index || 0);
}

/** 按日期分组：逾期、今天、明天、本周、以后、没有日期。空组不出。 */
function groupByDate(tasks, today) {
  const buckets = new Map(GROUPS.map(([id]) => [id, []]));
  for (const task of tasks) if (isOpen(task)) buckets.get(bucketOf(task, today)).push(task);
  return GROUPS.map(([id, label]) => ({ id, label, tasks: buckets.get(id).sort(compare) })).filter((g) => g.tasks.length);
}

const WEEKDAY = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
/** 「即将」：往后 14 天（含今天），按天分组；逾期的放在最前一组。 */
function upcoming(tasks, today, days = 14) {
  const end = shift(today, days - 1), byDay = new Map(), overdue = [];
  for (const task of tasks) {
    if (!isOpen(task)) continue;
    if (task.due && DAY.test(task.due) && task.due < today) { overdue.push(task); continue; }
    const d = dateOf(task, today);
    if (!d || d > end) continue;
    if (!byDay.has(d)) byDay.set(d, []);
    byDay.get(d).push(task);
  }
  const groups = [...byDay.keys()].sort().map((d) => ({
    id: d, day: d, label: d === today ? "今天" : d === shift(today, 1) ? "明天" : `${Number(d.slice(5, 7))}/${Number(d.slice(8))}`,
    weekday: WEEKDAY[at(d).getDay()], date: Number(d.slice(8)), tasks: byDay.get(d).sort(compare),
  }));
  return overdue.length ? [{ id: "overdue", label: "逾期", tasks: overdue.sort(compare) }, ...groups] : groups;
}

/** 已完成按完成日期倒序；最近删除放在最底下。 */
function completed(tasks) {
  const done = tasks.filter((t) => t.done && !t.deleted)
    .sort((a, b) => String(b.doneDate || "").localeCompare(String(a.doneDate || "")) || compare(a, b));
  const byDay = new Map();
  for (const t of done) { const d = t.doneDate || ""; if (!byDay.has(d)) byDay.set(d, []); byDay.get(d).push(t); }
  const groups = [...byDay].map(([d, list]) => ({ id: `done:${d}`, label: d ? `${Number(d.slice(5, 7))}/${Number(d.slice(8))}` : "日期不明", tasks: list }));
  const deleted = tasks.filter((t) => t.deleted);
  return deleted.length ? [...groups, { id: "deleted", label: "最近删除", tasks: deleted.sort(compare) }] : groups;
}

function matches(task, query) {
  const q = String(query || "").trim().toLocaleLowerCase();
  return !q || `${task.text} ${task.path} ${task.details || ""}`.toLocaleLowerCase().includes(q);
}

/**
 * 列表栏里的一项对应的分组：today · upcoming · all · done · course:<代码> · project:<路径>。
 * courseOf 由调用方给（它要读项目 frontmatter）；默认只看任务自身。
 */
function listGroups(tasks, list, { today, query = "", courseOf: of = (t) => courseOf(t) } = {}) {
  const pool = tasks.filter((t) => matches(t, query));
  if (list === "done") return completed(pool);
  if (list === "upcoming") return upcoming(pool, today);
  if (list === "today") {
    const open = pool.filter((t) => isToday(t, today)).sort(compare);
    return open.length ? [{ id: "today", label: "今天", tasks: open }] : [];
  }
  if (String(list).startsWith("course:")) { const id = list.slice(7); return groupByDate(pool.filter((t) => of(t) === id), today); }
  if (String(list).startsWith("project:")) { const path = list.slice(8); return groupByDate(pool.filter((t) => inProject(t, path)), today); }
  return groupByDate(pool, today);
}

/** 列表栏的课程：只列有待办的课，按课表目录顺序。 */
function courseLists(tasks, catalog, of = (t) => courseOf(t)) {
  const open = new Set(tasks.filter(isOpen).map(of).filter(Boolean));
  return (catalog || []).filter((c) => open.has(c.id));
}

/** 任务属于这个项目：写在项目笔记里，或 project 字段是它的路径（早期写的是笔记名）。 */
function inProject(task, path) {
  const name = String(path).split("/").pop().replace(/\.md$/, "");
  return task.path === path || task.project === path || task.project === name;
}

/**
 * 只有模板骨架的项目（「空项目」）：去掉 frontmatter、一级标题、模板的四个二级标题、「返回工作台」那一行
 * 和删掉的任务留下的墓碑，什么都不剩。这类笔记在列表栏底部归成一组，给一个「归档」。
 */
const TEMPLATE_LINES = new Set(["## 目标", "## 下一步行动", "## 资料与记录", "## 回顾"]);
function isEmptyProject(text) {
  const body = String(text || "").replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "");
  return body.split(/\r?\n/).map((l) => l.trim()).every((l) =>
    !l || /^# /.test(l) || TEMPLATE_LINES.has(l) || /^<div class="cw-return-home">.*<\/div>$/.test(l) || /^<!-- deleted-task:.* -->$/.test(l));
}

/** 自编教材登记表里链到的笔记（去掉 .md）：登记过的项目，项目头只写一行「进度在自编教材 →」。 */
function registryLinks(text) {
  const out = new Set();
  for (const m of String(text || "").matchAll(/\[\[([^\]|#]+)/g)) out.add(m[1].trim().replace(/\.md$/, ""));
  return out;
}
const registered = (links, path) => links.has(String(path).replace(/\.md$/, "")) || links.has(String(path).split("/").pop().replace(/\.md$/, ""));

/** 项目状态：「完成」「已完成」都算完成。 */
const projectDone = (status) => /^(?:已)?完成$/.test(String(status || "").trim());

module.exports = {
  planInfo, courseOf, isOpen, todayState, isToday, dateOf, weekEnd, bucketOf, compare,
  groupByDate, upcoming, completed, listGroups, courseLists, projectDone, shift,
  inProject, isEmptyProject, registryLinks, registered,
};
