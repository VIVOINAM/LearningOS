"use strict";
const test = require("node:test"), assert = require("node:assert/strict");
const { lineTarget } = require("../core/target");

test("#L行：一行、一段，两种写法的区间都认", () => {
  assert.deepEqual(lineTarget("#L79"), { from: 79, to: 79 });
  assert.deepEqual(lineTarget("L79"), { from: 79, to: 79 }, "没带 # 也认（subpath 有时已去掉 #）");
  assert.deepEqual(lineTarget("#L12-L20"), { from: 12, to: 20 });
  assert.deepEqual(lineTarget("#L12-20"), { from: 12, to: 20 });
  assert.deepEqual(lineTarget("#l7"), { from: 7, to: 7 }, "大小写都行");
});

test("区间写反了就倒过来；0 行和不是行号的 subpath 不认", () => {
  assert.deepEqual(lineTarget("#L20-L12"), { from: 12, to: 20 });
  assert.equal(lineTarget("#L0"), null);
  assert.equal(lineTarget("#page=3"), null, "PDF 的页码不是行号");
  assert.equal(lineTarget("#第 7 节 牛顿法"), null, "标题不是行号");
  assert.equal(lineTarget("#L12x"), null);
  assert.equal(lineTarget(""), null);
  assert.equal(lineTarget(undefined), null);
});
