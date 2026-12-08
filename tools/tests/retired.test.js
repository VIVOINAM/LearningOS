"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const RETIRED = require("../retired.js");

test("退役 ID 覆盖旧前缀、改名与 Study Hub", () => {
  assert.equal(RETIRED.isRetired("codex-study"), true);
  assert.equal(RETIRED.isRetired("background-reader"), true);
  assert.equal(RETIRED.isRetired("l-os-reader"), false);
  assert.equal(RETIRED.isRetired("kanban-sync"), true);
  assert.equal(RETIRED.isRetired("dashboard-canvas"), false);
  assert.equal(RETIRED.isRetired("sidebar-hub"), false);
  assert.equal(RETIRED.legacyOf("l-os-study"), "codex-study");
  assert.equal(RETIRED.legacyOf("l-os-reader"), "background-reader");
});

test("background-reader 的 data.json 搬到 l-os-reader，不覆盖已有的", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "los-retired-"));
  try {
    fs.mkdirSync(path.join(root, "background-reader"));
    fs.writeFileSync(path.join(root, "background-reader", "data.json"), '{"text":"旧文本"}');
    assert.deepEqual(RETIRED.migrateData(root, ["l-os-reader"]), ["l-os-reader"]);
    assert.equal(fs.readFileSync(path.join(root, "l-os-reader", "data.json"), "utf8"), '{"text":"旧文本"}');
    fs.writeFileSync(path.join(root, "l-os-reader", "data.json"), '{"text":"新文本"}');
    assert.deepEqual(RETIRED.migrateData(root, ["l-os-reader"]), [], "新目录已有数据就不动");
    assert.equal(fs.readFileSync(path.join(root, "l-os-reader", "data.json"), "utf8"), '{"text":"新文本"}');
    assert.deepEqual(RETIRED.leftovers(root), ["background-reader"]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
