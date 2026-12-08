"use strict";
const test = require("node:test"), assert = require("node:assert/strict");
const fs = require("node:fs"), path = require("node:path");
const SP = require("../study-flow-parser"), SF = require("../study-flow"), NS = require("../note-stations"), SM = require("../study-model"), SS = require("../study-store");
const CLI = require("../../tools/parse-study-flow.cjs");
const VAULT = path.resolve(__dirname, "../../.."), FILE = "03 知识库/我的课程/2026-27/课堂笔记/测试/2026-01-01 测试.md";
const parse = (text, config) => SP.parseStudyFlow(text, {path: FILE, config});
const core = p => p.flow.acts.filter(a => a.kind === "core");
const TEXT = `# 课堂

## 课前衔接与导入

先认系统的边界。

## 课堂核心笔记

### 质量衡算

**系统**：先指定研究对象。

#### 储存量

**步骤一：列方程**

$$
\\frac{dm}{dt}=\\dot m_1-\\dot m_2
$$

![原场景](diagram.svg)

#### 易错：稳态条件

稳态还需要明确边界。

### 能量衡算

**能量**：先指定能量的传递方式。

## 课后巩固与总结

==先定边界，再列方程。==
`;

test("旧式编号成为幕边界，公式代码引用内部的伪标题不参与推断", () => {
  const text = "# 旧笔记\n\n**一、质量**\n\n保留质量公式。\n\n$$\n# 公式内部\n1. 不是标题\n$$\n\n**二、能量**\n\n保留能量说明。\n\n```matlab\n## 代码内部\n**三、伪标题**\n```\n\n> **四、引文内部**\n";
  const p = parse(text);
  assert.deepEqual(core(p).map(a => a.title), ["一、质量", "二、能量"]);
  assert.equal(SP.outlineOf(text).headings.filter(h => h.virtual).length, 2);
  assert.deepEqual(p.note.coverage.missing, []);
  assert.match(JSON.stringify(SP.toLesson(p)), /代码内部/);
  assert.match(JSON.stringify(SP.toLesson(p)), /公式内部/);
  assert.equal(core(parse("# 单篇\n\n一、一个编号\n\n可能只是正文。\n")).length, 1);
  assert.deepEqual(core(parse("# 旧编号\n\n1. 质量\n\n系统里的质量。\n\n2. 能量\n\n系统里的能量。\n")).map(a => a.title), ["1. 质量", "2. 能量"]);
});

test("首次学习直接讲概念、推导、例题；原路线和记录 id 保持不变，核心里的易错不挪到终幕", () => {
  const n = NS.parseNote(TEXT, {path: FILE}), r = SM.buildRoute(n), before = JSON.stringify(r.steps);
  const p = SP.compileNarrative(n, r, {text: TEXT});
  assert.equal(JSON.stringify(r.steps), before);
  assert.deepEqual(p.narrativeRoute.steps.map(s => s.id), r.steps.map(s => s.id));
  for (const s of p.narrativeRoute.steps) {
    const original = r.byId.get(s.id);
    assert.strictEqual(s.raw, original.raw);
    assert.strictEqual(s.parts, original.parts);
    if (original.act === "reveal" && !["question", "recall", "pitfall"].includes(s.raw.role)) assert.equal(s.act, "read");
    if (["check", "ask"].includes(original.act)) assert.equal(s.act, original.act);
  }
  assert.ok(core(p).some(a => a.items.some(it => it.step.group.title.includes("易错"))));
  assert.deepEqual(parse(TEXT, {version: 1, mode: "original"}).narrativeRoute.steps.map(s => s.act), r.steps.map(s => s.act));
});

test("长的旧式大节沿下级标题分幕，公式和步骤不拆断", () => {
  const parts = Array.from({length: 3}, (_, c) => `#### 主题 ${c + 1}\n\n` + Array.from({length: 12}, (_, i) => `**概念 ${c}-${i}**：说明本步含义。\n\n`).join(""));
  const text = "# 长课\n\n## 课堂核心笔记\n\n### 讲义总章\n\n" + parts.join("\n");
  const p = parse(text), old = SF.buildFlow(p.route);
  assert.equal(Math.max(...old.acts.map(a => a.items.length)), 36);
  assert.deepEqual(core(p).map(a => a.items.length), [12, 12, 12]);
  assert.ok(p.diagnostics.some(d => d.code === "SPLIT_LONG_SECTION"));
});

