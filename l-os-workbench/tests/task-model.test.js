"use strict";
const test = require("node:test"), assert = require("node:assert/strict");
const TM = require("../task-model");

const today = "2026-09-29"; // 周二
let n = 0;
const t = (extra = {}) => ({ text: `任务${++n}`, path: "00 工作台/今日任务.md", index: n, priority: 0, done: false, deleted: false, scheduled: "backlog", due: "", ...extra });
const plan = (info) => `- [ ] x <!-- plan:${encodeURIComponent(JSON.stringify(info))} -->`;

test("课程归属：显式 → plan 注释 → 自动任务标签 → 笔记路径 → 所属项目", () => {
  const note = "03 知识库/我的课程/2026-27/课堂笔记/057274 静力学与结构力学/2026-09-24 静力学与结构力学.md";
  const projectCourse = (p) => (p === "02 项目/教材.md" ? 57274 : "");
  assert.equal(TM.courseOf(t({ course: "086552", raw: plan({ course: "057274" }), path: note }), { projectCourse }), "086552");
  assert.equal(TM.courseOf(t({ raw: plan({ course: "060112" }), path: note })), "060112");
  assert.equal(TM.courseOf(t({ tags: "课堂笔记/2026-09-29/089257" })), "089257");
  assert.equal(TM.courseOf(t({ path: note })), "057274");
  assert.equal(TM.courseOf(t({ project: "02 项目/教材.md" }), { projectCourse }), "057274", "YAML 读成数字也补回六位");
  assert.equal(TM.courseOf(t({ path: "02 项目/教材.md" }), { projectCourse }), "057274", "写在项目笔记里的任务算这个项目");
  assert.equal(TM.courseOf(t({ project: "02 项目/教材.md" })), "", "不给 projectCourse 就不看项目");
  assert.equal(TM.courseOf(t({ raw: "- [ ] x <!-- plan:%broken -->" })), "");
});

test("「今天」：计划日是今天、截止不晚于今天、计划日已过没做完的顺延", () => {
  assert.deepEqual(TM.todayState(t({ scheduled: today }), today), { carried: "" });
  assert.deepEqual(TM.todayState(t({ due: "2026-09-20" }), today), { carried: "" });
  assert.deepEqual(TM.todayState(t({ scheduled: "2026-09-27" }), today), { carried: "2026-09-27" });
  assert.equal(TM.todayState(t({ scheduled: "2026-09-30" }), today), null);
  assert.equal(TM.todayState(t({ scheduled: "backlog" }), today), null);
  assert.equal(TM.todayState(t({ scheduled: "2026-09-27", done: true }), today), null);
  assert.equal(TM.todayState(t({ scheduled: today, deleted: true }), today), null);
});

test("日期分组：逾期、今天、明天、本周、以后、没有日期，空组不出", () => {
  const tasks = [
    t({ text: "逾期", due: "2026-09-28" }),
    t({ text: "顺延", scheduled: "2026-09-25" }),
    t({ text: "今天截止", due: today, priority: 2 }),
    t({ text: "明天", due: "2026-09-30" }),
    t({ text: "周日", scheduled: "2026-10-04" }),
    t({ text: "下周", due: "2026-10-05" }),
    t({ text: "没日期" }),
    t({ text: "做完了", due: today, done: true }),
  ];
  const groups = TM.groupByDate(tasks, today);
  assert.deepEqual(groups.map((g) => [g.id, g.tasks.map((x) => x.text)]), [
    ["overdue", ["逾期"]], ["today", ["今天截止", "顺延"]], ["tomorrow", ["明天"]],
    ["week", ["周日"]], ["later", ["下周"]], ["none", ["没日期"]],
  ]);
  assert.equal(TM.groupByDate([t({ text: "只有没日期" })], today).length, 1);
});

test("「即将」按天分组、14 天为界，逾期在最前", () => {
  const groups = TM.upcoming([
    t({ text: "a", due: "2026-10-12" }), t({ text: "b", due: "2026-10-13" }),
    t({ text: "c", scheduled: today }), t({ text: "d", due: "2026-09-01" }), t({ text: "e" }),
  ], today);
  assert.deepEqual(groups.map((g) => g.id), ["overdue", today, "2026-10-12"]);
  assert.equal(groups[1].label, "今天");
  assert.equal(groups[2].weekday, "周一");
  assert.equal(groups[2].date, 12);
});

