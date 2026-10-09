"use strict";

const { Plugin, ItemView, Notice } = require("obsidian");
const { Player, splitText, estimateSeconds } = require("./core/player");
const S = require("./core/scripts");
const { renderPanel, summary } = require("./panel");

/**
 * L-OS 背景朗读。
 *
 * 播放器归这个插件：队列、音色、定时停止都在这里，页面只是它的一块显示。
 * 对外两个接口：renderPanel(host, {onChange}) 返回 {paint(), destroy()}，summary() 给页头一行字。
 * 工作台「朗读」那一页调前者；工作台停用时，「打开背景朗读」退回到本插件自己的标签页。
 *
 * 读的东西有两种来源（settings.sourcePath）：
 * - 一篇朗读稿（`03 知识库/语音讲稿/` 下的 md，见 core/scripts.js）。正文每次从文件读，不存副本；
 *   每篇读到第几句记在 positions 里，换篇、重启都从那儿接着读；读完按 after 接下一篇、重读或停下。
 * - 空字符串：手动粘贴的文本（settings.text）。
 *
 * 7.6 之前它是独立插件 background-reader，左侧功能区一个耳机图标。改名后数据由构建脚本
 * 从旧目录搬过来（tools/retired.js），图标拿掉，入口在工作台左栏「课表」下面。
 */

const VIEW = "l-os-reader";
const DEFAULTS = { text: "", rate: 1, volume: 0.7, voiceURI: "", sourcePath: "", after: "next", positions: {}, finished: {} };
const AFTER = ["next", "loop", "stop"];

class ReaderView extends ItemView {
  constructor(leaf, plugin) { super(leaf); this.plugin = plugin; }
  getViewType() { return VIEW; }
  getDisplayText() { return "背景朗读"; }
  getIcon() { return "headphones"; }
  async onOpen() {
    this.contentEl.empty();
    this.contentEl.classList.add("osr-standalone");
    this.mount = this.plugin.renderPanel(this.contentEl);
  }
  async onClose() { this.mount?.destroy(); this.mount = null; }
}

/** 旧数据：0.2.0 有 loop 开关；那时加载讲稿会把正文抄进 text，有 sourcePath 的 text 就是副本。 */
function migrate(saved) {
  const data = Object.assign({}, DEFAULTS, saved || {});
  if (saved && !("after" in saved)) {
    data.after = saved.loop ? "loop" : "next";
    if (saved.sourcePath) data.text = "";
  }
  delete data.loop;
  if (!AFTER.includes(data.after)) data.after = "next";
  data.positions = { ...(data.positions || {}) }; data.finished = { ...(data.finished || {}) };
  return data;
}

