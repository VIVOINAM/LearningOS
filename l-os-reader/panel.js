"use strict";

const { setIcon } = require("obsidian");
const { el } = require("../shared/dom");
const { estimateSeconds } = require("./core/player");

/**
 * 朗读页。谁调 renderPanel(host) 谁得到一块 DOM：工作台把它放进「朗读」那一页的玻璃底里，
 * 工作台停用时插件自己的标签页也放这一块。它不知道 .os-root 长什么样，样式只消费 --os-* 令牌。
 *
 * 构图照今日页：左边主区是「正在读」一条（全页唯一的大字和唯一的实心按钮）加朗读稿列表，
 * 右边一栏是声音和播放设置。窄于 760 时右栏挪到下面，整页滚。
 *
 * 朗读稿按课分开：列表上面一排课程，一次只列一门课，一篇一行，写着多长、听到哪；
 * 点一行就换成那一篇，从它上次听到的那句读起。列表在自己的块里滚，宽屏时整页不滚。
 * 「手动文本」是另一个分段：在那里打字就换成读这段文字，朗读稿的进度不丢。
 */

const TIMERS = [0, 15, 30, 60, 90];
const AFTER = [["next", "下一篇"], ["loop", "重读这篇"], ["stop", "停下"]];
const STATE = { idle: "待播放", playing: "正在朗读", paused: "已暂停" };

// 不用 shared/dom 的 btn：它在点击结束时把 disabled 复位，会冲掉 paint 算好的可用状态。
function button(parent, cls, label, action) {
  const node = el(parent, "button", cls, label);
  node.type = "button";
  node.addEventListener("click", event => { event.stopPropagation(); if (!node.disabled) action(); });
  return node;
}
function icon(parent, name, cls = "osr-icon") {
  const node = el(parent, "span", cls);
  node.setAttribute("aria-hidden", "true");
  setIcon?.(node, name);
  return node;
}
function setText(node, value) { if (node.textContent !== value) node.textContent = value; }