test("已完成按完成日期倒序，最近删除在底下", () => {
  const groups = TM.completed([
    t({ text: "早", done: true, doneDate: "2026-09-20" }), t({ text: "晚", done: true, doneDate: "2026-09-28" }),
    t({ text: "删", deleted: true }), t({ text: "开着" }),
  ]);
  assert.deepEqual(groups.map((g) => [g.label, g.tasks.map((x) => x.text)]), [["9/28", ["晚"]], ["9/20", ["早"]], ["最近删除", ["删"]]]);
});

test("列表筛选：今天、课程、项目、搜索；列表栏只列有待办的课", () => {
  const tasks = [
    t({ text: "静力学作业", course: "057274", due: today }),
    t({ text: "电工学作业", course: "086552", scheduled: "2026-10-01" }),
    t({ text: "教材下一篇", project: "02 项目/教材.md" }),
    t({ text: "电工学旧的", course: "086552", done: true }),
  ];
  const texts = (groups) => groups.flatMap((g) => g.tasks.map((x) => x.text));
  assert.deepEqual(texts(TM.listGroups(tasks, "today", { today })), ["静力学作业"]);
  assert.deepEqual(texts(TM.listGroups(tasks, "course:086552", { today })), ["电工学作业"]);
  assert.deepEqual(texts(TM.listGroups(tasks, "project:02 项目/教材.md", { today })), ["教材下一篇"]);
  assert.deepEqual(texts(TM.listGroups(tasks, "all", { today, query: "作业" })), ["静力学作业", "电工学作业"]);
  const catalog = [{ id: "060112" }, { id: "086552" }, { id: "057274" }];
  assert.deepEqual(TM.courseLists(tasks, catalog).map((c) => c.id), ["086552", "057274"]);
});

test("项目「完成」「已完成」都算完成", () => {
  assert.equal(TM.projectDone("完成"), true);
  assert.equal(TM.projectDone("已完成"), true);
  assert.equal(TM.projectDone("进行中"), false);
});

test("项目的任务：写在项目笔记里，或 project 是它的路径 / 早期写的笔记名", () => {
  const path = "02 项目/教材.md";
  assert.equal(TM.inProject(t({ path }), path), true);
  assert.equal(TM.inProject(t({ project: path }), path), true);
  assert.equal(TM.inProject(t({ project: "教材" }), path), true);
  assert.equal(TM.inProject(t({ project: "别的" }), path), false);
});

test("空项目：去掉模板骨架什么都不剩；自编教材登记过的项目按链接认", () => {
  // 模板本身（capture-model.projectTemplate）就是空项目。
  const { projectTemplate } = require("../../l-os-capture/core/capture-model");
  assert.equal(TM.isEmptyProject(projectTemplate("某项目")), true);
  assert.equal(TM.isEmptyProject(projectTemplate("某项目").replace("## 目标\n", "## 目标\n写完三章\n")), false);
  assert.equal(TM.isEmptyProject(projectTemplate("某项目") + "- [ ] 第一步\n"), false);
  assert.equal(TM.isEmptyProject(projectTemplate("某项目") + "<!-- deleted-task:x -->\n"), true, "删掉的任务留下的墓碑不算内容");
  assert.equal(TM.isEmptyProject("没有 frontmatter 的方案文档\n\n正文"), false);
  const links = TM.registryLinks("## 系列\n- 计划：[[02 项目/编写某教材]]\n- PDF：[[book/某书.pdf|书]]\n");
  assert.equal(TM.registered(links, "02 项目/编写某教材.md"), true);
  assert.equal(TM.registered(links, "02 项目/别的.md"), false);
});

test("库里真实的项目笔记：空项目判断和方案量出来的一致（6 篇只有模板骨架）", () => {
  // 运行时从库里读，不把笔记原文抄进测试（08 插件开发会同步到公开仓库）。
  const fs = require("node:fs"), path = require("node:path");
  // 行动页的「归档」会把空项目挪进 07 归档/项目/（2026-09-29 已归档过一次），两处一起数。
  const dirs = ["../../../02 项目", "../../../07 归档/项目"].map((d) => path.resolve(__dirname, d)).filter((d) => fs.existsSync(d));
  if (!dirs.length) return;
  const files = dirs.flatMap((dir) => fs.readdirSync(dir).filter((f) => f.endsWith(".md") && f !== "项目导航.md").map((f) => path.join(dir, f)));
  const empty = files.filter((f) => TM.isEmptyProject(fs.readFileSync(f, "utf8")));
  assert.equal(empty.length, 6, `空项目 ${empty.length} 篇，方案量的是 6 篇：${empty.map((f) => path.basename(f)).join("、")}`);
  assert.ok(empty.every((f) => fs.statSync(f).size < 1000), "空项目都应是几百字节的模板");
});
