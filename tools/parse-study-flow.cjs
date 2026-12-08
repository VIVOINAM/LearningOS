"use strict";
/** 批量派生叙事课；从不写课堂笔记、编排或学习记录。 */
const fs = require("node:fs"), path = require("node:path");
const SP = require("../l-os-workbench/study-flow-parser");
const VAULT = path.resolve(__dirname, "../.."), WORKSPACE = path.dirname(VAULT);
const NOTES = "03 知识库/我的课程/2026-27/课堂笔记";
function argsOf(args) {
  const opts = {all: false, note: "", out: path.join(WORKSPACE, "workbench-checks/study-flow-parser"), template: false};
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--all") opts.all = true;
    else if (a === "--template") opts.template = true;
    else if (["--note", "--out"].includes(a)) {
      if (!args[i + 1] || args[i + 1].startsWith("--")) throw Error(`${a} 缺少参数`);
      opts[a.slice(2)] = args[++i];
    } else throw Error(`未知参数：${a}`);
  }
  if (opts.all === !!opts.note) throw Error('请选择 --all 或 --note "日期 课程" 其中一个');
  opts.out = path.resolve(opts.out);
  const relative = path.relative(WORKSPACE, opts.out);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative) || !/^(?:workbench-checks|tmp)(?:[\\/]|$)/.test(relative)) throw Error("--out 必须在本工作区的 workbench-checks/ 或 tmp/ 内，避免覆盖笔记或记录");
  return opts;
}
function filesOf() {
  const root = path.join(VAULT, NOTES), files = [];
  for (const course of fs.readdirSync(root, {withFileTypes: true}).filter(x => x.isDirectory())) {
    for (const name of fs.readdirSync(path.join(root, course.name)).filter(x => x.endsWith(".md")).sort()) files.push(`${NOTES}/${course.name}/${name}`);
  }
  return files.sort();
}
function parseBatch(opts) {
  const files = filesOf(), terms = opts.note.normalize("NFC").split(/\s+/).filter(Boolean);
  const chosen = opts.all ? files : files.filter(f => terms.every(t => f.normalize("NFC").includes(t)));
  if (!chosen.length) throw Error(`没有找到课堂笔记：${opts.note}`);
  if (!opts.all && chosen.length !== 1) throw Error(`匹配到 ${chosen.length} 篇，请补全 --note：\n${chosen.join("\n")}`);
  const result = {version: SP.VERSION, sourceRoot: NOTES, notes: [], errors: []};
  for (const source of chosen) {
    try {
      const siblings = files.filter(f => path.posix.dirname(f) === path.posix.dirname(source)), at = siblings.indexOf(source);
      const previous = siblings.slice(Math.max(0, at - 2), at).reverse().map(p => ({path: p, text: fs.readFileSync(path.join(VAULT, p), "utf8")}));
      const configPath = SP.planPath(source), configFile = path.join(VAULT, configPath);
      const config = fs.existsSync(configFile) ? fs.readFileSync(configFile, "utf8") : null;
      const parsed = SP.parseStudyFlow(fs.readFileSync(path.join(VAULT, source), "utf8"), {path: source, previous, config});
      const lesson = SP.toLesson(parsed), relative = path.posix.relative(NOTES, source).replace(/\.md$/, ".lesson.json");
      const target = path.join(opts.out, "lessons", relative);
      fs.mkdirSync(path.dirname(target), {recursive: true});
      fs.writeFileSync(target, JSON.stringify(lesson, null, 2) + "\n", "utf8");
      result.notes.push({path: source, output: `lessons/${relative}`, config: config ? configPath : null, source: parsed.source, stats: parsed.stats, diagnostics: parsed.diagnostics});
      if (opts.template) {
        const template = {version: SP.VERSION, source, sourceHash: parsed.source.hash, mode: "learn", ...(config ? SP.parseConfig(config, {path: source}) : {}), acts: lesson.acts.filter(a => a.kind === "core" && a.anchor).map(a => ({anchor: a.anchor, title: a.title, ...(a.intro ? {intro: a.intro} : {}), ...(a.summary ? {summary: a.summary} : {})}))};
        const file = path.join(opts.out, "templates", path.posix.relative(SP.PLAN_ROOT, configPath));
        fs.mkdirSync(path.dirname(file), {recursive: true});
        fs.writeFileSync(file, JSON.stringify(template, null, 2) + "\n", "utf8");
      }
    } catch (error) { result.errors.push({path: source, message: error.message}); }
  }
  result.totals = {notes: result.notes.length, errors: result.errors.length, steps: result.notes.reduce((n, x) => n + x.stats.steps, 0), coreActs: result.notes.reduce((n, x) => n + x.stats.coreActs, 0), warnings: result.notes.reduce((n, x) => n + x.stats.warnings, 0)};
  fs.mkdirSync(opts.out, {recursive: true});
  fs.writeFileSync(path.join(opts.out, "manifest.json"), JSON.stringify(result, null, 2) + "\n", "utf8");
  return result;
}
if (require.main === module) {
  try {
    const opts = argsOf(process.argv.slice(2)), result = parseBatch(opts);
    console.log(JSON.stringify({output: opts.out, ...result.totals}, null, 2));
    for (const error of result.errors) console.error(`${error.path}：${error.message}`);
    if (result.errors.length) process.exitCode = 1;
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = {argsOf, filesOf, parseBatch};
