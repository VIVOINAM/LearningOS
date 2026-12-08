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

test("formatRecordSummary：无新增、今天有新增与公告、待整理", () => {
  const idle = WB.formatRecordSummary({key: "2026-12-04", time: "01:48", summary: "没有新文件", announcements: 0}, "2026-12-07");
  assert.deepEqual(idle, {
    when: "12/4 01:48",
    what: "没有新文件",
    compact: "WeBeep 12/4 · 无新增",
    detail: "12/4 01:48 · 没有新文件",
    tone: "is-done",
  });

  const mixed = WB.formatRecordSummary({key: "2026-12-07", time: "09:15", summary: "新增 10，新增（原名） 3，更新 1", announcements: 1}, "2026-12-07");
  assert.equal(mixed.when, "今天 09:15");
  assert.equal(mixed.compact, "WeBeep 今天 09:15 · 新增 10 · 公告 1");
  assert.equal(mixed.detail, "今天 09:15 · 新增 10 · 新增（原名） 3 · 更新 1 · 公告 1");
  assert.equal(mixed.tone, "is-warm");

  const updated = WB.formatRecordSummary({key: "2026-12-02", time: "20:06", summary: "新增 3，更新 1", announcements: 0}, "2026-12-07");
  assert.equal(updated.compact, "WeBeep 12/2 · 新增 3 · 更新 1");
  assert.equal(updated.tone, "is-info");

  const rawOnly = WB.formatRecordSummary({key: "2026-11-26", time: "20:50", summary: "新增（原名） 8", announcements: 0}, "2026-12-07");
  assert.equal(rawOnly.compact, "WeBeep 11/26 · 新增（原名） 8");

  assert.equal(WB.formatRecordSummary(null, "2026-12-07"), null);
});

test("readReadme 通过 adapter 读取隐藏目录里的 README", async () => {
  const fakeApp = {
    vault: {
      adapter: {
        exists: async p => p === WB.README,
        read: async p => (p === WB.README ? "# WeBeep 同步\n正文" : ""),
      },
    },
  };
  assert.equal(await WB.readReadme(fakeApp), "# WeBeep 同步\n正文");
  assert.equal(await WB.readReadme({vault: {adapter: {exists: async () => false}}}), "");
});
