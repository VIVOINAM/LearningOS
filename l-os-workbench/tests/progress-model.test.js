"use strict";
const test = require("node:test"), assert = require("node:assert/strict");
const fs = require("node:fs"), path = require("node:path");
const P = require("../progress-model");

// 合成数据：这个目录会公开，不抄库里的笔记、图谱原文。真实图谱在最后一个测试里运行时读。
const graph = {
  course: "100001",
  chapters: [
    { id: "ch02", order: 2, title: "第二章", status: "learned" },
    { id: "ch01", order: 1, title: "第一章", status: "learned" },
    { id: "ch03", order: 3, title: "第三章", status: "planned" },
    { id: "ch04", order: 4, title: "第四章", status: "planned" },
  ],
  concepts: [
    { id: "a", chapter: "ch01", title: "甲", firstTaught: "2026-09-15" },
    { id: "b", chapter: "ch01", title: "乙", firstTaught: "2026-09-14" },
    { id: "c", chapter: "ch02", title: "丙", firstTaught: "2026-09-22" },
    { id: "d", chapter: "ch02", title: "丁", firstTaught: "2026-09-29" },
    { id: "e", chapter: "ch03", title: "戊", firstTaught: "2026-09-30" },
    { id: "x", chapter: "ch01", title: "退休的", firstTaught: "2026-09-14", retired: true },
    { id: "y", chapter: "ch09", title: "没有章", firstTaught: "" },
  ],
};
const rec = (concept, level, at, source = "quiz", questions = [["q01", level !== "review"]], course = "100001") => ({ course, concept, level, at, source, basis: { questions } });

test("学期从第一节课那周的周一算起，周数按周一对齐", () => {
  const t = P.term([{ from: "2026-09-16", to: "2026-12-23" }, { from: "2026-09-14", to: "2026-12-18" }], "2026-09-30");
  assert.equal(t.start, "2026-09-14");
  assert.equal(t.week, 3);
  assert.equal(t.total, 15);
  assert.equal(t.weekOf("2026-09-20"), 1);
  assert.equal(t.weekOf("2026-09-21"), 2);
  assert.equal(P.term([], "2026-09-30"), null);
  assert.equal(P.term([{ from: "2026-09-14", to: "2026-12-23" }], "2026-09-01").week, 0, "开学前是第 0 周");
});

test("掌握度按课程隔离，自评不冒充自测，需巩固不论来源", () => {
  const records = [rec("a", "applied", "1"), rec("a", "review", "9", "quiz", [], "999999"), rec("b", "understood", "1"), rec("b", "applied", "2", "manual"), rec("c", "review", "3", "manual")];
  const latest = P.latestFor(records, "100001");
  assert.equal(latest.get("a").level, "applied", "别的课的同名概念不串过来");
  assert.deepEqual(P.conceptLevel(latest.get("a")), { level: "applied", tested: true });
  assert.deepEqual(P.conceptLevel(latest.get("b")), { level: "applied", tested: false }, "最新一条是手动改的，不算自测证据");
  assert.deepEqual(P.conceptLevel(latest.get("c")), { level: "review", tested: false }, "手动标的需巩固照样是需巩固，只是不算自测证据");
  assert.deepEqual(P.conceptLevel(rec("a", "applied", "1", "quiz", [])), { level: "applied", tested: false }, "撤销计分后没有题号");
  assert.deepEqual(P.conceptLevel(undefined), { level: "unknown", tested: false });
  assert.equal(P.latestFor([rec("a", "applied", "1"), rec("a", "review", "1")], "100001").get("a").level, "review", "同一时刻后写入的生效");
});

test("时间线按章序，章内按首次讲授日；没讲的章归 planned，没有章的概念归「其他」", () => {
  const line = P.timeline(graph, new Map([["c", rec("c", "review", "1")]]));
  assert.deepEqual(line.chapters.map(ch => ch.id), ["ch01", "ch02", "ch03", ""]);
  assert.deepEqual(line.chapters[0].concepts.map(c => c.id), ["b", "a"]);
  assert.deepEqual([line.chapters[0].from, line.chapters[0].to], ["2026-09-14", "2026-09-15"]);
  assert.deepEqual(line.planned.map(ch => ch.id), ["ch04"], "第三章还是 planned，但已经讲到一个概念，放进时间线");
  assert.equal(line.chapters[1].counts.review, 1);
  assert.ok(!line.concepts.some(c => c.id === "x"), "退休概念不计入");
});

test("精简笔记截至哪天：asof 优先，其次标题，最后修改时间；跨年往回推", () => {
  assert.deepEqual(P.outcomeDate({ asof: "2026-09-26", title: "截至 9 月 1 日" }), { date: "2026-09-26", from: "asof" });
  const mtime = new Date(2026, 8, 27, 10).getTime();
  assert.deepEqual(P.outcomeDate({ title: "阶段总结 · 截至 9 月 26 日", mtime }), { date: "2026-09-26", from: "title" });
  assert.deepEqual(P.outcomeDate({ basename: "阶段总结 截至 09-26", mtime }), { date: "2026-09-26", from: "title" });
  assert.deepEqual(P.outcomeDate({ title: "截至 12-28", mtime: new Date(2027, 0, 3, 10).getTime() }), { date: "2026-12-28", from: "title" });
  assert.deepEqual(P.outcomeDate({ title: "合力与合力矩", mtime }), { date: "2026-09-27", from: "mtime" });
  assert.deepEqual(P.outcomeDate({}), { date: "", from: "" });
});

