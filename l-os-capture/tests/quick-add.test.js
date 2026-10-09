"use strict";
const test = require("node:test"), assert = require("node:assert/strict");
const { parse, shortName } = require("../core/quick-add");

// 课程表由调用方传进来；这里用公开过的课程代码和课名。
const courses = [
  { id: "057274", title: "静力学与结构力学" },
  { id: "086552", title: "电工学" },
  { id: "082919", title: "数学分析 I 与几何" },
  { id: "052475", title: "数学分析 II" },
];
const today = "2026-09-29"; // 周二
const q = (text, extra = {}) => parse(text, { courses, today, ...extra });

test("简称取「与」前那一段，重名的简称不认", () => {
  assert.equal(shortName("静力学与结构力学"), "静力学");
  assert.equal(shortName("电工学"), "");
  assert.equal(q("复习数学分析").course, "");
  assert.equal(q("复习数学分析 II").course, "052475");
});

test("课名留在标题里，六位代码和 #课名 从标题里拿掉", () => {
  assert.deepEqual([q("交静力学作业").title, q("交静力学作业").course], ["交静力学作业", "057274"]);
  assert.deepEqual([q("057274 交作业").title, q("057274 交作业").course], ["交作业", "057274"]);
  assert.deepEqual([q("交作业 #电工学").title, q("交作业 #电工学").course], ["交作业", "086552"]);
  assert.equal(q("交作业 123456").course, "", "不认识的六位数不当课程");
});

test("相对日期、星期、下周X", () => {
  assert.equal(q("今天交").due, "2026-09-29");
  assert.equal(q("明天交").due, "2026-09-30");
  assert.equal(q("后天交").due, "2026-10-01");
  assert.equal(q("周二交").due, "2026-09-29", "今天是周二，周二就是今天");
  assert.equal(q("周一交").due, "2026-10-05", "本周一已过，取下一个");
  assert.equal(q("周日交").due, "2026-10-04");
  assert.equal(q("星期五交").due, "2026-10-02");
  assert.equal(q("下周一交").due, "2026-10-05");
  assert.equal(q("下周三交").due, "2026-10-07");
  assert.equal(q("下周一交").title, "交");
});

test("月日写法，过了的日子算明年，题号不当日期", () => {
  assert.equal(q("10-3 交").due, "2026-10-03");
  assert.equal(q("10/3 交").due, "2026-10-03");
  assert.equal(q("10月3日交").due, "2026-10-03");
  assert.equal(q("9月1号交").due, "2027-09-01");
  assert.equal(q("2-30 交").due, "", "没有这一天");
  assert.equal(q("做习题 3-12").due, "");
  assert.equal(q("做第 3-12 题").due, "");
  assert.equal(q("读 2.3-4 节").due, "");
});

test("优先级：单独的 ! 和 !!，全角也算；词里的感叹号不算", () => {
  assert.equal(q("交作业 !").priority_level, "P2");
  assert.equal(q("交作业 !!").priority_level, "P1");
  assert.equal(q("！！ 交作业").priority_level, "P1");
  assert.equal(q("交作业!").priority_level, "");
  assert.equal(q("交作业 !!").title, "交作业");
});

test("三样一起认，药丸按类型可以点掉", () => {
  const all = q("明天交静力学作业 !!");
  assert.deepEqual({ title: all.title, course: all.course, due: all.due, p: all.priority_level },
    { title: "交静力学作业", course: "057274", due: "2026-09-30", p: "P1" });
  assert.deepEqual(all.parts.map((p) => p.kind), ["course", "due", "priority"]);
  const kept = q("明天交静力学作业 !!", { skip: ["due"] });
  assert.equal(kept.due, "");
  assert.equal(kept.title, "明天交静力学作业");
  assert.equal(q("随便记一条").parts.length, 0);
});

test("today 必须给", () => {
  assert.throws(() => parse("明天", { courses }));
});
