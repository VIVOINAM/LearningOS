"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const S = require("../core/scripts");

test("只读取朗读正文，不念元数据、来源链接与说明", () => {
  const md = "---\ntype: listening-script\n---\n# 说明\n<!-- narration:start -->\n## 第一节。\n正文。\n<!-- narration:end -->\nhttps://example.com";
  assert.equal(S.narration(md), "第一节。\n正文。");
  assert.equal(S.narration(md.replace(/\n/g, "\r\n")), "第一节。\n正文。");
});
test("缺少标记、重复标记与空稿拒绝加载", () => {
  for (const text of ["正文", "<!-- narration:start --><!-- narration:end -->", "<!-- narration:start -->正文<!-- narration:start --><!-- narration:end -->", "<!-- narration:end -->正文<!-- narration:start -->"]) {
    assert.throws(() => S.narration(text));
  }
});
test("只认讲稿目录下的 Markdown", () => {
  assert.equal(S.isScript("03 知识库/语音讲稿/057274 静力学与结构力学/第一集.md"), true);
  assert.equal(S.isScript("03 知识库/课堂笔记.md"), false);
  assert.equal(S.isScript("03 知识库/语音讲稿/a.png"), false);
});
test("课程从文件夹名取，排序按课程再按编号（2 在 10 前），其他排最后", () => {
  const f = p => ({ path: S.SCRIPT_FOLDER + p, parts: 3 });
  assert.deepEqual(S.courseOf(f("057274 静力学与结构力学/静力学 01.md").path), { key: "057274 静力学与结构力学", code: "057274", name: "静力学与结构力学" });
  assert.equal(S.courseOf(f("散篇.md").path).name, "其他");
  const list = [f("散篇.md"), f("086552 电工学/电工 1.md"), f("057274 静力学/静力学 10.md"), f("057274 静力学/静力学 2.md")].sort(S.compareScripts);
  assert.deepEqual(list.map(s => s.path.slice(S.SCRIPT_FOLDER.length)), ["057274 静力学/静力学 2.md", "057274 静力学/静力学 10.md", "086552 电工学/电工 1.md", "散篇.md"]);
});
test("下一篇不跨课：这门课最后一篇之后是 null", () => {
  const f = p => ({ path: S.SCRIPT_FOLDER + p, parts: 3 });
  const list = [f("057274 静力学/静力学 1.md"), f("057274 静力学/静力学 2.md"), f("086552 电工学/电工 1.md")];
  assert.equal(S.nextScript(list, list[0].path).path, list[1].path);
  assert.equal(S.nextScript(list, list[1].path), null);
});
test("下一篇跳过读不了的稿，最后一篇之后没有下一篇", () => {
  const list = [{ path: "a", parts: 3 }, { path: "b", parts: 0, error: "缺标记" }, { path: "c", parts: 5 }];
  assert.equal(S.nextScript(list, "a").path, "c");
  assert.equal(S.nextScript(list, "c"), null);
  assert.equal(S.nextScript(list, "不存在"), null);
});
test("库里那篇真的讲稿能读出正文，不念参考资料", () => {
  const dir = path.resolve(__dirname, "../../../", S.SCRIPT_FOLDER);
  if (!fs.existsSync(dir)) return;
  const files = fs.readdirSync(dir, { recursive: true }).filter(n => n.endsWith(".md"));
  assert.ok(files.length >= 1);
  for (const name of files) {
    const body = S.narration(fs.readFileSync(path.join(dir, name), "utf8"));
    assert.ok(body.length > 200, name);
    assert.doesNotMatch(body, /narration:|https?:\/\/|\[\[|^#/m, `${name} 正文里混进了标记、链接或标题井号`);
  }
});