module.exports = class LOSReader extends Plugin {
  async onload() {
    this.mounts = new Set();
    this.scripts = []; this.bodies = new Map(); this.scanned = false;
    this.settings = migrate(await this.loadData());
    this.available = !!window.speechSynthesis && !!window.SpeechSynthesisUtterance;
    this.player = new Player(window.speechSynthesis, window.SpeechSynthesisUtterance, () => { this.track(); this.paint(); });
    this.player.finished = () => this.finish().catch(error => console.error(error));
    // 朗读稿要等库索引好了才读得到；先把手动文本放上，有稿件的话 restore 再换。
    if (!this.settings.sourcePath) this.player.load(this.settings.text);
    this.updateOptions();
    this.registerView(VIEW, leaf => new ReaderView(leaf, this));
    this.addCommand({ id: "open", name: "打开背景朗读", callback: () => this.open() });
    this.addCommand({ id: "toggle", name: "播放 / 暂停", callback: () => this.toggle() });
    this.addCommand({ id: "stop", name: "停止朗读", callback: () => this.player.stop() });
    this.addCommand({ id: "next", name: "下一句", callback: () => this.player.move(1) });
    this.addCommand({ id: "next-script", name: "下一篇朗读稿", callback: () => this.skipScript() });
    const changed = () => { this.updateOptions(); for (const mount of this.mounts) mount.voices(); };
    window.speechSynthesis?.addEventListener("voiceschanged", changed);
    this.register(() => window.speechSynthesis?.removeEventListener("voiceschanged", changed));
    this.register(() => { clearTimeout(this.scanTimer); clearTimeout(this.saveTimer); this.player.dispose(); });
    // 讲稿目录里加、删、改名、改内容，列表跟着变；正在读的那篇被改了，句子换成新的，位置不动。
    const touched = (file, old) => { if (S.isScript(file?.path) || S.isScript(old)) this.rescan(); };
    const vault = this.app.vault;
    for (const name of ["create", "modify", "delete"]) this.registerEvent(vault.on(name, file => touched(file)));
    this.registerEvent(vault.on("rename", (file, old) => { this.renamed(file.path, old); touched(file, old); }));
    this.app.workspace.onLayoutReady(() => this.scan().then(() => this.restore()).catch(error => console.error(error)));
  }

  renderPanel(host, options) { return renderPanel(this, host, options); }
  summary() { return summary(this); }
  paint() { for (const mount of this.mounts) mount.paint(); }
  voices() { return window.speechSynthesis?.getVoices() || []; }
  updateOptions() {
    const voices = this.voices();
    this.player.options = { ...this.settings, loop: this.settings.after === "loop", voice: voices.find(v => v.voiceURI === this.settings.voiceURI) || voices.find(v => /^zh/i.test(v.lang) && v.localService) || voices.find(v => /^zh/i.test(v.lang)) };
  }
  persist() {
    // 串行保存，避免输入和滑块的旧写入覆盖新状态。
    clearTimeout(this.saveTimer);
    const snapshot = JSON.parse(JSON.stringify(this.settings));
    this.saving = (this.saving || Promise.resolve()).catch(() => {}).then(() => this.saveData(snapshot)).catch(error => { console.error(error); new Notice("背景朗读保存失败，请保留文本后重试。"); });
  }

  // ---------------------------------------------------------------- 朗读稿

  /** 当前这篇（手动文本时是 null）。 */
  current() { return this.scripts.find(s => s.path === this.settings.sourcePath) || null; }

  /** 扫一遍讲稿目录。按修改时间缓存正文，几百篇也只读改过的那几篇。 */
  async scan() {
    const files = this.app.vault.getMarkdownFiles().filter(f => S.isScript(f.path));
    const list = [];
    for (const file of files) {
      const mtime = file.stat?.mtime || 0, cached = this.bodies.get(file.path);
      let body = cached?.mtime === mtime ? cached.body : null, error = cached?.mtime === mtime ? cached.error : "";
      if (body === null && !error) {
        try { body = S.narration(await this.app.vault.cachedRead(file)); }
        catch (e) { body = ""; error = e.message; }
        this.bodies.set(file.path, { mtime, body, error });
      }
      const parts = body ? splitText(body) : [];
      const fm = this.app.metadataCache?.getFileCache?.(file)?.frontmatter || {};
      list.push({ path: file.path, title: String(fm.title || file.basename), course: S.courseOf(file.path), parts: parts.length, seconds: estimateSeconds(parts, 1), error });
    }
    for (const path of [...this.bodies.keys()]) if (!files.some(f => f.path === path)) this.bodies.delete(path);
    this.scripts = list.sort(S.compareScripts);
    this.scanned = true;
    this.paint();
  }
  rescan() {
    clearTimeout(this.scanTimer);
    this.scanTimer = setTimeout(async () => {
      const before = this.bodies.get(this.settings.sourcePath)?.body;
      await this.scan();
      const path = this.settings.sourcePath, after = this.bodies.get(path)?.body;
      if (path && after && after !== before) this.player.replace(after);
    }, 300);
  }
  renamed(path, old) {
    const s = this.settings;
    if (old in s.positions) { s.positions[path] = s.positions[old]; delete s.positions[old]; }
    if (old in s.finished) { s.finished[path] = s.finished[old]; delete s.finished[old]; }
    if (s.sourcePath === old) s.sourcePath = path;
    const cached = this.bodies.get(old);
    if (cached) { this.bodies.set(path, cached); this.bodies.delete(old); }
    this.persist();
  }
  /** 启动时接上次那篇。稿件不在了就退回手动文本，不留一块空播放器。 */
  restore() {
    const path = this.settings.sourcePath;
    if (!path) return;
    const entry = this.current(), body = this.bodies.get(path)?.body;
    if (!entry || !body) {
      this.settings.sourcePath = ""; this.player.load(this.settings.text); this.persist();
      new Notice("背景朗读：上次那篇朗读稿不见了，换回手动文本。");
      return;
    }
    this.loadScript(path, body); this.paint();
  }
  /**
   * 换上某一篇，停在它上次听到的那句。记着的位置要在 load 之前取：load 会先停止播放，
   * 停止触发 track()，而那时 sourcePath 已经是这一篇、index 是 0——先 load 再取，取到的就是刚被冲成的 0。
   */
  loadScript(path, body) {
    const saved = Number(this.settings.positions[path]) || 0;
    this.settings.sourcePath = path;
    this.player.load(body);
    this.player.index = saved > 0 && saved < this.player.parts.length ? saved : 0;
    this.settings.positions[path] = this.player.index;
  }
  /** 换成某一篇，从它上次读到的那句开始；正在读就接着读。 */
  async select(path, { autoplay } = {}) {
    const entry = this.scripts.find(s => s.path === path), body = this.bodies.get(path)?.body;
    if (!entry || !body) return new Notice(entry?.error ? `这篇读不了：${entry.error}` : "这篇朗读稿不见了。");
    const playing = autoplay ?? this.player.state === "playing";
    this.loadScript(path, body);
    this.persist(); this.paint();
    if (playing && this.available) this.player.play();
  }
  /** 换回手动粘贴的文本。 */
  useManual() {
    if (!this.settings.sourcePath) return;
    this.settings.sourcePath = ""; this.player.load(this.settings.text); this.persist();
  }
  setManualText(text) {
    this.settings.text = text; this.settings.sourcePath = "";
    this.player.load(text); this.persist();
  }
  /** 每篇读到哪：句子一变就记，攒两秒写一次盘。 */
  track() {
    const path = this.settings.sourcePath;
    if (!path || !this.player.parts.length) return;
    const at = this.player.index;
    if (this.settings.positions[path] === at) return;
    this.settings.positions[path] = at;
    clearTimeout(this.saveTimer); this.saveTimer = setTimeout(() => this.persist(), 2000);
  }
  /** 自然读完一篇：记一笔，按「读完以后」接下一篇或停下。 */
  async finish() {
    const path = this.settings.sourcePath;
    if (!path) return;
    this.settings.finished[path] = new Date().toISOString().slice(0, 10);
    this.settings.positions[path] = 0;
    this.persist();
    if (this.settings.after !== "next") return;
    const next = S.nextScript(this.scripts, path);
    if (next) await this.select(next.path, { autoplay: true });
    else new Notice("背景朗读：这门课的朗读稿读完了。");
  }
  async skipScript() {
    const next = S.nextScript(this.scripts, this.settings.sourcePath);
    if (next) await this.select(next.path);
    else new Notice(this.settings.sourcePath ? "这门课的朗读稿读完了。" : "现在读的是手动文本。");
  }
  openScript(path = this.settings.sourcePath) {
    if (path) this.app.workspace.openLinkText(path, "", "tab");
  }

  toggle() {
    if (!this.available) return new Notice("当前环境不支持系统语音朗读。");
    if (!this.player.parts.length) { this.open(); return new Notice("先选一篇朗读稿，或粘贴一段文字。"); }
    if (this.player.state === "playing") this.player.pause();
    else this.player.play();
  }
  /** 有工作台就去它的「朗读」页；没有才开本插件自己的标签页。 */
  async open() {
    const workbench = this.app.plugins?.getPlugin?.("l-os-workbench");
    if (workbench?.goTab) return workbench.goTab("reader");
    let leaf = this.app.workspace.getLeavesOfType(VIEW)[0];
    if (!leaf) { leaf = this.app.workspace.getLeaf("tab"); await leaf.setViewState({ type: VIEW, active: true }); }
    await this.app.workspace.revealLeaf(leaf);
  }
  onunload() {
    if (this.saveTimer) this.persist();
    for (const mount of [...this.mounts]) mount.destroy();
    this.app.workspace.detachLeavesOfType(VIEW);
  }
};
