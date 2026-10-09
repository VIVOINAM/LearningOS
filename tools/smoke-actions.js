"use strict";

/**
 * 冒烟从按钮开始，不从函数开始（行动模块重构方案 · 闸门）。
 *
 * 9/20 之后没有一段专注挂在任务上，查下来每一截单独看都是绿的：smoke-estimate.js 直接调 startPlan，
 * 而界面上已经没有按钮能走到它。这一条从任务卡上那个「开始专注」按钮点起：
 *   任务卡按「开始专注」→ 真的专注插件开始计时（带任务 id）→ 跑满一段 → 结束
 *   → 任务卡读到「已专注 N 分钟」→ 每日小结里这条任务的番茄数加一。
 *
 * 专注、捕获用真插件；任务卡用真 TaskCard，DOM 是下面一个够用的小桩（能点、能按类名找）。
 */

const assert = require("node:assert/strict");
const Module = require("node:module");

// ---- 一个够用的 DOM ----
class Node {
  constructor(tag) {
    this.tagName = String(tag).toUpperCase(); this.children = []; this.parentNode = null; this.listeners = {};
    this.dataset = {}; this.style = {}; this.attributes = {}; this._text = ""; this.className = "";
    this.value = ""; this.hidden = false; this.disabled = false;
    const self = this;
    this.classList = {
      add: (...c) => { self.className = [...new Set([...self.className.split(/\s+/).filter(Boolean), ...c])].join(" "); },
      remove: (...c) => { self.className = self.className.split(/\s+/).filter((x) => x && !c.includes(x)).join(" "); },
      toggle: (c, on) => { const has = self.classList.contains(c); if (on ?? !has) self.classList.add(c); else self.classList.remove(c); },
      contains: (c) => self.className.split(/\s+/).includes(c),
    };
  }
  get textContent() { return this._text + this.children.map((c) => c.textContent).join(""); }
  set textContent(v) { this._text = String(v); this.children = []; }
  get isConnected() { let n = this; while (n.parentNode) n = n.parentNode; return !!n.connected; }
  get childElementCount() { return this.children.length; }
  setAttribute(k, v) { this.attributes[k] = String(v); }
  getAttribute(k) { return this.attributes[k] ?? null; }
  removeAttribute(k) { delete this.attributes[k]; }
  appendChild(c) { c.parentNode?.children.splice(c.parentNode.children.indexOf(c), 1); c.parentNode = this; this.children.push(c); return c; }
  append(...cs) { for (const c of cs) this.appendChild(c); }
  replaceChildren(...cs) { for (const c of this.children) c.parentNode = null; this.children = []; this.append(...cs); }
  remove() { if (this.parentNode) { this.parentNode.children.splice(this.parentNode.children.indexOf(this), 1); this.parentNode = null; } }
  contains(n) { while (n) { if (n === this) return true; n = n.parentNode; } return false; }
  addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
  focus() { globalThis.document.activeElement = this; }
  blur() { if (globalThis.document.activeElement === this) globalThis.document.activeElement = null; }
  click() { return Promise.all((this.listeners.click || []).map((fn) => fn({ stopPropagation() {}, preventDefault() {}, target: this }))); }
  all() { return this.children.flatMap((c) => [c, ...c.all()]); }
  matches(sel) { return sel.split(",").some((one) => { one = one.trim(); return one.startsWith(".") ? this.classList.contains(one.slice(1)) : this.tagName === one.toUpperCase(); }); }
  querySelectorAll(sel) { return this.all().filter((n) => n.matches(sel)); }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  get scrollHeight() { return 0; }
}
globalThis.document = { createElement: (tag) => new Node(tag), activeElement: null };

const notices = [];
const original = Module._load;
Module._load = function (name) {
  if (name === "obsidian") return {
    Plugin: class {}, Modal: class {}, Notice: class { constructor(m) { notices.push(m); } }, ItemView: class {},
    Menu: class { addItem() { return this; } showAtPosition() {} }, setIcon() {}, parseYaml: () => ({}),
    MarkdownRenderer: { render: async () => {} }, Component: class { load() {} unload() {} },
  };
  return original.apply(this, arguments);
};
globalThis.window = { setInterval: () => 0, clearInterval() {}, addEventListener() {} };

const Focus = require("../l-os-focus/main");
const Capture = require("../l-os-capture/main");
const LOSWorkbench = require("../l-os-workbench/main");
const core = require("../shared/timer-core");
const creation = require("../l-os-capture/core/task-create");
const { TaskIndex } = require("../l-os-capture/core/task-index");
const { TaskCard } = require("../l-os-workbench/task-card");
const { audit } = require("../l-os-workbench/daily-audit");
const { day } = require("../shared/date");

