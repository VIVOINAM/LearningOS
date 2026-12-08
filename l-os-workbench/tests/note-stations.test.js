"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const NS = require("../note-stations");

const VAULT = path.resolve(__dirname, "../../..");
const NOTES = "03 知识库/我的课程/2026-27/课堂笔记";
const STATICS = `${NOTES}/057274 静力学与结构力学`;
const PILOT = `${STATICS}/2026-10-28 静力学与结构力学.md`;
const read = (rel) => fs.readFileSync(path.join(VAULT, rel), "utf8");
const steps = (note, key) => note.stations.find((s) => s.key === key).groups.flatMap((g) => g.steps);
const labels = (note, key) => steps(note, key).map((s) => s.label);

test("自查拆问和答：加粗问句、——、答：、问句后直接接答、没写答案", () => {
  assert.deepEqual(NS.splitQA("1. **部分选主元换什么？** 在当前列中选绝对值最大的候选。"), { question: "部分选主元换什么？", answer: "在当前列中选绝对值最大的候选。" });
  assert.deepEqual(NS.splitQA("2. 单轴拉伸有没有剪应力？——横截面无。"), { question: "单轴拉伸有没有剪应力？", answer: "横截面无。" });
  assert.deepEqual(NS.splitQA("1. 例 1 为什么 B 处仍有 $Fb/2$？答：连接允许竖向滑移。"), { question: "例 1 为什么 B 处仍有 $Fb/2$？", answer: "连接允许竖向滑移。" });
  assert.deepEqual(NS.splitQA("4. 若面力改为常数 $p_0$，单合力过哪里？答案：形心。"), { question: "若面力改为常数 $p_0$，单合力过哪里？", answer: "形心。" });
  // 问句后直接答：取最后一个问号；两问连写的一并算问。
  assert.deepEqual(NS.splitQA("1. 例 1 的 BD 为什么不是零杆？B 有向下 F。"), { question: "例 1 的 BD 为什么不是零杆？", answer: "B 有向下 F。" });
  assert.deepEqual(NS.splitQA("1. 把一支力平移后，为什么必须补力偶？哪种移动不需要补？"), { question: "把一支力平移后，为什么必须补力偶？哪种移动不需要补？", answer: "" });
  // 公式里的问号不算。
  assert.deepEqual(NS.splitQA("- `a ? b : c` 是什么写法"), { question: "`a ? b : c` 是什么写法", answer: "" });
  assert.deepEqual(NS.splitQA("1. 遮住 7.1 答案，解释为什么 B 反力为 10 kip。"), { question: "遮住 7.1 答案，解释为什么 B 反力为 10 kip。", answer: "" });
});

test("认站的卡：术语、记号、约定算卡；问句、泛称、一句话、步骤、元信息算说明", () => {
  for (const t of ["整体平衡", "截面内力", "力系搬移（复习）", "一点应力", "体力与面力", "零面力偶假设", "正应力分量约定", "初值记号", "导热（conduzione）"]) assert.ok(NS.isTerm(t), t);
  for (const t of ["为什么要换模型", "单位", "残差小不等于位置准确", "步骤二：列四面体平衡", "第一步", "题目", "整理说明", "板书范围",
    "停课位置", "少一个余弦", "正负号边界", "自编数值自查", "分压的极端检查", "9/30（周三）L06", "研究了哪些分量", "贯穿主线"]) assert.ok(!NS.isTerm(t), t);
});

test("段首加粗：标签、正文和原文分开", () => {
  assert.deepEqual(NS.boldLead("**步骤二：列四面体平衡**。连续应力场中……"), { label: "步骤二：列四面体平衡", rest: "连续应力场中……", original: "" });
  assert.deepEqual(NS.boldLead("**题目：** 等直杆……"), { label: "题目", rest: "等直杆……", original: "" });
  assert.equal(NS.boldLead("**关联参考方向**（convenzione degli utilizzatori）：电流从正端流入").original, "convenzione degli utilizzatori");
  assert.equal(NS.boldLead("没有加粗"), null);
  assert.equal(NS.mathLabel("$$\n\\text{斜面应力：}\\quad\n\\sigma_n=\\frac FA\\cos^2\\theta\n$$"), "斜面应力：");
  assert.equal(NS.mathLabel("$$\nx=1\n$$"), "");
});