test("按篇编排补学习问题、边界、引入、小结和展示策略，并可序列化导出", () => {
  const config = {version: 1, source: FILE, sourceHash: SP.sourceHash(TEXT), question: "系统的质量如何随时间改变？", acts: [{anchor: {heading: "储存量"}, title: "从边界到储存量", intro: "先看流入和流出，再看系统内的变化。", summary: "变化率来自流入减流出。"}], steps: [{anchor: {heading: "储存量", label: "步骤一：列方程"}, mode: "reveal"}]};
  const p = parse(TEXT, config), a = core(p).find(a => a.title === "从边界到储存量");
  assert.ok(a);
  assert.equal(p.flow.question.text, config.question);
  assert.equal(a.intro, config.acts[0].intro); assert.equal(a.summary, config.acts[0].summary);
  assert.equal(a.items.find(it => it.step.parts.head === "步骤一：列方程").step.act, "reveal");
  const exported = JSON.parse(JSON.stringify(SP.toLesson(p)));
  assert.equal(exported.source.path, FILE);
  assert.ok(exported.acts.flatMap(a => a.steps).some(s => s.figures.length));
  assert.ok(exported.acts.flatMap(a => a.steps).some(s => s.originalMarkdown.includes("dm")));
  assert.ok(parse(TEXT + "\n", config).diagnostics.some(d => d.code === "SOURCE_CHANGED"));
});

test("错误编排必须报错，重复标题必须明确 occurrence", () => {
  const twice = "# 重名\n\n## 定义\n\n甲。\n\n## 定义\n\n乙。\n";
  assert.throws(() => parse(TEXT, {version: 1, qustion: "拼错字段"}), /不支持字段/);
  assert.throws(() => parse(TEXT, '{"version":'), /JSON 无效/);
  assert.equal(SP.parseConfig('\uFEFF{"version":1}').version, 1);
  assert.throws(() => parse(TEXT, {version: 1, acts: [{anchor: {heading: "不存在"}}]}), /锚点失效/);
  assert.throws(() => parse(twice, {version: 1, acts: [{anchor: {heading: "定义"}}]}), /不唯一/);
  assert.equal(core(parse(twice, {version: 1, acts: [{anchor: {heading: "定义", occurrence: 2}, title: "第二个定义"}]}))[1].title, "第二个定义");
  assert.throws(() => CLI.argsOf(["--all", "--out", path.resolve(VAULT, "../..")]), /避免覆盖/);
  assert.throws(() => CLI.argsOf(["--all", "--note", "测试"]), /其中一个/);
});

test("全部真实课堂笔记：无漏步重步、原始步骤和附件逐项保留、导出编排可回读", (t) => {
  if (!fs.existsSync(path.join(VAULT, path.posix.dirname(path.posix.dirname(FILE))))) {
    t.skip("需要本地学习库课堂笔记");
    return;
  }
  let count = 0;
  for (const file of CLI.filesOf()) {
    const text = fs.readFileSync(path.join(VAULT, file), "utf8"), p = SP.parseStudyFlow(text, {path: file});
    assert.deepEqual(p.note.coverage.missing, [], file); assert.deepEqual(p.note.coverage.double, [], file);
    const all = [...p.flow.items.map(it => it.step), ...p.flow.materials];
    assert.deepEqual(all.map(s => s.id).sort(), p.route.steps.map(s => s.id).sort(), file);
    for (const s of all) { assert.strictEqual(s.raw, p.route.byId.get(s.id).raw, file); assert.strictEqual(s.figures, p.route.byId.get(s.id).figures, file); }
    for (const a of p.flow.acts) {
      const positions = a.items.map(it => it.step.raw.start).filter(x => x >= 0);
      assert.deepEqual(positions, positions.slice().sort((a, b) => a - b), file);
    }
    const template = {version: 1, acts: core(p).filter(a => a.anchor).map(a => ({anchor: a.anchor, title: a.title}))};
    const roundtrip = SP.parseStudyFlow(text, {path: file, config: template});
    assert.deepEqual(core(roundtrip).map(a => [a.title, a.items.map(it => it.id)]), core(p).map(a => [a.title, a.items.map(it => it.id)]), file);
    assert.doesNotThrow(() => JSON.stringify(SP.toLesson(p)), file);
    count++;
  }
  assert.ok(count >= 61, `只覆盖 ${count} 篇`);
});