(async () => {
  const today = day();
  // 捕获：一篇今日任务，里面一条真任务行（和快速添加建出来的一样）。
  const file = { path: "00 工作台/今日任务.md", stat: { mtime: 1, size: 1 } };
  let content = "# 今日任务\n" + creation.line({ title: "交静力学作业", course: "057274", scheduled: today }, "task-a") + "\n";
  const vault = {
    getMarkdownFiles: () => [file], getAbstractFileByPath: (p) => (p === file.path ? file : null),
    cachedRead: async () => content, read: async () => content,
    process: async (_f, fn) => { content = fn(content); file.stat = { mtime: file.stat.mtime + 1, size: content.length }; return content; },
  };
  const events = { trigger() {} };
  const capture = Object.create(Capture.prototype);
  Object.assign(capture, { queue: Promise.resolve(), app: { vault, workspace: events }, index: new TaskIndex(vault) });

  // 专注：真插件，存盘是空操作。
  const focus = Object.create(Focus.prototype);
  Object.assign(focus, { operations: Promise.resolve(), app: { workspace: events }, save: async () => {},
    data: { timer: core.initial(), sessions: [], settings: { focusMinutes: 25, breakMinutes: 5 } } });

  // 工作台：只要 startTaskFocus 走的那几样。timer / sessions 和真插件一样代理到专注 owner。
  const owners = { "l-os-focus": focus, "l-os-capture": capture };
  const workbench = Object.create(LOSWorkbench.prototype);
  Object.assign(workbench, {
    app: { plugins: { getPlugin: (id) => owners[id] }, vault, workspace: events },
    timerCore: core, study: null, refreshed: 0, refresh: async () => { workbench.refreshed++; },
  });
  Object.defineProperty(workbench, "data", { get: () => ({ timer: focus.data.timer, sessions: focus.data.sessions }) });

  const task = (await capture.index.all())[0];
  assert.equal(task.id, "task-a");
  const view = { plugin: workbench, owner: (id) => owners[id], refresh: async () => {}, editors: new Set() };
  const host = new Node("div"); host.connected = true;
  const card = new TaskCard(view, host, task, { today, catalog: [], projects: [], courseOf: () => "057274", colorOf: () => 1 });

  const button = host.querySelectorAll("button").find((b) => b.textContent === "开始专注");
  assert.ok(button, "任务卡上要有「开始专注」");
  assert.equal(card.focusLine.hidden, true, "没有记录时不写「已专注」");

  // 1. 按按钮：专注插件带着任务 id 开始计时。
  await button.click();
  assert.equal(focus.data.timer.status, "running");
  assert.equal(focus.data.timer.taskId, "task-a", "开始专注要带任务 id");
  assert.equal(focus.data.timer.task, "交静力学作业");
  assert.equal(button.textContent, "专注中");
  assert.equal(button.disabled, true, "正在专注这一条时按钮按不动");
  assert.equal(workbench.refreshed, 1);

  // 2. 跑满一段：把这段计时整体往前挪 25 分钟，到点结算。
  const shift = 25 * 60 * 1000, t = focus.data.timer;
  focus.data.timer = { ...t, startedAt: t.startedAt - shift, segmentAt: t.segmentAt - shift, endAt: t.endAt - shift };
  await focus.dispatch("finish");
  const session = focus.data.sessions.at(-1);
  assert.equal(session.taskId, "task-a");
  assert.equal(session.completed, true, "跑满的一段算完成");

  // 3. 任务卡读到真实的专注分钟。
  card.paintFocus();
  assert.equal(card.focusLine.hidden, false);
  assert.equal(card.focusLine.textContent, "已专注 25 分钟");
  assert.equal(button.textContent, "开始专注");

  // 4. 任务做完：每日小结里这条任务的番茄数是 1。
  await capture.updateTask((await capture.index.all())[0], "done");
  const report = audit(focus.data.sessions, await capture.index.all(), today);
  const row = report.done.find((x) => x.id === "task-a");
  assert.ok(row, "做完的任务要进每日小结");
  assert.equal(row.completedPomodoros, 1, "这条任务的番茄数加一");
  assert.deepEqual(notices, ["本段计时完成，记录已保存。"], "只有专注插件结算那一句，没有报错");
  console.log("任务卡开始专注通过：按钮 → 带任务 id 计时 → 跑满结算 → 卡上「已专注 25 分钟」→ 每日小结番茄数 1。");
})().catch((e) => { console.error(e); process.exitCode = 1; });
