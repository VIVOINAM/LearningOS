"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { Player, splitText, estimateSeconds } = require("../core/player");

function setup() {
  const spoken = [], synth = { speak: u => spoken.push(u), cancel() {} };
  const player = new Player(synth, class { constructor(text) { this.text = text; } });
  player.load("第一句。第二句！"); return { player, spoken };
}
test("分句保留文字与 Unicode，长文本有界", () => {
  assert.deepEqual(splitText("  \n "), []);
  const text = "例子。" + "长😀".repeat(200);
  const chunks = splitText(text);
  assert.equal(chunks.join(""), text);
  assert.ok(chunks.every(c => Array.from(c).length <= 160));
});
test("串行播放完成后重置，不重复提交", () => {
  const { player: p, spoken: s } = setup(); p.play(); p.play(); assert.equal(s.length, 1);
  s[0].onend(); assert.equal(s[1].text, "第二句！"); s[1].onend();
  assert.equal(p.state, "idle"); assert.equal(p.index, 0); assert.equal(s.length, 2);
});
test("暂停和停止后忽略延迟到达的事件，继续重读本句", () => {
  const { player: p, spoken: s } = setup(); p.play(); const old = s[0]; p.pause();
  old.onend(); old.onerror({ error: "canceled" }); assert.equal(p.state, "paused"); assert.equal(p.error, "");
  p.play(); assert.equal(s[1].text, "第一句。"); p.stop(); s[1].onend(); assert.equal(s.length, 2);
});
test("循环、跳句与替换文本不残留旧队列", () => {
  const { player: p, spoken: s } = setup(); p.options.loop = true; p.play(); p.move(1);
  s[0].onend(); assert.equal(s.length, 2); s[1].onend(); assert.equal(s[2].text, "第一句。");
  p.load("新内容"); s[2].onend(); assert.equal(p.state, "idle"); p.play(); assert.equal(s[3].text, "新内容");
});
test("语音错误可见，重试清除错误", () => {
  const { player: p, spoken: s } = setup(); p.play(); s[0].onerror({ error: "voice-unavailable" });
  assert.equal(p.state, "idle"); assert.match(p.error, /voice-unavailable/); p.play(); assert.equal(p.error, "");
});
test("定时停止记住选的档位，到点和卸载都清掉", t => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const { player: p } = setup(); p.play(); p.setTimer(15);
  assert.equal(p.timerMinutes, 15); assert.equal(p.deadline, 15 * 60000);
  t.mock.timers.tick(15 * 60000); assert.equal(p.state, "idle"); assert.equal(p.deadline, 0); assert.equal(p.timerMinutes, 0);
  p.setTimer(30); p.setTimer(0); assert.equal(p.timerMinutes, 0); assert.equal(p.deadline, 0);
  p.setTimer(30); p.dispose(); assert.equal(p.state, "idle");
});
test("拖进度条跳句：读着就接着读，暂停时只挪位置", () => {
  const { player: p, spoken: s } = setup(); p.load("一。二。三。四。");
  p.jump(2); assert.equal(p.index, 2); assert.equal(s.length, 0, "没在读时跳过去不出声");
  p.play(); assert.equal(s.at(-1).text, "三。");
  p.jump(0); assert.equal(s.at(-1).text, "一。"); assert.equal(p.state, "playing");
  const old = s.at(-1); p.jump(9); assert.equal(p.index, 3, "越界夹到最后一句");
  old.onend(); assert.equal(p.index, 3, "跳走之前那一句的结束事件不再推进");
  p.pause(); p.jump(-5); assert.equal(p.index, 0); assert.equal(p.state, "paused");
  p.play(); assert.equal(s.at(-1).text, "一。");
});
test("自然读完才算读完；手动停止不算；稿件改了位置不动", () => {
  const { player: p, spoken: s } = setup(); let done = 0; p.finished = () => done++;
  p.play(); p.stop(); assert.equal(done, 0, "手动停止不算读完");
  p.play(); s.at(-1).onend(); s.at(-1).onend(); assert.equal(done, 1); assert.equal(p.state, "idle");
  p.options.loop = true; p.play(); s.at(-1).onend(); s.at(-1).onend(); assert.equal(done, 1, "循环时不算读完");
  p.options.loop = false; p.jump(1); p.replace("甲。乙。丙。"); assert.equal(p.index, 1); assert.equal(p.state, "playing");
  s.at(-1).onend(); assert.equal(s.at(-1).text, "丙。", "下一句从新稿里取");
  p.replace("只剩一句。"); assert.equal(p.index, 0); p.replace(""); assert.equal(p.state, "idle");
});
test("时长估算随语速缩放", () => {
  const parts = splitText("一二三四五六七八九。".repeat(9));
  assert.equal(Math.round(estimateSeconds(parts, 1)), 20);
  assert.equal(Math.round(estimateSeconds(parts, 2)), 10);
  assert.equal(estimateSeconds([], 1), 0);
});
