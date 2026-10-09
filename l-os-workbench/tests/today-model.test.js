"use strict";
const nodeTest = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const M = require("../today-model");
const TT = require("../timetable-model");
const CL = require("../class-ledger");
const {dayKey} = require("../console-model");

// 喂仓库里那篇真的课表：周三 12:15 电工学、14:15 流体力学、16:15 静力学；周四 12:15 起三节；周五到周日没课。
const VAULT = path.resolve(__dirname, "../../..");
const timetableFile = path.join(VAULT, "00 工作台/Polimi 2026-27 第一学期课表.md");
const hasVault = fs.existsSync(timetableFile);
const test = (name, fn) => nodeTest(name, { skip: hasVault ? false : "需要本地学习库课表" }, fn);
const T = TT.parseTimetable(hasVault ? fs.readFileSync(timetableFile, "utf8") : "");
const at = (s) => new Date(s);
const ctx = (now, extra = {}) => ({
  now, today: dayKey(now.getTime()), agenda: TT.todayAgenda(T.slots, now), next: TT.nextClass(T.slots, now), rooms: T.rooms,
  lastNote: (id) => ({key: "2026-09-24", path: `笔记/${id}.md`}), ...extra,
});
const course = (id, title) => ({id, title});
const task = (text, due, info = course("057274", "静力学与结构力学")) => ({id: text, text, due, done: false, deleted: false, courseInfo: info});
const quiz = M.quizDebt([
  {course: "057274", total: 10, answered: 2}, {course: "060112", total: 10, answered: 0},
  {course: "086552", total: 10, answered: 0}, {course: "089257", total: 10, answered: 0},
]);
quiz.courses = {"057274": {id: "057274", title: "静力学与结构力学", short: "静力学"}};

test("此刻 1：正在上课，按钮是记今天的笔记", () => {
  const card = M.nowCard(ctx(at("2026-09-30T12:40"), {tasks: [task("作业", "2026-09-30")], quiz}));
  assert.equal(card.kind, "class");
  assert.equal(card.course.id, "086552");
  assert.equal(card.action.id, "class-note");
  assert.match(card.meta, /还剩 95 分/);
  assert.match(card.meta, /7\.1\.3/);
});

test("此刻 2：作业今天截止或逾期，排在下一节课前面，按钮带着这条任务开始专注", () => {
  const card = M.nowCard(ctx(at("2026-10-01T11:00"), {tasks: [task("习题", "2026-09-30")]}));
  assert.equal(card.kind, "task");
  assert.equal(card.kicker, "作业 · 逾期 1 天");
  assert.equal(card.action.id, "task-focus");
  assert.equal(card.action.task.text, "习题");
  // 明天截止的不上此刻，只进「还欠什么」。
  assert.equal(M.nowCard(ctx(at("2026-10-01T11:00"), {tasks: [task("习题", "2026-10-02")]})).kind, "soon");
});

test("此刻 3：下一节课两小时内，翻上次笔记；没有上次笔记就去课程主页", () => {
  const card = M.nowCard(ctx(at("2026-10-01T11:00")));
  assert.equal(card.kind, "soon");
  assert.equal(card.course.id, "057274");
  assert.equal(card.kicker, "下一节 · 1 小时 15 分后");
  assert.deepEqual([card.action.id, card.action.path], ["open-note", "笔记/057274.md"]);
  assert.match(card.meta, /上次笔记 9\/24/);
  const none = M.nowCard(ctx(at("2026-10-01T11:00"), {lastNote: () => null}));
  assert.equal(none.action.id, "course-home");
  assert.match(none.meta, /还没有笔记/);
  // 早上 7:40 离 12:15 还远：不算「快上课了」，落到最后一条「下一节」。
  const early = M.nowCard(ctx(at("2026-10-01T07:40")));
  assert.equal(early.kicker, "下一节 · 4 小时 35 分后");
  assert.equal(early.action.label, "翻上次笔记");
});

test("此刻 4：三天内的考试", () => {
  const exams = [{course: course("089257", "流体力学与化工基础"), date: "2026-10-06", days: 2}];
  const card = M.nowCard(ctx(at("2026-10-04T16:00"), {exams}));
  assert.equal(card.kind, "exam");
  assert.equal(card.kicker, "考试 · 还有 2 天");
  assert.equal(card.action.id, "course-home");
});