test("数值自查：取、若、沿用引出的是已知，其余是要对的结果", () => {
  const v = NS.valuesIn("沿用 $F/A=50\\ \\mathrm{MPa}$，取 $\\theta=30^\\circ$，得 $\\sigma_n=37.5\\ \\mathrm{MPa}$、$\\tau_{ns}=12.5\\sqrt3\\approx21.65\\ \\mathrm{MPa}$。若 $F=20\\ \\mathrm{kN},A=400\\ \\mathrm{mm^2}$，$A_\\theta=800/\\sqrt3\\ \\mathrm{mm^2}$。");
  assert.deepEqual(v.map((x) => [x.lhs, x.given]), [["F/A", true], ["\\theta", true], ["\\sigma_n", false], ["\\tau_{ns}", false], ["F", true], ["A", true], ["A_\\theta", false]]);
  assert.equal(v[2].rhs, "37.5\\ \\mathrm{MPa}");
});

test("上一篇、下一篇：别名或「上一篇：」后面的链接", () => {
  assert.deepEqual(NS.neighbours("[[课程|课程主页]] · [[2026-10-27 静力学与结构力学|上一篇]] · [[x.pdf|板书]]"), { prev: "2026-10-27 静力学与结构力学", next: "" });
  assert.deepEqual(NS.neighbours("下一篇：[[2026-10-26 电工学|L12]] · 上一篇：[[2026-10-19 电工学|L10]]"), { prev: "2026-10-19 电工学", next: "2026-10-26 电工学" });
});

const SAMPLE = [
  "---", "type: class-note", "summary: 一句摘要。", "cssclasses: [class-note, note-marks]", "---", // 0-4
  "# 示例课 · 10 月 1 日", "", "[[课程|课程主页]] · [[2026-09-30 示例课|上一篇]]", "",                    // 5-8
  "## 课前衔接与导入", "", "### 本次范围", "", "**板书范围**：第 1–2 页。", "",                            // 9-14
  "## 课堂核心笔记", "", "### 从质点到刚体（板书第 1 页）", "",                                         // 15-18
  "**刚体**：距离不变的质点系。", "", "**单位**：1 N/mm² = 1 MPa。", "",                                // 19-22
  "### 推导（板书第 2 页）", "", "**研究对象**：取微元。", "",                                           // 23-26
  "![微元](_assets/a.svg)  ", "图 1｜微元图。", "", "**读图**：斜面为 ABC。", "",                        // 27-31
  "**步骤一：列平衡**。", "", "$$", "\\text{平衡：}\\quad F=0.", "$$", "", "同理 $G=0$。", "",           // 32-39
  "**步骤二：取极限**。", "", "$$", "\\text{极限：}\\quad t=Tn.", "$$", "",                              // 40-45
  "**正负号边界**：切向反向时剪应力变号。", "",                                                          // 46-47
  "### 例 1 · 拉杆", "", "**题目**：求 N。", "", "<!-- 对照主图: 图 2 -->", "",                         // 48-53
  "![例 1 原图](_assets/b.svg)", "图 2｜原图。", "", "**步骤一：截段**。$N=F$。", "",                    // 54-58
  "**自编数值自查**：取 $F=2\\ \\mathrm{kN}$，则 $N=2\\ \\mathrm{kN}$。", "",                             // 59-60
  "## 课后巩固与总结", "", "### 易错点与知识迁移", "",                                                    // 61-64
  "**搬力不搬矩**：要补力偶。", "", "**向前迁移**：下次学主应力。", "",                                  // 65-68
  "### 自查与答案", "", "1. 平衡要几个条件？——两个。", "2. 为什么补力偶？", "",                           // 69-73
  "### 参考与引用来源", "", "**[1] 教师板书**：第 1–2 页。", "", "**[2] 讲义**：p.3。", "",               // 74-79
].join("\n");