test("截至之后又上的课：去重、排序，没有日期就不算", () => {
  assert.deepEqual(P.uncovered("2026-09-26", ["2026-09-30", "2026-09-24", "2026-09-28", "2026-09-28", ""]), ["2026-09-28", "2026-09-30"]);
  assert.deepEqual(P.uncovered("", ["2026-09-30"]), []);
});

test("正文按 ## / ### 切小节，代码块和公式块里的 # 不算", () => {
  const md = [
    "---", "type: learning-outcome", "---", "# 标题", "", "开头一段。", "",
    "### 一、**知识地图**", "- 要点", "", "```", "## 代码里的", "```",
    "## 二、方法", "$$", "## 公式里的", "$$", "$$a=b$$", "## 三、收尾", "完。",
  ].join("\n");
  const { lead, sections } = P.splitSections(md);
  assert.equal(lead, "开头一段。");
  assert.deepEqual(sections.map(s => s.heading), ["一、知识地图", "二、方法", "三、收尾"]);
  assert.match(sections[0].text, /## 代码里的/);
  assert.match(sections[1].text, /## 公式里的/);
  assert.equal(sections[2].text, "完。");
});

test("每周一格：只数首次作答，按本地日落周；没到的周 future", () => {
  const t = P.term([{ from: "2026-09-14", to: "2026-10-11" }], "2026-09-23");
  const src = {
    conceptDates: ["2026-09-14", "2026-09-15", "2026-09-22"],
    noteDates: ["2026-09-22", "2026-09-23"],
    attempts: [{ at: new Date(2026, 8, 22, 21).toISOString(), first: true }, { at: new Date(2026, 8, 22, 21).toISOString(), first: false }],
  };
  const trend = P.weekTrend(src, t);
  assert.equal(trend.length, 4);
  assert.deepEqual(trend.map(w => [w.concepts, w.notes, w.answered]), [[2, 0, 0], [1, 2, 1], [0, 0, 0], [0, 0, 0]]);
  assert.deepEqual(trend.map(w => w.future), [false, false, true, true]);
  assert.equal(trend[1].current, true);
});

test("下一步：补强 → 自测 → 复习 → 等 agent；都没有就是 null", () => {
  const weak = [{ id: "c", title: "丙" }];
  assert.equal(P.nextStep({ weak, quiz: { done: false, answered: 0, total: 5 }, due: 2, stale: 1 }).kind, "review");
  assert.equal(P.nextStep({ quiz: { done: false, answered: 2, total: 5 }, due: 2 }).label, "继续自测 2/5");
  assert.equal(P.nextStep({ quiz: { done: true, answered: 5, total: 5 }, due: 2, stale: 3 }).kind, "recall");
  assert.equal(P.nextStep({ stale: 3 }).kind, "stale");
  assert.equal(P.nextStep({}), null);
});

test("一门课：大纲、四档、本周、精简笔记新的在前并带上未收的课", () => {
  const notes = [{ path: "n1", date: "2026-09-22" }, { path: "n2", date: "2026-09-29" }, { path: "n3", date: "2026-09-30" }];
  const outcomes = [{ path: "o1", date: "2026-09-20", updatedAt: 1 }, { path: "o2", date: "2026-09-26", updatedAt: 2 }];
  const t = P.term([{ from: "2026-09-14", to: "2026-12-23" }], "2026-09-30");
  const c = P.courseProgress({ course: "100001", graph, records: [rec("c", "review", "1"), rec("a", "applied", "2")], notes, outcomes, today: "2026-09-30", term: t });
  assert.deepEqual(c.chapters, { learned: 2, total: 4, current: "ch02" });
  assert.deepEqual(c.outline.map(ch => [ch.id, ch.learned]), [["ch01", true], ["ch02", true], ["ch03", false], ["ch04", false]]);
  assert.deepEqual(c.counts, { applied: 1, understood: 0, review: 1, unknown: 4 });
  assert.equal(c.tested, 2);
  assert.deepEqual(c.week, { concepts: 2, notes: 2, answered: 0 });
  assert.deepEqual(c.outcomes.map(o => o.path), ["o2", "o1"]);
  assert.deepEqual(c.outcomes[0].uncovered, ["2026-09-29", "2026-09-30"]);
  assert.equal(c.next.kind, "review");
  assert.equal(c.trend.length, 15);
  const empty = P.courseProgress({ course: "100002", today: "2026-09-30" });
  assert.equal(empty.active, false);
  assert.equal(empty.next, null);
  const o = P.overview([c, empty], t, { records: 2 });
  assert.deepEqual([o.week, o.total, o.chapters.learned, o.concepts.tested, o.review, o.noRecords], [3, 15, 2, 2, 1, false]);
});

test("库里真实的概念图谱：每个没退休的概念都进了时间线，已学章数对得上", t => {
  const dir = path.resolve(__dirname, "../../../03 知识库/知识地图");
  if (!fs.existsSync(dir)) return t.skip("没有库（公开仓库里跑）");
  const files = fs.readdirSync(dir).filter(n => /^\d{6} .+\.json$/.test(n));
  assert.ok(files.length > 0);
  for (const name of files) {
    const g = JSON.parse(fs.readFileSync(path.join(dir, name), "utf8"));
    const line = P.timeline(g);
    const live = g.concepts.filter(c => !c.retired);
    assert.equal(line.concepts.length, live.length, name);
    assert.equal(line.chapters.reduce((n, ch) => n + ch.concepts.length, 0), live.length, `${name}：每个概念恰好落进一组`);
    const c = P.courseProgress({ course: g.course, graph: g, today: "2026-09-30" });
    assert.equal(c.chapters.learned, g.chapters.filter(ch => ch.status === "learned").length, name);
    assert.equal(c.chapters.total, g.chapters.length, name);
  }
});