test("此刻 5：本周自测没答完；周五提到第 2 位，排在逾期作业前面", () => {
  const sunday = M.nowCard(ctx(at("2026-10-04T16:00"), {quiz}));
  assert.equal(sunday.kind, "quiz");
  assert.equal(sunday.title, "本周 2 / 40");
  assert.equal(sunday.action.id, "quiz");
  assert.equal(sunday.action.course.id, "057274");
  assert.match(sunday.meta, /静力学 2\/10/);
  const friday = M.nowCard(ctx(at("2026-10-02T10:00"), {quiz, tasks: [task("习题", "2026-10-01")]}));
  assert.equal(friday.kind, "quiz");
  const thursday = M.nowCard(ctx(at("2026-10-01T09:00"), {quiz, tasks: [task("习题", "2026-10-01")]}));
  assert.equal(thursday.kind, "task", "平时作业还是排在自测前面");
  assert.equal(M.quizDebt([{course: "057274", total: 10, answered: 10}]), null, "答完了就不欠");
});

test("此刻 6：今天的课上完了，还有笔记没写完", () => {
  const now = at("2026-09-30T19:10");
  const ledger = {
    today: {key: "2026-09-30", rows: [
      {course: course("086552", "电工学"), key: "2026-09-30", status: "done"},
      {course: course("089257", "流体力学与化工基础"), key: "2026-09-30", status: "short", note: {pages: 1.4}},
      {course: course("057274", "静力学与结构力学"), key: "2026-09-30", status: "empty"},
    ]},
    prev: {key: "2026-09-29", rows: []}, backlog: [],
  };
  const agenda = TT.todayAgenda(T.slots, now);
  const notes = M.unfinishedNotes(ledger, {agenda});
  assert.deepEqual(notes.map(r => r.label), ["1.4 / 2 页", "空壳"]);
  const card = M.nowCard(ctx(now, {notes}));
  assert.equal(card.kind, "notes");
  assert.equal(card.kicker, "今天 3 门课，2 篇还没总结");
  assert.equal(card.title, "流体力学与化工基础");
  assert.deepEqual([card.action.id, card.action.label], ["class-note", "接着写"]);
});

test("此刻 7：没课的日子是下一节课；学期结束就去课表", () => {
  const card = M.nowCard(ctx(at("2026-10-04T16:00")));
  assert.equal(card.kind, "soon");
  assert.equal(card.kicker, "今天没课 · 下一节 明天 08:15");
  assert.equal(card.action.label, "翻上次笔记");
  const fri = M.nowCard(ctx(at("2026-10-02T10:00")));
  assert.equal(fri.kicker, "今天没课 · 下一节 周一 10/5 08:15");
  const end = M.nowCard({now: at("2026-10-04T16:00"), today: "2026-10-04", agenda: [], next: null});
  assert.equal(end.kind, "idle");
  assert.equal(end.action.id, "schedule");
});

test("还没写完的笔记：还在上的课不算，同一门课最后一节上完才算；正在量页数的不算", () => {
  const now = at("2026-09-30T15:00");
  const ledger = {
    today: {key: "2026-09-30", rows: [
      {course: course("086552", "电工学"), key: "2026-09-30", status: "empty"},
      {course: course("089257", "流体力学与化工基础"), key: "2026-09-30", status: "missing"},
    ]},
    prev: {key: "2026-09-29", rows: [{course: course("060112", "化工过程计算"), key: "2026-09-29", status: "measuring"}]},
    backlog: [{course: course("057274", "静力学与结构力学"), key: "2026-09-22", status: "missing"}],
  };
  const notes = M.unfinishedNotes(ledger, {agenda: TT.todayAgenda(T.slots, now)});
  assert.deepEqual(notes.map(r => `${r.key} ${r.course.id} ${r.label}`), ["2026-09-30 086552 空壳", "2026-09-22 057274 未建"]);
  assert.deepEqual(M.unfinishedNotes(null), []);
});