test("小样例：六站各取各的，图挂在它前面那一步上，覆盖不漏不重", () => {
  const note = NS.parseNote(SAMPLE, { path: "03 知识库/我的课程/2026-27/课堂笔记/000001 示例课/2026-10-01 示例课.md" });
  assert.equal(note.meta.date, "2026-10-01");
  assert.equal(note.meta.noteMarks, true);
  assert.equal(note.links.prev, "2026-09-30 示例课");
  assert.deepEqual(labels(note, "link"), ["本课摘要", "入口", "板书范围"]);
  assert.equal(steps(note, "link")[0].fromFrontmatter, true);
  assert.deepEqual(labels(note, "know"), ["刚体", "单位"]);
  assert.deepEqual(steps(note, "know").map((s) => s.kind), ["reveal", "read"]);
  assert.deepEqual(labels(note, "derive"), ["研究对象", "步骤一：列平衡", "步骤二：取极限"]);
  const [object, one] = steps(note, "derive");
  // 图连同图注、读图归「研究对象」：揭开这一步才换上图 1。
  assert.deepEqual(object.ranges, [[25, 25], [27, 28], [30, 30]]);
  assert.deepEqual(object.figures.map((f) => [f.number, f.link, f.read]), [[1, "_assets/a.svg", "**读图**：斜面为 ABC。"]]);
  // 式子后面的「同理……」是这一步的续句。
  assert.deepEqual(one.ranges, [[32, 32], [34, 36], [38, 38]]);
  assert.deepEqual(one.cues, ["平衡："]);
  assert.equal(one.page, "p.2");
  assert.equal(one.pageFrom, "板书");
  assert.equal(one.pageRef, 1);
  const example = note.stations.find((s) => s.key === "example").groups[0];
  assert.equal(example.title, "例 1 · 拉杆");
  assert.equal(example.mode, "demo");
  assert.deepEqual(example.steps.map((s) => [s.label, s.kind]), [["题目", "read"], ["步骤一：截段", "reveal"], ["自编数值自查", "check"]]);
  // 注释行不算内容；题图挂在题面上。
  assert.deepEqual(example.steps[0].ranges, [[50, 50], [54, 55]]);
  assert.deepEqual(example.steps[2].values.map((v) => [v.lhs, v.given]), [["F", true], ["N", false]]);
  // 正负号边界从推导节挪到辨站，排在易错节后面；向前迁移归收。
  assert.deepEqual(labels(note, "discern"), ["搬力不搬矩", "正负号边界"]);
  const close = steps(note, "close");
  assert.deepEqual(close.map((s) => s.role), ["question", "question", "next", "refs"]);
  assert.deepEqual([close[0].question, close[0].answer, close[0].kind], ["平衡要几个条件？", "两个。", "reveal"]);
  assert.equal(close[1].kind, "ask");
  assert.deepEqual(close[3].ranges, [[76, 76], [78, 78]]);
  assert.deepEqual(note.refs.map((r) => [r.n, r.label]), [[1, "教师板书"], [2, "讲义"]]);
  assert.deepEqual(note.coverage.missing, []);
  assert.deepEqual(note.coverage.double, []);
});

test("覆盖检查：哪一步丢了，就报它的行号", () => {
  const note = NS.parseNote(SAMPLE);
  const derive = note.stations.find((s) => s.key === "derive");
  derive.groups[0].steps.splice(1, 1);
  const { missing } = NS.coverage(note, SAMPLE);
  assert.deepEqual(missing.map((m) => [m.start, m.end]), [[32, 32], [34, 36], [38, 38]]);
  assert.match(missing[0].text, /步骤一/);
});

test("自查答案另写在后面：按号配回各问", () => {
  const md = [
    "## 课后巩固与总结", "", "### 自测（答案附后）", "",
    "1. 平衡吗？", "2. 能化成单力吗？", "", "**答案：**", "", "①不能平衡。", "", "②不能。", "",
    "### 自测与答案", "", "1. 源电流减半会怎样？", "", "**答案 1**：同比例变化。",
  ].join("\n");
  const close = steps(NS.parseNote(md), "close");
  assert.deepEqual(close.map((s) => [s.role, s.question ?? s.label, s.answer ?? ""]), [
    ["question", "平衡吗？", "不能平衡。"], ["question", "能化成单力吗？", "不能。"], ["answers", "答案", ""],
    ["question", "源电流减半会怎样？", "同比例变化。"],
  ]);
  // 答案段归它那一问：一问占两处行。
  assert.deepEqual(close[0].ranges, [[4, 4], [9, 9]]);
  assert.deepEqual(close[3].ranges, [[15, 15], [17, 17]]);
});

