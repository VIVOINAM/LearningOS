"use strict";
const test = require("node:test"), assert = require("node:assert/strict");
const M = require("../course-home-model");

const catalog = [
  { id: "057274", title: "静力学与结构力学", semester: 1 },
  { id: "086552", title: "电工学", semester: 1 },
  { id: "060116", title: "材料科学与技术", semester: 2 },
  { id: "052475", title: "数学分析 II", semester: 2 },
];

test("本学期：学期对得上的，或课表上有的；其余归下学期", () => {
  const { now, later } = M.splitSemester(catalog, { semester: 1, timetableIds: new Set(["052475"]) });
  assert.deepEqual(now.map(c => c.id), ["057274", "086552", "052475"]);
  assert.deepEqual(later.map(c => c.id), ["060116"]);
  assert.deepEqual(M.splitSemester(catalog, { semester: 2 }).now.map(c => c.id), ["060116", "052475"]);
});

test("课堂笔记按课程文件夹的六位代码取，新的在前", () => {
  const root = "03 知识库/我的课程/2026-27/课堂笔记";
  const f = (folder, name) => ({ path: `${root}/${folder}/${name}.md`, basename: name });
  const notes = M.courseNotes([
    f("086552 电工学", "2026-09-21 电工学"),
    f("086552 电工学", "2026-09-25 电工学"),
    f("057274 静力学与结构力学", "2026-09-24 静力学与结构力学"),
    f("0865520 别的课", "2026-09-26 别的课"),
  ], "086552");
  assert.deepEqual(notes.map(n => n.date), ["2026-09-25", "2026-09-21"]);
});

test("读到哪：页码、总页数；没读过是 null", () => {
  assert.equal(M.bookProgress(null), null);
  assert.equal(M.bookProgress({ annotations: [] }), null);
  const p = M.bookProgress({ position: { page: 48 }, totalPages: 336, pagesSeen: 14, updatedAt: 5 });
  assert.deepEqual(p, { page: 48, total: 336, seen: 14, updatedAt: 5 });
  assert.equal(M.progressLabel(p), "读到 p.48 / 336");
  assert.equal(M.progressLabel({ page: 3, total: 0 }), "读到 p.3");
  assert.equal(M.bookProgress({ pagesSeen: [1, 2, 3] }).seen, 3);
});

test("资料按课程文件夹下第一层子文件夹分组，真题单独标出", () => {
  const folder = "课程文件/057274 静力学与结构力学";
  const groups = M.materialGroups([
    `${folder}/03 真题/2024.pdf`,
    `${folder}/01 课件/L02.pdf`,
    `${folder}/01 课件/L10.pdf`,
    `${folder}/01 课件/L01.pdf`,
    `${folder}/大纲.pdf`,
    `${folder}/往年 2025-26/03 真题/a.pdf`,
    "book/别的书.pdf",
  ], [folder + "/"]);
  assert.deepEqual(groups.map(g => [g.name, g.paths.length, g.exam]), [
    ["01 课件", 3, false], ["03 真题", 1, true], ["往年 2025-26", 1, false], ["未分组", 1, false],
  ]);
  assert.deepEqual(groups[0].paths.map(p => p.split("/").pop()), ["L01.pdf", "L02.pdf", "L10.pdf"], "数字按数值排");
});

test("待解疑问：只收没解决的，按书、页排；可以限定书", () => {
  const records = {
    "b.pdf": { annotations: [{ kind: "question", page: 9, note: "二" }, { kind: "question", page: 2, note: "一" }, { kind: "question", resolved: true, note: "解决了" }] },
    "a.pdf": { annotations: [{ kind: "highlight", page: 1 }, { kind: "question", text: "摘的原文" }] },
  };
  assert.deepEqual(M.openQuestions(records).map(q => [q.path, q.page, q.text]), [["a.pdf", 1, "摘的原文"], ["b.pdf", 2, "一"], ["b.pdf", 9, "二"]]);
  assert.deepEqual(M.openQuestions(records, ["b.pdf"]).map(q => q.text), ["一", "二"]);
  assert.deepEqual(M.openQuestions(records, []), []);
});

test("自测进度：只算第一次作答；标成有问题的不计分", () => {
  const block = { course: "057274", questions: [
    { id: "q01", type: "single", answer: [0] },
    { id: "q02", type: "truefalse", answer: true },
    { id: "q03", type: "single", answer: [1] },
  ] };
  const doc = { attempts: [
    { course: "057274", question: "q01", response: { choice: [0] }, first: true },
    { course: "057274", question: "q01", response: { choice: [2] }, first: false },
    { course: "057274", question: "q02", response: { bool: false }, first: true, flagged: true },
    { course: "086552", question: "q03", response: { choice: [1] }, first: true },
  ] };
  assert.deepEqual(M.quizProgress(block, doc), { total: 3, answered: 2, done: false, correct: 1, scored: 1 });
  assert.equal(M.quizProgress(null, doc), null);
  assert.equal(M.quizProgress(block, null).answered, 0);
});

test("掌握度：四档计数，需巩固的按图谱顺序，退役的不算", () => {
  const graph = { concepts: [{ id: "a", title: "甲" }, { id: "b", title: "乙" }, { id: "c", title: "丙" }, { id: "d", title: "丁", retired: true }, { id: "e", title: "戊" }] };
  const latest = new Map([["a", { level: "applied" }], ["b", { level: "review" }], ["e", { level: "review" }], ["d", { level: "review" }]]);
  const s = M.masterySummary(graph, latest);
  assert.deepEqual(s.counts, { applied: 1, understood: 0, review: 2, unknown: 1 });
  assert.deepEqual(s.weak.map(w => w.title), ["乙", "戊"]);
  assert.equal(s.total, 4);
});