test("还欠什么：只列不为 0 的，按作业、考试、笔记、自测、复习、巩固、疑问；周末自测提到作业后面", () => {
  const args = {
    now: at("2026-09-30T19:00"), today: "2026-09-30",
    tasks: [task("习题", "2026-10-01")],
    exams: [{course: course("057274", "静力学与结构力学"), date: "2026-10-09", days: 9}, {course: course("060112", "化工过程计算"), date: "2026-12-22", days: 83}],
    notes: [{course: course("060112", "化工过程计算"), key: "2026-09-22", status: "empty", label: "空壳"}],
    quiz, due: 2, questions: 1,
    weak: [{course: course("057274", "静力学与结构力学"), concepts: [{id: "a", title: "甲"}, {id: "b", title: "乙"}, {id: "c", title: "丙"}, {id: "d", title: "丁"}]}, {course: course("086552", "电工学"), concepts: []}],
  };
  const rows = M.debts(args);
  assert.deepEqual(rows.map(r => r.kind), ["task", "exam", "note", "quiz", "recall", "weak", "question"]);
  assert.deepEqual(rows[0].pill, ["明天截止", "alert"]);
  assert.deepEqual(rows[1].pill, ["考试还有 9 天", "warm"], "两周外的考试不列，两周内三天外是提醒不是警告");
  assert.equal(rows[2].text, "9/22 化工过程计算");
  assert.equal(rows[5].chips.length, 3, "巩固只列前三枚");
  assert.deepEqual(M.debts({...args, now: at("2026-10-02T10:00")}).map(r => r.kind).slice(0, 3), ["task", "quiz", "exam"]);
  assert.deepEqual(M.debts({today: "2026-09-30"}), [], "什么都不欠时是空的，界面写一行字");
});

test("作业：逾期、今天、计划在今天、七天内截止的进来，远的和完成的不进", () => {
  const today = "2026-09-30";
  const tasks = [task("逾期", "2026-09-28"), task("远", "2026-10-20"), task("一周", "2026-10-07"), {...task("排今天", ""), scheduled: today}, {...task("完成", today), done: true}];
  const isToday = (t, d) => t.scheduled === d;
  assert.deepEqual(M.urgentTasks(tasks, {today, isToday}).map(t => t.text), ["逾期", "一周", "排今天"]);
  assert.equal(M.dueLabel(-2), "逾期 2 天");
  assert.equal(M.dueLabel(3), "3 天后截止");
});

test("今天答了几题：只数首次作答，按本地日期", () => {
  const doc = {attempts: [
    {course: "057274", question: "q01", first: true, at: "2026-09-30T08:00:00.000Z"},
    {course: "057274", question: "q01", first: false, at: "2026-09-30T09:00:00.000Z"},
    {course: "057274", question: "q02", first: true, at: "2026-09-26T20:29:16.936Z"},
    {course: "086552", question: "q01", first: true, at: "2026-09-30T10:00:00.000Z"},
  ]};
  assert.equal(M.answeredOn(doc, "2026-09-30", ms => dayKey(ms)), 2);
  assert.equal(M.answeredOn(null, "2026-09-30", ms => dayKey(ms)), 0);
});

test("页头状态行", () => {
  const line = (s) => { const now = at(s); return M.statusLine({now, agenda: TT.todayAgenda(T.slots, now), next: TT.nextClass(T.slots, now), week: TT.weekNumber(T.slots, now)}); };
  assert.equal(line("2026-09-30T12:40"), "9月30日 周三 · 第 3 周 · 3 门课 · 正在上 电工学");
  assert.equal(line("2026-09-30T11:00"), "9月30日 周三 · 第 3 周 · 3 门课，下一节 12:15");
  assert.equal(line("2026-09-30T19:00"), "9月30日 周三 · 第 3 周 · 今天的课上完了 · 下一节 明天 12:15");
  assert.equal(line("2026-10-02T10:00"), "10月2日 周五 · 第 3 周 · 今天没课 · 下一节 周一 10/5 08:15");
  assert.ok(!line("2026-10-02T10:00").includes("留给重要的事"), "口号拿掉");
});

test("「等 agent」一行", () => {
  assert.equal(M.agentLine({}), "");
  assert.equal(M.agentLine({notMapped: 1, quizMissing: true}), "等 agent：1 门课有笔记还没整理进图谱 · 本周自测还没出题");
});

test("状态标签和账本同一套", () => {
  assert.equal(CL.STATUS_LABEL.empty, "空壳");
});