function durationLabel(seconds) {
  const m = Math.round(seconds / 60);
  if (m < 1) return "不到 1 分钟";
  if (m < 60) return `约 ${m} 分钟`;
  return `约 ${Math.floor(m / 60)} 小时${m % 60 ? ` ${m % 60} 分` : ""}`;
}
function clockLabel(time) { return new Date(time).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" }); }

/** 页头状态行：读的是哪篇、多长、读完怎么走。播放到哪写在页里「正在读」那一条，不重复。 */
function summary(plugin) {
  const p = plugin.player, s = plugin.settings, script = plugin.current();
  if (!plugin.available) return "当前环境不支持系统朗读";
  const shelf = plugin.scripts.length ? `${plugin.scripts.length} 篇朗读稿` : "";
  if (!p.parts.length) return shelf || "还没有朗读内容";
  return [
    script ? script.title : "手动文本",
    `${p.parts.length} 句 · ${durationLabel(estimateSeconds(p.parts, s.rate))}`,
    s.after === "loop" ? "单篇循环" : s.after === "next" && script ? "读完接下一篇" : "",
    p.deadline ? `${clockLabel(p.deadline)} 自动停止` : "",
  ].filter(Boolean).join(" · ");
}

/** 一篇稿子的状态：当前 / 听到第几句 / 听完了 / 没听过 / 读不了。 */
function scriptState(plugin, script) {
  const s = plugin.settings;
  if (script.error) return ["读不了", "is-alert"];
  if (script.path === s.sourcePath) return [plugin.player.state === "playing" ? "正在读" : "当前", "is-current"];
  const at = Number(s.positions[script.path]) || 0;
  if (at > 0 && at < script.parts) return [`听到 ${at + 1} / ${script.parts}`, "is-partial"];
  if (s.finished[script.path]) return ["听完了", "is-done"];
  return ["没听过", ""];
}

function block(parent, heading, cls = "") {
  const section = el(parent, "section", `osr-block ${cls}`.trim());
  const head = el(section, "header", "osr-block-head");
  el(head, "h3", "", heading);
  return { section, head };
}

function field(parent, label) {
  const row = el(parent, "label", "osr-field");
  const top = el(row, "span", "osr-field-top");
  el(top, "span", "osr-field-label", label);
  const value = el(top, "span", "osr-field-value");
  return { row, value };
}

function renderPanel(plugin, host, { onChange } = {}) {
  const player = plugin.player, settings = plugin.settings;
  // 外层是尺寸容器，里面那层按它的宽度排成两栏或一栏（容器查询管不到容器自己）。
  const root = el(host, "div", "osr");
  const layout = el(root, "div", "osr-layout");

  // ---- 主区：正在读 + 朗读内容 ----
  const stage = el(layout, "div", "osr-stage");
  const now = el(stage, "section", "osr-now");
  now.setAttribute("aria-label", "正在读");
  // 读的是哪一篇：课程、标题、多长，和打开稿件。手动文本时只写「手动文本」。
  const source = el(now, "div", "osr-source");
  const sourceCourse = el(source, "span", "osr-source-course");
  const sourceTitle = el(source, "span", "osr-source-title");
  const count = el(source, "span", "osr-count");
  const openScript = button(source, "osr-link", "打开稿件 ↗", () => plugin.openScript());
  openScript.title = "在新标签页打开这篇朗读稿（来源和参考资料在稿件末尾）";
  const kicker = el(now, "p", "osr-kicker");
  const bars = el(kicker, "span", "osr-bars"); bars.setAttribute("aria-hidden", "true");
  for (let i = 0; i < 3; i++) el(bars, "i");
  const kickerText = el(kicker, "span");
  const line = el(now, "p", "osr-line");
  const next = el(now, "p", "osr-next");
  // 进度条可以拖：按下、拖动时大字先换成要跳到的那一句（不出声），松手才跳过去——
  // 边拖边读的话，划过的每一句都会被交给系统语音再取消。一句一格，键盘 ← → 一句、Home / End 首尾。
  const seek = el(now, "div", "osr-seek");
  seek.setAttribute("role", "slider"); seek.setAttribute("aria-label", "朗读进度，拖动跳到某一句");
  seek.setAttribute("aria-valuemin", "1"); seek.tabIndex = 0;
  const progress = el(seek, "div", "osr-progress");
  const fill = el(progress, "span", "osr-progress-fill");
  const thumb = el(seek, "span", "osr-thumb");
  let preview = null;
  const at = event => {
    const box = progress.getBoundingClientRect(), total = player.parts.length;
    return Math.max(0, Math.min(total - 1, Math.floor(((event.clientX - box.left) / Math.max(1, box.width)) * total)));
  };
  const showPreview = index => { preview = index; paint(); };
  seek.addEventListener("pointerdown", event => {
    if (!player.parts.length || event.button !== 0) return;
    event.preventDefault(); seek.focus({ preventScroll: true });
    seek.setPointerCapture?.(event.pointerId); seek.classList.add("is-dragging");
    showPreview(at(event));
  });
  seek.addEventListener("pointermove", event => { if (preview !== null) showPreview(at(event)); });
  const release = commit => event => {
    if (preview === null) return;
    const index = commit ? at(event) : null;
    preview = null; seek.classList.remove("is-dragging");
    seek.releasePointerCapture?.(event.pointerId);
    if (index === null) paint(); else player.jump(index);
  };
  seek.addEventListener("pointerup", release(true));
  seek.addEventListener("pointercancel", release(false));
  seek.addEventListener("keydown", event => {
    const total = player.parts.length;
    if (!total) return;
    const to = { ArrowLeft: player.index - 1, ArrowDown: player.index - 1, ArrowRight: player.index + 1, ArrowUp: player.index + 1, Home: 0, End: total - 1 }[event.key];
    if (to === undefined) return;
    event.preventDefault(); player.jump(to);
  });
  const transport = el(now, "div", "osr-transport");
  const prev = button(transport, "osr-round", "", () => player.move(-1));
  icon(prev, "skip-back"); prev.setAttribute("aria-label", "上一句"); prev.title = "上一句";
  const play = button(transport, "osr-play", "", () => plugin.toggle());
  const playIcon = icon(play, "play"); const playLabel = el(play, "span");
  const forward = button(transport, "osr-round", "", () => player.move(1));
  icon(forward, "skip-forward"); forward.setAttribute("aria-label", "下一句"); forward.title = "下一句";
  const stop = button(transport, "osr-stop", "停止", () => player.stop());

  // ---- 朗读稿 / 手动文本 ----
  // 块头：左边是课程胶囊（列表时）或「手动文本」标题，右边两个分段。课程胶囊放在块头里而不是另起一行，
  // 矮窗口里那一行就是列表的两行。
  const library = block(stage, "手动文本", "is-text");
  const libraryTitle = library.head.querySelector("h3");
  const tabs = el(library.head, "div", "osr-segments osr-tabs");
  tabs.setAttribute("role", "tablist");
  let view = !settings.sourcePath && settings.text ? "manual" : "list";
  const tabButtons = [["list", "朗读稿"], ["manual", "手动文本"]].map(([id, label]) => {
    const b = button(tabs, "", label, () => { view = id; paint(); if (id === "manual") input.focus(); });
    b.setAttribute("role", "tab"); b.dataset.view = id;
    return b;
  });
  // 课程一排胶囊：选哪门课，下面就只列哪门课。默认跟着正在读的那篇走。
  const courses = el(library.head, "div", "osr-courses");
  courses.setAttribute("role", "tablist"); courses.setAttribute("aria-label", "按课程看朗读稿");
  library.head.insertBefore(courses, tabs);
  const listPane = el(library.section, "div", "osr-pane osr-list-pane");
  const list = el(listPane, "div", "osr-list");
  list.setAttribute("aria-label", "朗读稿列表");
  // 原来列表下面一行说明，矮窗口里它占掉列表一行；收进悬停提示。
  list.title = "点一篇就换过去，从上次听到的那句接着读。讲稿目录里新放的稿件会自己出现。";
  let course = null, followed = null;
  const manualPane = el(library.section, "div", "osr-pane osr-manual-pane");
  const input = el(manualPane, "textarea", "osr-textarea");
  input.placeholder = "粘贴一段适合听的纯文字。按句号、问号、分号分句，一句一句读。";
  input.setAttribute("aria-label", "手动文本");
  input.spellcheck = false;
  input.value = settings.text;
  input.addEventListener("input", () => plugin.setManualText(input.value));
  const manualFoot = el(manualPane, "div", "osr-manual-foot");
  el(manualFoot, "p", "osr-hint", "自动保存。在这里打字就换成读这段文字，朗读稿记着的进度不丢。");
  const useManual = button(manualFoot, "osr-link", "读这段文字", () => plugin.useManual());
  let listSignature = "";

  function renderList() {
    const scripts = plugin.scripts;
    // 正在读的那篇换了（点选、读完接下一篇、重启接上），课程跟过去；之后用户点哪门课就停在哪门。
    const current = plugin.current();
    if (current && current.path !== followed) { followed = current.path; course = current.course.key; }
    const keys = [...new Set(scripts.map(s => s.course.key))];
    if (!keys.includes(course)) course = keys[0] ?? null;
    const signature = JSON.stringify([plugin.scanned, view, course, settings.sourcePath, player.state === "playing", settings.rate, scripts.map(s => [s.path, s.title, s.parts, s.error, settings.positions[s.path], settings.finished[s.path]])]);
    if (signature === listSignature) return;
    const sameCourse = listSignature && JSON.parse(listSignature)[2] === course;
    listSignature = signature;
    const scroll = sameCourse ? list.scrollTop : 0;
    list.replaceChildren(); courses.replaceChildren();
    courses.hidden = !scripts.length || view !== "list";
    for (const key of keys) {
      const first = scripts.find(s => s.course.key === key), n = scripts.filter(s => s.course.key === key).length;
      const chip = button(courses, `osr-course${key === course ? " is-active" : ""}`, "", () => { course = key; paint(); });
      chip.setAttribute("role", "tab"); chip.setAttribute("aria-selected", String(key === course));
      chip.dataset.course = key;
      if (current?.course.key === key) chip.classList.add("is-playing-course");
      el(chip, "span", "", first.course.name);
      el(chip, "span", "osr-course-count", String(n));
    }
    if (!scripts.length) {
      const empty = el(list, "div", "osr-empty");
      el(empty, "strong", "", plugin.scanned ? "还没有朗读稿" : "正在读取朗读稿…");
      if (plugin.scanned) el(empty, "p", "", "把 Markdown 放进「03 知识库/语音讲稿/课程代码 课名/」，要念的正文写在 <!-- narration:start --> 和 <!-- narration:end --> 之间，这里会自己出现。也可以先用「手动文本」。");
      return;
    }
    for (const script of scripts.filter(s => s.course.key === course)) {
      const [state, cls] = scriptState(plugin, script);
      const row = button(list, `osr-script ${cls}`.trim(), "", () => plugin.select(script.path));
      row.dataset.path = script.path;
      row.setAttribute("aria-current", script.path === settings.sourcePath ? "true" : "false");
      const main = el(row, "span", "osr-script-main");
      el(main, "strong", "osr-script-title", script.title);
      el(main, "span", "osr-script-meta", script.error ? script.error : `${script.parts} 句 · ${durationLabel(script.seconds / (settings.rate || 1))}`);
      el(row, "span", "osr-script-state", state);
    }
    list.scrollTop = scroll;
    if (!sameCourse) list.querySelector(".osr-script.is-current")?.scrollIntoView?.({ block: "nearest" });
  }

  // ---- 右栏：声音、播放 ----
  const side = el(layout, "aside", "osr-side");
  side.setAttribute("aria-label", "朗读设置");
  const sound = block(side, "声音");
  const voiceField = field(sound.section, "音色");
  const voices = el(voiceField.row, "select", "osr-select");
  voices.addEventListener("change", () => { settings.voiceURI = voices.value; plugin.updateOptions(); plugin.persist(); paint(); });
  const ranges = [];
  const range = (label, key, min, max, step, show) => {
    const f = field(sound.section, label);
    const node = el(f.row, "input", "osr-range");
    Object.assign(node, { type: "range", min, max, step });
    node.value = settings[key];
    const sync = () => {
      setText(f.value, show(Number(node.value)));
      node.style.setProperty("--osr-fill", `${((node.value - min) / (max - min)) * 100}%`);
    };
    node.addEventListener("input", () => { settings[key] = Number(node.value); sync(); plugin.updateOptions(); plugin.persist(); paint(); });
    ranges.push(() => { if (node.ownerDocument.activeElement !== node && Number(node.value) !== settings[key]) node.value = settings[key]; sync(); });
  };
  range("语速", "rate", 0.5, 1.8, 0.1, v => `${v.toFixed(1)} 倍`);
  range("音量", "volume", 0, 1, 0.05, v => `${Math.round(v * 100)}%`);

  const playback = block(side, "播放");
  const afterField = el(playback.section, "div", "osr-field");
  const afterTop = el(afterField, "span", "osr-field-top");
  el(afterTop, "span", "osr-field-label", "读完以后");
  const afterInfo = el(afterTop, "span", "osr-field-value");
  const afterSegments = el(afterField, "div", "osr-segments");
  afterSegments.setAttribute("role", "group"); afterSegments.setAttribute("aria-label", "读完以后");
  const afterButtons = AFTER.map(([id, label]) => {
    const b = button(afterSegments, "", label, () => { settings.after = id; plugin.updateOptions(); plugin.persist(); paint(); });
    b.dataset.after = id;
    return b;
  });
  const timerField = el(playback.section, "div", "osr-field");
  const timerTop = el(timerField, "span", "osr-field-top");
  el(timerTop, "span", "osr-field-label", "定时停止");
  const timerInfo = el(timerTop, "span", "osr-field-value");
  const segments = el(timerField, "div", "osr-segments");
  segments.setAttribute("role", "group"); segments.setAttribute("aria-label", "定时停止");
  const timerButtons = TIMERS.map(n => {
    const b = button(segments, "", n ? `${n} 分` : "不定时", () => player.setTimer(n));
    b.dataset.minutes = n;
    return b;
  });

  // 原来单独一块「说明」，右栏一屏放不下；收成播放块底下一行小字，全文在悬停提示里。
  const note = el(playback.section, "p", "osr-note", "切页、关掉工作台都不停；退出 Obsidian 或休眠会中断。「联网」音色可能把文字发给语音服务。");
  note.title = "标「本机」的音色在电脑上合成；「联网」的音色可能把文字发给语音服务。播放 / 暂停、停止、下一句、下一篇朗读稿可在快捷键设置里搜「L-OS 背景朗读」绑键。";

  function fillVoices() {
    voices.replaceChildren();
    const auto = el(voices, "option", "", "系统默认（中文优先）"); auto.value = "";
    for (const voice of plugin.voices()) {
      const option = el(voices, "option", "", `${voice.name} · ${voice.lang} · ${voice.localService ? "本机" : "联网"}`);
      option.value = voice.voiceURI;
    }
    voices.value = settings.voiceURI;
    if (voices.selectedIndex < 0) voices.value = "";
  }

  function paintTimer() {
    setText(timerInfo, player.deadline ? `${clockLabel(player.deadline)} 停 · 还剩 ${Math.max(1, Math.ceil((player.deadline - Date.now()) / 60000))} 分` : "");
    for (const b of timerButtons) {
      const on = Number(b.dataset.minutes) === (player.deadline ? player.timerMinutes : 0);
      b.classList.toggle("is-active", on); b.setAttribute("aria-pressed", String(on));
    }
  }

  function paint() {
    const p = player, total = p.parts.length, available = plugin.available;
    const alert = !available || !!p.error;
    root.classList.toggle("is-playing", p.state === "playing");
    now.classList.toggle("is-alert", alert);
    const shown = preview ?? p.index;
    const script = plugin.current();
    source.classList.toggle("is-manual", !script);
    sourceCourse.hidden = !script;
    setText(sourceCourse, script ? script.course.name : "");
    setText(sourceTitle, script ? script.title : total ? "手动文本" : "还没选朗读稿");
    sourceTitle.title = script ? script.path : "";
    openScript.hidden = !script;
    setText(kickerText, preview !== null ? `跳到 · 第 ${preview + 1} / ${total} 句` : !available ? "当前环境不支持系统朗读" : p.error
      ? p.error
      : !total ? "还没有内容"
      : p.state === "idle" && p.index === 0 ? `待播放 · 共 ${total} 句`
      : `${STATE[p.state]} · 第 ${p.index + 1} / ${total} 句`);
    line.classList.toggle("is-placeholder", !total);
    setText(line, p.parts[shown] || "选一篇朗读稿，或粘贴一段文字。");
    // 最后一句的「下一句」：循环时回到开头，接下一篇时写下一篇的标题。
    const nextScript = settings.after === "next" && script ? plugin.scripts.slice(plugin.scripts.indexOf(script) + 1).find(x => x.course.key === script.course.key && !x.error && x.parts) : null;
    const upcoming = p.parts[shown + 1] ? `下一句 · ${p.parts[shown + 1]}`
      : settings.after === "loop" && total > 1 ? "下一句 · 回到开头"
      : nextScript ? `下一篇 · ${nextScript.title}` : "";
    next.hidden = !upcoming;
    setText(next, upcoming);
    const done = !total || (preview === null && p.state === "idle" && p.index === 0) ? 0 : (shown + 1) / total;
    const width = `${Math.round(done * 1000) / 10}%`;
    fill.style.width = width; thumb.style.left = width;
    seek.classList.toggle("is-empty", !total);
    seek.setAttribute("aria-disabled", String(!total));
    seek.setAttribute("aria-valuemax", String(Math.max(1, total)));
    seek.setAttribute("aria-valuenow", String(total ? shown + 1 : 1));
    seek.setAttribute("aria-valuetext", total ? `第 ${shown + 1} 句，共 ${total} 句` : "没有内容");
    const label = p.state === "playing" ? "暂停" : p.state === "paused" ? "继续" : "开始朗读";
    setText(playLabel, label); play.setAttribute("aria-label", label);
    if (play.dataset.icon !== p.state) { play.dataset.icon = p.state; playIcon.replaceChildren(); setIcon?.(playIcon, p.state === "playing" ? "pause" : "play"); }
    play.disabled = !available || !total;
    prev.disabled = !total || p.index === 0;
    forward.disabled = !total || p.index >= total - 1;
    stop.disabled = p.state === "idle" && p.index === 0;
    setText(count, total ? `${total} 句 · ${durationLabel(estimateSeconds(p.parts, settings.rate))}` : "");
    if (input.ownerDocument.activeElement !== input && input.value !== settings.text) input.value = settings.text;
    for (const b of tabButtons) { const on = b.dataset.view === view; b.classList.toggle("is-active", on); b.setAttribute("aria-selected", String(on)); }
    listPane.hidden = view !== "list"; manualPane.hidden = view !== "manual";
    libraryTitle.hidden = view === "list" && plugin.scripts.length > 0;
    setText(tabButtons[0], plugin.scripts.length ? `朗读稿 ${plugin.scripts.length}` : "朗读稿");
    useManual.hidden = !settings.sourcePath || !settings.text.trim();
    renderList();
    for (const b of afterButtons) { const on = b.dataset.after === settings.after; b.classList.toggle("is-active", on); b.setAttribute("aria-pressed", String(on)); }
    const upNext = nextScript;
    setText(afterInfo, settings.after === "next" ? (script ? (upNext ? `接「${upNext.title}」` : "这门课最后一篇") : "手动文本读完就停") : settings.after === "loop" ? "从头再读一遍" : "读完就停");
    afterInfo.title = upNext ? upNext.title : "";
    for (const sync of ranges) sync();
    paintTimer();
    onChange?.();
  }

  // 「还剩 N 分」按分钟走；节点脱离文档后下一拍自己销毁，宿主反复重画不会攒下计时器。
  const clock = setInterval(() => { if (!root.isConnected) mount.destroy(); else if (player.deadline) paintTimer(); }, 15000);
  const mount = {
    root, paint, voices: fillVoices,
    destroy() { clearInterval(clock); plugin.mounts.delete(mount); root.remove(); },
  };
  plugin.mounts.add(mount);
  fillVoices(); paint();
  return mount;
}

module.exports = { renderPanel, summary, durationLabel };
