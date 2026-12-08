"use strict";

const {test} = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {testFiles, pluginTestFiles} = require("../test-files");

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