// ---- 库里的真笔记 --------------------------------------------------------------

test("试点 10-28：逐站和设计稿一致", (t) => {
  if (!fs.existsSync(path.join(VAULT, PILOT))) return t.skip("需要本地学习库课堂笔记");
  const previous = ["2026-10-27", "2026-10-26"].map((d) => `${STATICS}/${d} 静力学与结构力学.md`).map((p) => ({ path: p, text: read(p) }));
  const note = NS.parseNote(read(PILOT), { path: PILOT, previous });
  assert.equal(note.links.prev, "2026-10-27 静力学与结构力学");

  // 接上：回忆 10-27 的「单合力的条件」和 10-26 自查第 4 问；日期核实、板书范围、整理说明；篇首的摘要和入口行。
  const link = note.stations[0];
  assert.deepEqual(link.groups.map((g) => g.kind), ["head", "recall", "meta", "twoWays"]);
  const [r1, r2] = link.groups[1].steps;
  assert.deepEqual([r1.label, r1.from.date, r1.from.heading], ["单合力的条件", "2026-10-27", "从主矢主矩回到具体研究对象"]);
  assert.match(r1.answer, /==主矢为零还不够/);
  assert.deepEqual([r2.from.date, r2.from.heading, r2.from.number], ["2026-10-26", "自查与知识迁移", 4]);
  assert.match(r2.question, /^若面力改为常数/);
  assert.match(r2.answer, /^形心/);
  assert.deepEqual(link.groups[2].steps.map((s) => s.label), ["日期核实", "板书范围", "整理说明"]);
  assert.deepEqual(link.groups[2].steps[1].cites, [1]);
  assert.deepEqual(link.groups[0].steps.map((s) => s.role), ["links", "summary"]);
  // 设计稿没放「图文联动」；它讲的是图的读法，归接上。
  assert.deepEqual(link.groups[3].steps.map((s) => s.label), ["图文联动"]);

  // 认：设计稿的 11 段加粗标签，原文顺序；「为什么要换模型」「单位」是说明，不遮。
  assert.deepEqual(labels(note, "know"), ["整体平衡", "截面内力", "力系搬移（复习）", "一点应力", "为什么要换模型", "体力与面力", "单位",
    "切割与反作用", "零面力偶假设", "三个坐标面", "正应力分量约定"]);
  assert.deepEqual(steps(note, "know").filter((s) => s.kind === "read").map((s) => s.label), ["为什么要换模型", "单位"]);

  // 推：矩阵记法，柯西四面体整节；步骤二遮住时露「微元力平衡（主导项）：」；图 10 归研究对象。
  const derive = note.stations[2];
  assert.deepEqual(derive.groups.map((g) => [g.title, g.page, g.pageRef]), [["一点的应力向量及三个坐标面", "p.4–6", 1], ["柯西四面体：从三张面确定任意一张面", "p.6–8", 1]]);
  assert.deepEqual(labels(note, "derive"), ["矩阵记法（自编整理）", "研究对象", "步骤一：用同一体积求面积投影", "步骤二：列四面体平衡",
    "步骤三：除以面积再取极限", "物理意义", "回验例 3（自编）", "停课位置"]);
  const cauchy = derive.groups[1].steps;
  assert.deepEqual([cauchy[2].start + 1, cauchy[2].end + 1, cauchy[2].cues], [220, 227, ["微元力平衡（主导项）："]]);
  assert.deepEqual(cauchy.map((s) => s.figures.map((f) => f.number)), [[10], [], [], [], [], [], []]);
  assert.equal(cauchy[6].kind, "read");
  // 矩阵记法：段落、矩阵、「不要机械照抄」一起是一步。
  assert.deepEqual(derive.groups[0].steps[0].ranges.map(([a, b]) => [a + 1, b + 1]), [[186, 186], [188, 196], [198, 198]]);

  // 例：三道题，示范 → 遮步骤 → 只给题面；图 7、8、9 各归题面、步骤二、步骤三；正负号边界不在这里。
  const examples = note.stations[3].groups;
  assert.deepEqual(examples.map((g) => [g.title, g.mode]), [["例 1 · 轴向拉伸：平均值何时代表局部值", "demo"], ["例 2 · 销钉单剪与双剪：数的是剪切面", "mask"], ["例 3 · 拉杆斜截面：力和面积必须一起投影", "solo"]]);
  const e3 = examples[2].steps;
  assert.deepEqual(e3.map((s) => s.label), ["题目", "思路", "步骤一：投影面积与合力", "步骤二：先处理力系搬移（自编衔接）", "步骤三：分解合力，再除以斜面面积", "结果与极限检查", "自编数值自查"]);
  assert.deepEqual(e3.map((s) => s.figures.map((f) => f.number)), [[7], [], [], [8], [9], [], []]);
  assert.deepEqual(e3[4].cues, ["合力分解：", "斜面应力："]);
  assert.equal(e3[6].kind, "check");
  // 设计稿的数值自查：先对 σn、τns，第二组挖空 A_θ、法向力、切向力。
  assert.deepEqual(e3[6].values.filter((v) => !v.given).map((v) => v.lhs), ["\\sigma_n", "\\tau_{ns}", "A_\\theta", "法向力", "切向力"]);
  assert.equal(examples.flatMap((g) => g.steps).filter((s) => s.kind === "check").length, 3);

  // 辨：五条易错，例 3 的正负号边界，国内讲义｜国外教材两种讲法并排。
  const discern = note.stations[4].groups;
  assert.deepEqual(labels(note, "discern"), ["把 F/A 当万能局部应力", "搬力不搬矩", "少一个余弦", "双剪平均分配无条件使用", "整体平衡误读为应力为零", "正负号边界", "国内步骤与国外物理直觉如何结合"]);
  assert.equal(discern[1].title, "例 3 · 拉杆斜截面：力和面积必须一起投影");
  assert.deepEqual(discern[2].steps[0].ranges.map(([a, b]) => [a + 1, b + 1]), [[42, 42], [44, 44]]);

  // 收：两句结论，解题通法，自查五问（都带答案），向前迁移，参考与引用来源。
  const close = note.stations[5];
  assert.deepEqual(close.groups.map((g) => g.title), ["结论", "解题通法：从对象到局部量", "自查与答案", "易错点与知识迁移", "参考与引用来源"]);
  assert.deepEqual(close.groups[0].steps[0].refs.map((r) => r.station), ["know", "derive"]);
  assert.match(close.groups[0].steps[0].refs[0].text, /^力系等效保证合力与合矩相同/);
  assert.deepEqual(close.groups[2].steps.map((s) => Boolean(s.answer)), [true, true, true, true, true]);
  assert.deepEqual(labels(note, "close").slice(-2), ["向前迁移", "参考与引用来源"]);
  assert.deepEqual(close.groups[4].steps[0].cites, [1, 2, 3]);

  assert.deepEqual(note.coverage.missing, []);
  assert.deepEqual(note.coverage.double, []);
  assert.equal(NS.readiness(note).all, true);
});

test("全部课堂笔记：每一行内容都落进某一站的某一步，没有一行被两步占着", (t) => {
  const root = path.join(VAULT, NOTES);
  if (!fs.existsSync(root)) return t.skip("需要本地学习库课堂笔记");
  const files = [];
  for (const course of fs.readdirSync(root, { withFileTypes: true })) {
    if (!course.isDirectory()) continue;
    for (const f of fs.readdirSync(path.join(root, course.name))) if (f.endsWith(".md")) files.push(`${NOTES}/${course.name}/${f}`);
  }
  assert.ok(files.length >= 61, `只找到 ${files.length} 篇`);
  for (const file of files) {
    const note = NS.parseNote(read(file), { path: file });
    assert.deepEqual(note.coverage.missing, [], file);
    assert.deepEqual(note.coverage.double, [], file);
    for (const st of note.stations) for (const g of st.groups) for (const s of g.steps) assert.ok(s.label || s.role === "conclusions", `${file} 第 ${s.start + 1} 行没有标签`);
  }
});
