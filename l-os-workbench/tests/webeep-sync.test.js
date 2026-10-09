"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const WB = require("../webeep-sync");

const RECORD = `# WeBeep 同步记录

最新的在最上面。工具在 \`课程文件/.webeep/\`，用法见其中的 README。

## 2026-09-30 19:29

检查了 472 个文件：新增 5，更新 1。

**新文件**
- 086552 电工学：[[课程文件/086552 电工学/01 课件/L06.pdf|L06]]（原名 lezione6.pdf）

**新公告**
- 089257 流体力学与化工基础 · 2026/9/30 12:39 · [Avviso](https://webeep.polimi.it/x)
  > Ciao a tutti

## 2026-09-28 19:32

检查了 467 个文件：新增 1，更新 1。

**新公告**
- a · b · [c](d)
- e · f · [g](h)
`;

test("parseRecord 只读最上面一节", () => {
  assert.deepEqual(WB.parseRecord(RECORD), {key: "2026-09-30", time: "19:29", summary: "新增 5，更新 1", announcements: 1});
});

test("parseRecord：没有新文件、没有公告", () => {
  const r = WB.parseRecord("# WeBeep 同步记录\n\n## 2026-10-01 08:00\n\n检查了 470 个文件：没有新文件。\n");
  assert.deepEqual(r, {key: "2026-10-01", time: "08:00", summary: "没有新文件", announcements: 0});
});

test("parseRecord：空记录", () => {
  assert.equal(WB.parseRecord("# WeBeep 同步记录\n"), null);
  assert.equal(WB.parseRecord(""), null);
});

test("summaryOf 读 sync.py 最后那行", () => {
  const out = '  新增   086552 电工学/01 课件/L07.pdf\n\n完成： {"新增": 2, "更新": 1, "links": 0, "announcements": 1, "failed": 0}\n记录： x\n';
  assert.equal(WB.summaryOf(out), "新增 2，更新 1，公告 1");
  assert.equal(WB.summaryOf('完成： {"links": 0, "announcements": 0, "failed": 0}'), "没有新文件");
  assert.equal(WB.summaryOf("端口 8765 被占用"), null);
});
