"use strict";

// 短句串行提交，避免一次把长文塞给系统语音引擎。
function splitText(text) {
  return String(text).split(/\n+/).flatMap(line => {
    const sentences = line.match(/[^。！？!?；;]+[。！？!?；;]*|[。！？!?；;]+/gu) || [];
    return sentences.flatMap(sentence => {
      const chars = Array.from(sentence.trim()), chunks = [];
      while (chars.length) chunks.push(chars.splice(0, 160).join(""));
      return chunks;
    });
  }).filter(s => s.trim());
}

// 中文系统语音 1 倍速大约每秒 4.5 个字。只用来写「约 N 分钟」，不参与播放。
const CHARS_PER_SECOND = 4.5;
function estimateSeconds(parts, rate = 1) {
  const chars = parts.reduce((n, part) => n + Array.from(part).length, 0);
  return chars / (CHARS_PER_SECOND * (rate || 1));
}

class Player {
  constructor(synth, Utterance, changed = () => {}) {
    this.synth = synth; this.Utterance = Utterance; this.changed = changed;
    this.parts = []; this.index = 0; this.state = "idle"; this.generation = 0;
    this.options = {}; this.error = ""; this.deadline = 0; this.timerMinutes = 0;
    // 自然读完最后一句（不循环）时调一次：朗读稿据此接下一篇。手动停止、跳句、换稿都不算。
    this.finished = () => {};
  }
  load(text) { this.stop(); this.parts = splitText(text); this.index = 0; this.changed(); }
  // 稿件在读的时候被改了：换掉句子，位置和状态都不动。正在读的那一句照常读完，下一句从新稿里取。
  replace(text) {
    this.parts = splitText(text);
    if (!this.parts.length) return this.stop();
    this.index = Math.min(this.index, this.parts.length - 1); this.changed();
  }
  play() {
    if (!this.parts.length || this.state === "playing") return;
    this.error = ""; this.state = "playing"; this.speak();
  }
  speak() {
    const generation = ++this.generation;
    try {
      const utterance = new this.Utterance(this.parts[this.index]);
      this.utterance = utterance;
      Object.assign(utterance, { rate: this.options.rate || 1, volume: this.options.volume ?? 0.7, lang: this.options.voice?.lang || "zh-CN" });
      if (this.options.voice) utterance.voice = this.options.voice;
      utterance.onend = () => {
        if (generation !== this.generation || this.state !== "playing") return;
        if (++this.index >= this.parts.length) {
          if (this.options.loop) this.index = 0;
          else { this.stop(); this.finished(); return; }
        }
        this.speak();
      };
      utterance.onerror = event => {
        if (generation !== this.generation) return;
        this.stop(false); this.error = `朗读失败：${event.error || "语音引擎不可用"}。请更换音色后重试。`; this.changed();
      };
      this.synth.speak(utterance); this.changed();
    } catch (error) { this.stop(false); this.error = `无法启动语音：${error.message}`; this.changed(); }
  }
  cancel() { ++this.generation; this.synth?.cancel(); this.utterance = null; }
  // 取消当前短句比系统 pause/resume 更可靠，继续时从本句开头播放。
  pause() { if (this.state !== "playing") return; this.cancel(); this.state = "paused"; this.changed(); }
  stop(reset = true) { this.cancel(); this.state = "idle"; if (reset) this.index = 0; this.changed(); }
  move(delta) { this.jump(this.index + delta); }
  // 跳到第 index 句（拖进度条）。正在读就从那一句接着读；暂停或待播放时只挪位置，按播放才出声。
  jump(index) {
    if (!this.parts.length) return;
    const playing = this.state === "playing";
    this.cancel(); this.index = Math.max(0, Math.min(this.parts.length - 1, Math.round(index) || 0));
    if (playing) this.speak(); else this.changed();
  }
  dispose() { clearTimeout(this.timer); this.stop(); }
  // timerMinutes 记着选的是哪一档，页面上那一档保持选中，到点或取消时归零。
  setTimer(minutes) {
    clearTimeout(this.timer); this.timerMinutes = minutes || 0;
    this.deadline = minutes ? Date.now() + minutes * 60000 : 0;
    if (minutes) this.timer = setTimeout(() => { this.deadline = 0; this.timerMinutes = 0; this.stop(); }, minutes * 60000);
    this.changed();
  }
}
module.exports = { Player, splitText, estimateSeconds };