test("工作台仅叙事页读取编排，编排增删改触发刷新，复习路线不受影响", async () => {
  const noteFile = {path: FILE, basename: "2026-01-01 测试", stat: {mtime: 1}, content: TEXT}, planFile = {path: SP.planPath(FILE), stat: {mtime: 2}, content: JSON.stringify({version: 1, question: "本课主问题"})};
  const files = new Map([[FILE, noteFile]]);
  const plugin = {data: {}, app: {vault: {getMarkdownFiles: () => [noteFile], getAbstractFileByPath: p => files.get(p), read: async f => f.content}}};
  const entry = {path: FILE, file: noteFile}, courses = [{notes: [entry]}];
  const ordinary = SS.revision(plugin, FILE), absent = SS.revision(plugin, FILE, {narrative: true});
  files.set(planFile.path, planFile);
  const data = await SS.loadNote(plugin, courses, entry, {narrative: true});
  assert.equal(data.flow.question.text, "本课主问题");
  assert.equal((await SS.loadNote(plugin, courses, entry)).flow, undefined);
  assert.equal(SS.revision(plugin, FILE), ordinary);
  assert.notEqual(SS.revision(plugin, FILE, {narrative: true}), absent);
  const present = SS.revision(plugin, FILE, {narrative: true}); planFile.stat.mtime++;
  assert.notEqual(SS.revision(plugin, FILE, {narrative: true}), present);
  planFile.content = "{bad";
  await assert.rejects(SS.loadNote(plugin, courses, entry, {narrative: true}), /JSON 无效/);
  assert.equal((await SS.loadNote(plugin, courses, entry)).flow, undefined);
});

test("层二沙盘指令解析：支持笔记小节内联注释与伴生 JSON widget，且遵循优先级", () => {
  const mdWithDirective = TEXT.replace(
    "### 能量衡算\n",
    "### 能量衡算\n\n<!-- 研读沙盘: oblique-projection F_kN=30 A_mm2=600 theta=45 -->\n"
  );
  const pComment = parse(mdWithDirective);
  assert.deepEqual(pComment.note.coverage.missing, [], "内联沙盘注释不应破坏笔记覆盖率检查");
  const lastCore = core(pComment).at(-1);
  assert.equal(lastCore.widget?.type, "oblique-projection");
  assert.equal(lastCore.widget?.source, "comment");
  assert.equal(lastCore.widget?.params.F_kN, 30);
  assert.equal(lastCore.widget?.params.A_mm2, 600);
  assert.equal(lastCore.widget?.params.theta, 45);

  // 伴生 JSON 显式声明的 widget 优先级高于内联注释与自动嗅探
  const cfg = {
    version: 1,
    acts: [
      {
        anchor: {heading: lastCore.anchor.heading},
        widget: {type: "beam-section-sweeper", params: {L_m: 6, q_kNm: 12, x_m: 3}},
      },
    ],
  };
  const pConfig = parse(mdWithDirective, cfg);
  const overridden = core(pConfig).at(-1);
  assert.equal(overridden.widget?.type, "beam-section-sweeper");
  assert.equal(overridden.widget?.source, "config");
  assert.equal(overridden.widget?.params.L_m, 6);
  assert.equal(SP.toLesson(pConfig).acts.find(a => a.key === overridden.key).widget.type, "beam-section-sweeper");

  assert.throws(
    () => parse(TEXT, {version: 1, acts: [{anchor: {heading: "储存量"}, widget: {type: "unknown-widget"}}]}),
    /不支持沙盘类型/
  );
});
