"use strict";

/**
 * 离线测试入口。
 *
 * 一些沙箱环境禁止 node --test 的 spawn。这里在一个进程内加载全部
 * node:test 测试文件，仍然使用 Node 内置断言与测试收集器。
 */

const path = require("node:path");
const {pluginTestFiles} = require("./test-files");

const ROOT = path.resolve(__dirname, "..");
const selected = require('./plugins');
// Keep the former alphabetical plugin order; tools tests follow owner tests.
const files = pluginTestFiles(ROOT, [...selected].sort());

if (!files.length) {
  console.error("没有找到测试文件。");
  process.exitCode = 1;
} else if (process.argv.includes("--list")) {
  for (const file of files) console.log(path.relative(ROOT, file));
} else {
  for (const file of files) {
    console.log(`# ${path.relative(ROOT, file)}`);
    require(file);
  }
}