test("这门课的待办：有截止的按截止在前，完成和删除的不列", () => {
  const tasks = [
    { text: "无截止", course: "086552" },
    { text: "后交", course: "086552", due: "2026-10-09" },
    { text: "先交", course: "086552", due: "2026-10-02" },
    { text: "做完了", course: "086552", done: true },
    { text: "删了", course: "086552", deleted: true },
    { text: "别的课", course: "057274" },
  ];
  assert.deepEqual(M.courseTasks(tasks, "086552", t => t.course).map(t => t.text), ["先交", "后交", "无截止"]);
});

test("书架：课的教材和资料分开，其余按文件夹分组，插图目录不列", () => {
  const paths = [
    "book/卷1.pdf", "book/060112 手册.pdf",
    "课程文件/086552 电工学/01 课件/L01.pdf", "课程文件/086552 电工学/03 真题/2024.pdf",
    "课程文件/083428 物理/01 课件/p.pdf", "课程文件/参考书/普化.pdf",
    "04 创作/matlab手册/figs/f1.pdf", "根.pdf",
  ];
  const states = {
    "086552": { books: ["book/卷1.pdf", "book/已删.pdf"], folders: ["课程文件/086552 电工学"] },
  };
  const records = { "book/卷1.pdf": { position: { page: 3 }, updatedAt: 10 }, "课程文件/参考书/普化.pdf": { position: { page: 1 }, updatedAt: 20 }, "已删.pdf": { position: { page: 1 }, updatedAt: 30 } };
  const s = M.shelf({ paths, catalog: catalog.slice(1, 2), states, records });
  assert.deepEqual(s.courses[0].books, ["book/卷1.pdf"], "库里没有的不列");
  assert.deepEqual(s.courses[0].groups.map(g => g.name), ["01 课件", "03 真题"]);
  assert.deepEqual(s.others.map(g => [g.name, g.paths.length]), [["083428 物理", 1], ["参考书", 1], ["book", 1], ["库根目录", 1]]);
  assert.ok(!s.others.some(g => g.paths.some(p => p.includes("/figs/"))));
  assert.deepEqual(s.recent.map(r => r.path), ["课程文件/参考书/普化.pdf", "book/卷1.pdf"]);
});

test("书架：资料索引优先取关联文件夹里的那份，正文去掉属性区和一级标题", () => {
  const files = [
    { path: "旧/060112 资料索引.md" },
    { path: "课程文件/060112 化工过程计算/060112 资料索引.md" },
    { path: "课程文件/060112 化工过程计算/0601120 资料索引.md" },
    { path: "课程文件/086552 电工学/086552 资料索引.md" },
  ];
  assert.equal(M.materialIndex(files, { id: "060112" }, ["课程文件/060112 化工过程计算/"]).path, "课程文件/060112 化工过程计算/060112 资料索引.md");
  assert.equal(M.materialIndex(files, { id: "060112" }).path, "课程文件/060112 化工过程计算/060112 资料索引.md", "没关联文件夹时取课程文件下的");
  assert.equal(M.materialIndex(files, { id: "083428" }), null);
  assert.equal(M.indexBody("---\ntags: x\n---\n\n# 060112 化工过程计算 · 课程资料\n\n课程笔记：[[a]]\n\n## 本学年\n"), "课程笔记：[[a]]\n\n## 本学年\n");
  assert.equal(M.indexBody("课程笔记：[[a]]\n# 不是开头的一级标题"), "课程笔记：[[a]]\n# 不是开头的一级标题");
});

test("书架：资料索引只显示最新学年，不带学年的节照常显示一次", () => {
  const md = "课程笔记：[[a]]\n\n## 本学年 2026-27（2 个文件）\n\n### 01 课件\n- [[L01.pdf|L01]]\n- [[L02.pdf|L02]]\n\n## 往年 2025-26（29 个文件）\n\n### 01 课件\n- [[往年/L01.pdf|L01]]\n\n## 我的整理（自制，不来自 WeBeep）\n\n- [[总结.md]]\n";
  const r = M.latestYear(md);
  assert.equal(r.text, "课程笔记：[[a]]\n\n## 本学年 2026-27（2 个文件）\n\n### 01 课件\n- [[L01.pdf|L01]]\n- [[L02.pdf|L02]]\n\n## 我的整理（自制，不来自 WeBeep）\n\n- [[总结.md]]\n");
  assert.deepEqual(r.hidden, ["往年 2025-26（29 个文件）"]);
});

test("书架：最新学年还没有文件时连带显示有文件的最近一年；只有一年就原样", () => {
  const empty = "## 本学年 2026-27（0 个文件）\n\n暂时还没有资料。\n\n## 往年 2025-26（79 个文件）\n- [[x.pdf]]\n\n## 往年 2024-25（3 个文件）\n- [[y.pdf]]\n";
  const r = M.latestYear(empty);
  assert.match(r.text, /本学年 2026-27[\s\S]*往年 2025-26/);
  assert.doesNotMatch(r.text, /2024-25/);
  assert.deepEqual(r.hidden, ["往年 2024-25（3 个文件）"]);
  const one = "前言\n\n## 2025-26（95 个文件）\n- [[a.pdf]]\n\n## 我的整理\n- [[b]]\n";
  assert.deepEqual(M.latestYear(one), {text: one, hidden: []});
  // 没写「N 个文件」的标题按列表里的 [[链接]] 数
  assert.deepEqual(M.latestYear("## 2026-27\n外链而已\n\n## 2025-26\n- [[a.pdf]]\n").hidden, []);
});
