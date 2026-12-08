"use strict";

const {test} = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {testFiles, pluginTestFiles} = require("../test-files");
const {plan, SCOPES, PLUGINS} = require("../workspace-check.cjs");

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "los-test-scope-"));
  t.after(() => fs.rmSync(root, {recursive: true, force: true}));
  const write = file => {
    fs.mkdirSync(path.dirname(path.join(root, file)), {recursive: true});
    fs.writeFileSync(path.join(root, file), "");
  };
  return {root, write};
}

test("测试发现只读指定目录直接文件，拒绝进入备份与夹具", t => {
  const {root, write} = fixture(t);
  ["tests/current.test.cjs", "tests/another.test.js", "tests/fixture.js",
    "tests/旧版备份/old.test.js", "tests/fixtures/trap.test.cjs", "tmp/trap.test.js"].forEach(write);
  assert.deepEqual(testFiles(path.join(root, "tests")).map(f => path.basename(f)), ["another.test.js", "current.test.cjs"]);
});

test("插件选项不会把其他插件或发布副本也纳入", t => {
  const {root, write} = fixture(t);
  ["source/l-os-code/tests/code.test.js", "source/l-os-focus/tests/focus.test.js",
    "source/tools/tests/tools.test.js", "LearningOS/l-os-code/tests/copy.test.js"].forEach(write);
  const files = pluginTestFiles(path.join(root, "source"), ["l-os-code"]);
  assert.deepEqual(files.map(f => path.basename(f)), ["code.test.js", "tools.test.js"]);
});

test("现行全量只使用登记内核，封存、馆藏和手工备份不自动发现", t => {
  const {root, write} = fixture(t);
  const source = path.join(root, "source");
  PLUGINS.forEach(id => write(`source/${id}/tests/current.test.js`));
  SCOPES.forEach(scope => scope.dirs.forEach(dir => write(`${dir}/${scope.only?.[0] || 'current.test.cjs'}`)));
  SCOPES.forEach(scope => scope.commands?.forEach(([script, input]) => {
    write(script);
    write(`${input}/fixture.js`);
  }));
  ["项目/历史陈列博物馆/old.test.cjs", "互动题组/086552 电工学互动题组/v2/tmp/old.test.cjs",
    "互动题组/086552 电工学互动题组/v2/内核/tests/旧版备份/trap.test.cjs"].forEach(write);
  const groups = plan("all", source, root);
  assert.equal(groups.length, 1 + SCOPES.filter(s => !s.historical && !s.integration).length);
  assert.ok(!groups.some(s => s.id === "052475-museum"));
  assert.ok(!groups.flatMap(g => g.files).some(f => f.endsWith("code.test.cjs")), "解释器集成不混入日常单元检查");
  assert.ok(plan("060112-runtime", source, root)[0].files[0].endsWith("code.test.cjs"), "解释器集成仍可显式运行");
  assert.ok(!groups.some(s => s.id === "082919-museum"));
  const math = plan("082919-museum", source, root)[0];
  assert.ok(math.commands[0][1].endsWith("05 导数与中值"), "题单护栏脚本必须带输入目录");
  assert.ok(groups.flatMap(g => g.files).every(f => !/馆藏|旧版备份|[\\/]tmp[\\/]/.test(path.relative(root, f))));
  assert.equal(plan("052475-museum", source, root).length, 1, "封存内核仍可显式回归");
});

test("范围遗漏、拼错或测试目录为空时失败，不启动空 node --test", t => {
  const {root} = fixture(t);
  assert.throws(() => plan(undefined, root, root), /--scope/);
  assert.throws(() => plan("08655", root, root), /--scope/);
  assert.throws(() => plan("086552", root, root), /没有测试文件/);
  assert.throws(() => plan("plugins", root, root), /没有测试文件/);
});
