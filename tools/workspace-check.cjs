"use strict";

const path = require("node:path");
const fs = require("node:fs");
const {spawnSync} = require("node:child_process");
const {testFiles, pluginTestFiles} = require("./test-files");

const SOURCE = path.resolve(__dirname, "..");
const WORKSPACE = path.resolve(SOURCE, "../..");
const PLUGINS = require("./plugins").all;
// Each entry is an intentional current kernel test directory, not a search root.
// Existing tests may still read historical regression data: do not delete it.
const SCOPES = [
  {id: "057274", label: "静力学 v2", dirs: ["互动题组/057274 静力学互动题组/v2/内核/tests"]},
  {id: "086552", label: "电工学 v2", dirs: ["互动题组/086552 电工学互动题组/v2/内核/tests"]},
  {id: "089257", label: "流体力学 v2", dirs: ["互动题组/089257 流体力学互动题组/v2/内核/tests"]},
  {id: "060110", label: "工业实验", dirs: ["互动题组/060110 工业实验互动题组/内核/tests"]},
  {id: "060112", label: "化工过程计算（纯单元）", dirs: ["互动题组/060112 化工过程计算 互动题组/内核/tests"], exclude: ["code.test.cjs"]},
  {id: "060112-runtime", label: "化工过程计算解释器集成（真起 Octave / 可选 MATLAB）", dirs: ["互动题组/060112 化工过程计算 互动题组/内核/tests"], only: ["code.test.cjs"], integration: true},
  {id: "082919", label: "数学分析 I（2026-11-21 从零重建的内核）", dirs: ["互动题组/082919 数学分析I 互动题组/内核/tests"]},
  {id: "082919-museum", label: "数学分析 I 馆藏 020 封存内核与定理台题单（显式选择）",
    dirs: ["项目/历史陈列博物馆/馆藏/082919 数学分析I 互动题组 讲透版 整夹退役/内核/tests"], historical: true,
    commands: [["互动题组/数学阶梯题组内核/tools/theorem-data.test.cjs", "项目/历史陈列博物馆/馆藏/082919 数学分析I 互动题组 讲透版 整夹退役/build/05 导数与中值"]]},
  {id: "097536", label: "热物理", dirs: ["互动题组/097536 化工工程热物理基础 互动题组/内核/tests"]},
  {id: "formula", label: "共用解答与公式工具", dirs: ["互动题组/互动题组公式内核/build/tests"]},
  {id: "052475", label: "数学分析 II（2026-11-21 从零重建的内核）", dirs: ["互动题组/052475 数学分析II 互动题组/内核/tests"]},
  {id: "052475-museum", label: "数学分析 II 馆藏 019 封存内核（显式选择）", dirs: ["项目/历史陈列博物馆/馆藏/052475 数学分析II 互动题组 曲面内核 v0.2 整夹退役/内核/tests"], historical: true},
];

function plan(scope, source = SOURCE, workspace = WORKSPACE) {
  const makePlugin = ids => ({id: ids.length === 1 ? ids[0] : "plugins", label: "插件单元测试", cwd: source,
    script: path.join(source, "tools/test.js"), args: ids.length === 1 ? ["--plugin", ids[0]] : [],
    files: pluginTestFiles(source, [...ids].sort())});
  let groups;
  if (scope === "plugins") groups = [makePlugin(PLUGINS)];
  else if (PLUGINS.includes(scope)) groups = [makePlugin([scope])];
  else if (scope === "all") groups = [makePlugin(PLUGINS), ...SCOPES.filter(s => !s.historical && !s.integration)];
  else {
    const selected = SCOPES.find(s => s.id === scope);
    if (!selected) throw Error("需要明确 --scope；可选 plugins、插件ID、课程代码、formula、all。用 --list 查看。");
    groups = [selected];
  }
  return groups.map(group => {
    if (group.script) {
      if (!group.files.length) throw Error(`${group.id}: 没有测试文件，拒绝退回递归发现`);
      return group;
    }
    const files = group.dirs.flatMap(dir => {
      const found = testFiles(path.join(workspace, dir)).filter(file => {
        const name = path.basename(file);
        return (!group.only || group.only.includes(name)) && !group.exclude?.includes(name);
      });
      if (!found.length) throw Error(`${group.id}: ${dir} 没有测试文件，拒绝退回递归发现`);
      return found;
    });
    const commands = (group.commands || []).map(command => command.map(name => {
      const full = path.join(workspace, name);
      if (!fs.existsSync(full)) throw Error(`${group.id}: 检查脚本或输入不存在：${name}`);
      return full;
    }));
    return {...group, cwd: workspace, files, commands};
  });
}

function main(argv) {
  const allowed = new Set(["--scope", "--list", "--dry-run"]);
  let scope;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!allowed.has(arg)) throw Error(`不识别的参数：${arg}`);
    if (arg === "--scope") {
      if (scope || !argv[i + 1] || argv[i + 1].startsWith("--")) throw Error("--scope 必须且只能指定一个范围");
      scope = argv[++i];
    }
  }
  if (!scope && argv.includes("--list")) {
    console.log("plugins  插件单元测试（可另用具体 l-os-* ID）");
    SCOPES.forEach(s => console.log(`${s.id}  ${s.label}`));
    console.log("all  上述现行单元测试，不含解释器集成、封存内核、题组复算、浏览器或实机验收");
    return 0;
  }
  const groups = plan(scope);
  const inspect = argv.includes("--list") || argv.includes("--dry-run");
  for (const group of groups) {
    console.log(`[范围] ${group.id} · ${group.label} · ${group.files.length} 个单元测试文件${group.commands?.length ? ` + ${group.commands.length} 个护栏脚本` : ""}`);
    if (inspect) {
      group.files.forEach(file => console.log(`  ${path.relative(WORKSPACE, file)}`));
      group.commands?.forEach(command => console.log(`  node ${command.map(file => JSON.stringify(path.relative(WORKSPACE, file))).join(" ")}`));
      continue;
    }
    const started = Date.now();
    const jobs = group.script ? [[group.script, ...group.args]] : [["--test", ...group.files], ...group.commands];
    for (const args of jobs) {
      const result = spawnSync(process.execPath, args, {cwd: group.cwd, stdio: "inherit", windowsHide: true});
      if (result.error) throw result.error;
      if (result.status !== 0) {
        console.log(`[耗时] ${group.id} · ${((Date.now() - started) / 1000).toFixed(2)}s · 失败`);
        return result.status || 1;
      }
    }
    console.log(`[耗时] ${group.id} · ${((Date.now() - started) / 1000).toFixed(2)}s`);
  }
  return 0;
}

if (require.main === module) {
  try { process.exitCode = main(process.argv.slice(2)); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = {plan, main, SCOPES, PLUGINS};
