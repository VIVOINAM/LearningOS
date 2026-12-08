"use strict";

const { Modal, Notice, setIcon } = require("obsidian");
const { el, btn } = require("../shared/dom");
const { day } = require("../shared/date");
const core = require("./core/widgets");

const AESTHETICS = [
  { id: "spatial", name: "空间", en: "Spatial", desc: "通透液态玻璃与聚焦壁纸", swatch: "spatial" },
  { id: "swiss", name: "仪器", en: "Swiss", desc: "精密网格、高对比无衬线", swatch: "swiss" },
  { id: "editorial", name: "纸墨", en: "Editorial", desc: "暖纸衬线、编辑社刊物感", swatch: "editorial" },
  { id: "zen", name: "松墨", en: "Zen", desc: "柔和松烟青、静谧书斋", swatch: "zen" },
];

const NAV_TABS = [
  { id: "appearance", label: "外观与壁纸", icon: "palette", desc: "首页视觉主题、Windows 聚焦壁纸、玻璃通透度与画布布局。" },
  { id: "topbar", label: "顶栏与首页", icon: "layout-template", desc: "控制融合首页顶栏与卡片的显示开关，所有改动即时生效。" },
  { id: "quote", label: "每日一言", icon: "quote", desc: "联网抓取中英双语每日一句与名言，支持双语对照与中英轮替。" },
  { id: "weather", label: "天气与定位", icon: "cloud-sun", desc: "通过 Open-Meteo 获取实时气象，经纬度自动降精度至 1 公里。" },
  { id: "countdown", label: "倒计日", icon: "calendar-clock", desc: "管理考试、截止日与重要里程碑，顶栏自动展示最近一项。" },
  { id: "focus", label: "专注与目标", icon: "timer", desc: "配置番茄钟默认时长、每日专注目标与时间节律参考基准。" },
  { id: "workbench", label: "阅读与工作台", icon: "sliders-horizontal", desc: "管理课堂笔记阅读器、代码视图、练习页铺满及工作台侧栏挂件槽位。" },
];

function iconEl(parent, name, cls = "ow-icon") {
  const span = el(parent, "span", cls);
  span.setAttribute("aria-hidden", "true");
  setIcon?.(span, name);
  return span;
}

function makeGroup(parent, title) {
  const wrap = el(parent, "section", "ow-group");
  if (title) el(wrap, "div", "ow-group-title", title);
  return el(wrap, "div", "ow-group-card");
}

function makeRow(card, title, desc = "", cls = "") {
  const row = el(card, "div", `ow-row ${cls}`.trim());
  const meta = el(row, "div", "ow-row-meta");
  el(meta, "div", "ow-row-title", title);
  if (desc) el(meta, "div", "ow-row-desc", desc);
  const ctrl = el(row, "div", "ow-row-ctrl");
  return { row, meta, ctrl };
}

function makeSwitch(parent, checked, ariaLabel, onChange, disabled = false) {
  const label = el(parent, "label", "ow-switch");
  const input = el(label, "input", "ow-switch-input");
  input.type = "checkbox";
  input.checked = Boolean(checked);
  input.disabled = Boolean(disabled);
  if (ariaLabel) input.setAttribute("aria-label", ariaLabel);
  el(label, "span", "ow-switch-track");
  input.onchange = () => onChange(input.checked, input);
  return input;
}

function makeSegmented(parent, options, currentValue, onSelect, cls = "") {
  const seg = el(parent, "div", `ow-seg ${cls}`.trim());
  seg.setAttribute("role", "tablist");
  const buttons = [];
  const updateActive = (val) => {
    for (const item of buttons) {
      const on = item.value === val;
      item.el.classList.toggle("is-active", on);
      item.el.setAttribute("aria-selected", String(on));
    }
  };
  for (const opt of options) {
    const b = el(seg, "button", "ow-seg-btn", opt.label);
    b.type = "button";
    b.setAttribute("role", "tab");
    if (opt.title) b.title = opt.title;
    b.onclick = () => {
      updateActive(opt.value);
      onSelect(opt.value);
    };
    buttons.push({ value: opt.value, el: b });
  }
  updateActive(currentValue);
  return { seg, updateActive };
}

function makeSlider(card, { title, desc, min, max, step = 1, value, unit = "%", leftLabel = "", rightLabel = "", ariaLabel, disabled = false, onInput, onCommit }) {
  const row = el(card, "div", "ow-row ow-row--stack");
  const top = el(row, "div", "ow-row-top");
  const meta = el(top, "div", "ow-row-meta");
  el(meta, "div", "ow-row-title", title);
  if (desc) el(meta, "div", "ow-row-desc", desc);
  const readout = el(top, "output", "ow-slider-pill", `${value}${unit}`);

  const track = el(row, "div", "ow-slider-row");
  if (leftLabel) el(track, "span", "ow-range-end", leftLabel);
  const range = el(track, "input", "ow-wallpaper-range");
  range.type = "range";
  range.min = String(min);
  range.max = String(max);
  range.step = String(step);
  range.value = String(value);
  range.disabled = Boolean(disabled);
  if (ariaLabel) range.setAttribute("aria-label", ariaLabel);
  if (rightLabel) el(track, "span", "ow-range-end", rightLabel);

  const syncPct = () => {
    const pct = max > min ? ((Number(range.value) - min) / (max - min)) * 100 : 0;
    range.style.setProperty("--ow-range-pct", `${pct.toFixed(1)}%`);
  };
  syncPct();
  range.oninput = () => {
    const next = onInput ? onInput(Number(range.value)) : Number(range.value);
    range.value = String(next);
    readout.textContent = `${next}${unit}`;
    syncPct();
  };
  range.onchange = () => {
    const next = onInput ? onInput(Number(range.value)) : Number(range.value);
    range.value = String(next);
    readout.textContent = `${next}${unit}`;
    syncPct();
    if (onCommit) onCommit(next);
  };
  return { row, range, readout };
}

function formatAgo(ts) {
  if (!Number.isFinite(ts) || ts <= 0) return "尚未获取";
  const mins = Math.max(0, Math.round((Date.now() - ts) / 60000));
  if (mins < 1) return "刚刚更新";
  if (mins < 60) return `${mins} 分钟前更新`;
  const hrs = Math.round(mins / 60);
  return `${hrs} 小时前更新`;
}

class WidgetSettings extends Modal {
  constructor(plugin, initialTab = "appearance") {
    super(plugin.app);
    this.p = plugin;
    this.activeTab = NAV_TABS.some((t) => t.id === initialTab) ? initialTab : "appearance";
    this.unsubs = [];
  }

  pluginOf(id) {
    return this.app?.plugins?.getPlugin?.(id) || null;
  }

  activeAesthetic() {
    return this.pluginOf("dashboard-canvas")?.aesthetic || "spatial";
  }

  syncAestheticAttr() {
    if (this.root) this.root.setAttribute("data-aesthetic", this.activeAesthetic());
    if (this.badgeEl) {
      const hit = AESTHETICS.find((a) => a.id === this.activeAesthetic());
      this.badgeEl.textContent = hit ? hit.name : "空间";
    }
  }

  onOpen() {
    const root = this.contentEl;
    root.empty();
    root.classList.add("ow-settings");
    this.root = root;

    const shell = el(root, "div", "ow-shell");

    // 左侧导航栏
    const sidebar = el(shell, "aside", "ow-sidebar");
    const brand = el(sidebar, "div", "ow-brand");
    const brandTitle = el(brand, "div", "ow-brand-title");
    iconEl(brandTitle, "sparkles", "ow-brand-icon");
    el(brandTitle, "span", "", "L-OS 偏好设置");
    this.badgeEl = el(brand, "span", "ow-brand-badge", "");

    const nav = el(sidebar, "nav", "ow-nav");
    nav.setAttribute("role", "tablist");
    nav.setAttribute("aria-label", "设置分类");
    this.navButtons = new Map();
    for (const tab of NAV_TABS) {
      const b = el(nav, "button", "ow-nav-btn");
      b.type = "button";
      b.setAttribute("role", "tab");
      b.setAttribute("data-tab-id", tab.id);
      iconEl(b, tab.icon, "ow-nav-icon");
      el(b, "span", "ow-nav-label", tab.label);
      b.onclick = () => this.selectTab(tab.id);
      this.navButtons.set(tab.id, b);
    }

    // 右侧主区域
    const main = el(shell, "div", "ow-main");
    const head = el(main, "header", "ow-pane-head");
    this.paneTitle = el(head, "h2", "ow-pane-title", "");
    this.paneDesc = el(head, "p", "ow-pane-desc", "");

    this.paneBody = el(main, "div", "ow-pane-body");

    const actions = el(main, "footer", "ow-actions");
    const statusWrap = el(actions, "div", "ow-status-wrap");
    el(statusWrap, "span", "ow-status-dot");
    this.state = el(statusWrap, "span", "ow-save-state", "修改即自动保存");
    this.state.setAttribute("role", "status");
    btn(actions, "关闭", () => this.close(), "ow-primary");

    this.syncAestheticAttr();
    const dc = this.pluginOf("dashboard-canvas");
    if (dc?.onAestheticChange) {
      this.unsubs.push(dc.onAestheticChange(() => {
        this.syncAestheticAttr();
        if (this.activeTab === "appearance") this.renderActivePane();
      }));
    }
    const wsRef = this.app?.workspace?.on?.("l-os-widgets:changed", () => {
      if (this.activeTab === "quote" && this.paintQuotePreview) this.paintQuotePreview();
      if (this.activeTab === "weather" && this.paintWeatherPreview) this.paintWeatherPreview();
    });
    if (wsRef) this.unsubs.push(() => this.app?.workspace?.offref?.(wsRef));

    this.selectTab(this.activeTab);
  }

  onClose() {
    for (const fn of this.unsubs) {
      try { fn(); } catch { /* ignore */ }
    }
    this.unsubs = [];
    this.paintQuotePreview = null;
    this.paintWeatherPreview = null;
    this.contentEl.empty();
  }

  selectTab(id) {
    this.activeTab = id;
    for (const [key, b] of this.navButtons.entries()) {
      const on = key === id;
      b.classList.toggle("is-active", on);
      b.setAttribute("aria-selected", String(on));
    }
    const meta = NAV_TABS.find((t) => t.id === id) || NAV_TABS[0];
    this.paneTitle.textContent = meta.label;
    this.paneDesc.textContent = meta.desc;
    this.renderActivePane();
  }

  renderActivePane() {
    this.paintQuotePreview = null;
    this.paintWeatherPreview = null;
    this.paneBody.replaceChildren();
    this.paneBody.scrollTop = 0;
    const map = {
      appearance: () => this.renderAppearance(this.paneBody),
      topbar: () => this.renderTopbar(this.paneBody),
      quote: () => this.renderQuote(this.paneBody),
      weather: () => this.renderWeather(this.paneBody),
      countdown: () => this.renderCountdown(this.paneBody),
      focus: () => this.renderFocus(this.paneBody),
      workbench: () => this.renderWorkbench(this.paneBody),
    };
    (map[this.activeTab] || map.appearance)();
  }

  async commit(message = "已保存") {
    try {
      await this.p.save();
      this.p.notifyChanged();
      if (this.state) this.state.textContent = message;
    } catch (error) {
      if (this.state) this.state.textContent = `未保存：${error.message}`;
    }
  }

  /* ===================== 1. 外观与壁纸 ===================== */

  renderAppearance(host) {
    const dc = this.pluginOf("dashboard-canvas");
    if (dc) {
      const themeCard = makeGroup(host, "首页视觉美学");
      const grid = el(themeCard, "div", "ow-theme-grid");
      const current = dc.aesthetic || "spatial";
      for (const a of AESTHETICS) {
        const tile = el(grid, "button", `ow-theme-tile is-${a.swatch}${current === a.id ? " is-active" : ""}`);
        tile.type = "button";
        tile.setAttribute("aria-pressed", String(current === a.id));
        const preview = el(tile, "div", `ow-theme-swatch is-${a.swatch}`);
        el(preview, "span", "ow-swatch-bar");
        el(preview, "span", "ow-swatch-card");
        el(preview, "span", "ow-swatch-dot");
        const textWrap = el(tile, "div", "ow-theme-meta");
        const head = el(textWrap, "div", "ow-theme-name-row");
        el(head, "strong", "", a.name);
        el(head, "span", "ow-theme-en", a.en);
        el(textWrap, "div", "ow-theme-desc", a.desc);
        tile.onclick = async () => {
          await dc.setAesthetic?.(a.id, false);
          this.syncAestheticAttr();
          if (this.state) this.state.textContent = `已切换至「${a.name}」风格`;
          this.renderActivePane();
        };
      }
    }

    const wallCard = makeGroup(host, "背景壁纸与液态玻璃");
    const w = this.p.data.wallpaper;
    const poolCount = this.p.wallpaperPoolCount || 0;
    const wallDesc = poolCount > 0
      ? `本地聚焦图库已识别 ${poolCount} 张横版高清图，每天自动切换，不上传任何数据。`
      : "读取 Windows 桌面聚焦本地缓存；未检测到图库时自动优雅退回渐变背景。";

    let visSlider = null;
    const onRow = makeRow(wallCard, "使用 Windows 聚焦壁纸", wallDesc);
    makeSwitch(onRow.ctrl, w.on, "使用 Windows 聚焦图片作为背景", (checked) => {
      w.on = checked;
      if (visSlider) visSlider.range.disabled = !checked;
      this.commit(checked ? "已开启聚焦壁纸" : "已关闭聚焦壁纸").then(() => this.p.applyWallpaper());
    });

    const allRow = makeRow(
      wallCard,
      "所有风格均透出壁纸",
      "默认仅在「空间」玻璃风格下透出壁纸；开启后在「松墨 / 纸墨 / 仪器」下也可隐约透出底图。"
    );
    makeSwitch(allRow.ctrl, w.allAesthetics, "所有视觉风格均透出壁纸", (checked) => {
      w.allAesthetics = checked;
      this.p.applyWallpaperMode();
      this.commit("壁纸作用范围已更新");
    });

    visSlider = makeSlider(wallCard, {
      title: "背景图可见度",
      desc: "数值越高，壁纸越清晰；设为 0% 时完全被底色遮罩盖住。",
      min: 0,
      max: 100,
      value: core.wallpaperVisibility(w.visibility),
      unit: "%",
      leftLabel: "隐约",
      rightLabel: "清晰",
      ariaLabel: "背景图可见度百分比",
      disabled: !w.on,
      onInput: (val) => {
        const p = core.wallpaperVisibility(val);
        w.visibility = p;
        this.p.applyWallpaperVisibility();
        return p;
      },
      onCommit: () => this.commit("背景可见度已保存"),
    });

    makeSlider(wallCard, {
      title: "玻璃浓度",
      desc: "调节卡片底面透明度：左侧更通透，右侧更接近实心卡片，同时保持文字清晰可读。",
      min: 0,
      max: 100,
      value: core.glassTint(w.glassTint),
      unit: "%",
      leftLabel: "极清透",
      rightLabel: "全着色",
      ariaLabel: "玻璃浓度：0 极清透，100 全着色",
      onInput: (val) => {
        const p = core.glassTint(val);
        w.glassTint = p;
        this.p.applyGlassTint();
        return p;
      },
      onCommit: () => this.commit("玻璃浓度已保存"),
    });

    makeSlider(wallCard, {
      title: "磨砂模糊强度",
      desc: "控制空间玻璃卡片背后的高斯模糊半径（仅在开启模糊的玻璃主题下生效）。",
      min: 0,
      max: 40,
      value: core.glassBlurPx(w.blurPx),
      unit: "px",
      leftLabel: "锐利",
      rightLabel: "柔焦",
      ariaLabel: "磨砂模糊强度像素",
      onInput: (val) => {
        const p = core.glassBlurPx(val);
        w.blurPx = p;
        this.p.applyGlassBlur();
        return p;
      },
      onCommit: () => this.commit("模糊强度已保存"),
    });

    const actRow = makeRow(wallCard, "切换当前壁纸", "手动挑出的壁纸仅当日有效，次日自动恢复每日轮换。");
    btn(actRow.ctrl, "换一张", async () => {
      if (!w.on) { new Notice("请先开启聚焦壁纸"); return; }
      const before = this.p.wallpaperPath;
      w.shiftDay = day();
      w.shift = (Math.trunc(Number(w.shift)) || 0) + 1;
      this.p.applyWallpaper();
      if (!this.p.wallpaperPath) { new Notice("未找到可用的 Windows 聚焦横版图片"); return; }
      if (this.p.wallpaperPath === before) { new Notice("聚焦缓存里目前只有这一张横版图"); return; }
      await this.commit("已切换至下一张壁纸");
    }, "ow-quiet");
    btn(actRow.ctrl, "恢复今日默认", async () => {
      w.shift = 0;
      w.shiftDay = "";
      this.p.applyWallpaper();
      await this.commit("已恢复今日默认壁纸");
    }, "ow-ghost");

    if (dc) {
      const layoutCard = makeGroup(host, "画布与一屏布局");
      const lockRow = makeRow(
        layoutCard,
        "锁定一屏视图",
        "锁定后首页采用 6 面自适应一屏零滚动网格；解锁后可自由拖动与缩放各模块。"
      );
      makeSwitch(lockRow.ctrl, dc.locked, "锁定一屏视图", async () => {
        await dc.toggleLock?.();
        if (this.state) this.state.textContent = dc.locked ? "已锁定一屏视图" : "已进入自由编辑布局";
      });
      const resetRow = makeRow(layoutCard, "重置画布默认坐标", "将自由编辑模式下的面板位置恢复为初始三列黄金比例。");
      btn(resetRow.ctrl, "重置布局", async () => {
        await dc.resetLayout?.();
        if (this.state) this.state.textContent = "已重置画布布局";
      }, "ow-quiet");
    }
  }

  /* ===================== 2. 顶栏与首页 ===================== */

  renderTopbar(host) {
    const hub = this.pluginOf("sidebar-hub");
    const home = this.p.data.home;

    const greetCard = makeGroup(host, "氛围顶栏与问候");
    if (hub?.settings) {
      const nameRow = makeRow(greetCard, "个人称呼", "显示在首页左上角实时问候语中，如「晚上好，攀越」。");
      const input = el(nameRow.ctrl, "input", "ow-input ow-input-sm");
      input.value = hub.settings.hero?.name || "攀越";
      input.placeholder = "你的昵称";
      input.setAttribute("aria-label", "个人称呼");
      input.onchange = async () => {
        hub.settings.hero = hub.settings.hero || {};
        hub.settings.hero.name = input.value.trim().slice(0, 24) || "攀越";
        input.value = hub.settings.hero.name;
        await hub.saveSettings?.();
        this.p.notifyChanged();
        if (this.state) this.state.textContent = "称呼已保存";
      };
    }

    const toggleHome = (card, title, desc, key, aria) => {
      const row = makeRow(card, title, desc);
      makeSwitch(row.ctrl, home[key], aria || title, (checked) => {
        home[key] = checked;
        this.commit();
      });
    };

    toggleHome(greetCard, "显示问候标题", "关闭后顶栏左上角仅保留简洁的日期与学期脉冲。", "showGreeting");
    const dateRow = makeRow(greetCard, "显示日期与星期", "在首页副标题及工作台左栏时钟下方展示今日日期。");
    makeSwitch(dateRow.ctrl, this.p.data.clock.date, "显示日期那一行", (checked) => {
      this.p.data.clock.date = checked;
      this.commit();
    });
    toggleHome(greetCard, "显示学期第几周", "根据课表自动计算并在日期后标注「第 N 周」。", "showWeek");
    toggleHome(greetCard, "顶栏显示美学直切器", "关闭后隐藏顶栏右侧「仪器 / 纸墨 / 空间 / 松墨」胶囊条，可在偏好设置里随时切换。", "showAestheticSwitch");

    const widgetCard = makeGroup(host, "模块显示开关");
    const widgetToggle = (id, title, desc) => {
      const entry = this.p.data.order.find((e) => e.id === id);
      if (!entry) return;
      const row = makeRow(widgetCard, title, desc);
      makeSwitch(row.ctrl, entry.on, `显示${core.LABELS[id]}挂件`, (checked) => {
        entry.on = checked;
        this.commit();
        if (id === "weather" && checked && this.p.weatherWanted()) {
          this.p.fetchWeather().catch(() => {});
        }
        if (id === "quote" && checked && this.p.data.quote.online) {
          this.p.fetchQuote(false).catch(() => {});
        }
      });
    };

    widgetToggle("clock", "显示实时时钟", "在首页顶栏右侧及工作台显示 24 小时制等宽时钟。");
    const secRow = makeRow(widgetCard, "时钟显示秒数", "开启后时钟以 HH:MM:SS 显示每秒跳动（融合首页与工作台同步生效）。");
    makeSwitch(secRow.ctrl, this.p.data.clock.seconds, "显示秒", (checked) => {
      this.p.data.clock.seconds = checked;
      this.commit();
    });
    widgetToggle("quote", "显示每日一言", "在首页顶栏正中展示双语 / 轮替名言，悬停可展开完整卡片。");
    widgetToggle("weather", "显示实时天气", "在首页顶栏与工作台页头显示当地气温与天气图标。");
    widgetToggle("countdown", "显示倒计日", "在首页顶栏副标题展示最近一个未过期倒计日，并在工作台左栏列出。");

    const cardGroup = makeGroup(host, "首页卡片偏好");
    const archiveRow = makeRow(cardGroup, "档案卡片默认页签", "打开首页时，中下栏「04 档案」默认展示的目录。");
    makeSegmented(
      archiveRow.ctrl,
      [{ value: "evals", label: "评估文件" }, { value: "books", label: "自编教材" }],
      home.defaultArchiveTab,
      (v) => { home.defaultArchiveTab = v; this.commit(); }
    );

    const courseRow = makeRow(cardGroup, "学业中枢课程快达数量", "左栏底部课程快捷瓷砖一次展示的课程上限。");
    makeSegmented(
      courseRow.ctrl,
      [{ value: 4, label: "4 门主课" }, { value: 8, label: "全部本学期" }],
      home.courseLimit,
      (v) => { home.courseLimit = v; this.commit(); }
    );

    const heatRow = makeRow(cardGroup, "时间节律热力图跨度", "右下栏「05 时间节律」展示的近几周活跃网格。");
    makeSegmented(
      heatRow.ctrl,
      [{ value: 12, label: "12 周" }, { value: 16, label: "16 周" }, { value: 20, label: "20 周" }],
      home.heatWeeks,
      (v) => { home.heatWeeks = v; this.commit(); }
    );
  }

  /* ===================== 3. 每日一言（联网双语引擎） ===================== */

  renderQuote(host) {
    const q = this.p.data.quote;

    // 实时双语预览卡
    const previewCard = el(host, "div", "ow-quote-preview");
    const previewTop = el(previewCard, "div", "ow-quote-preview-top");
    const badge = el(previewTop, "span", "ow-pill-tag", "");
    const cacheInfo = el(previewTop, "span", "ow-quote-cache-meta", "");
    const primaryEl = el(previewCard, "div", "ow-quote-preview-primary", "");
    const secondaryEl = el(previewCard, "div", "ow-quote-preview-secondary", "");
    const previewActions = el(previewCard, "div", "ow-quote-preview-actions");

    const paintPreview = () => {
      const cur = this.p.currentQuote();
      const fmt = cur.formatted;
      const srcLabel = core.QUOTE_SOURCE_BADGES[fmt.source] || fmt.source || "精选双语";
      badge.textContent = srcLabel;
      const cacheCount = (this.p.data.quote.cache || []).length;
      cacheInfo.textContent = cur.fetching
        ? "正在联网抓取…"
        : `第 ${cur.index + 1}/${Math.max(1, cur.total)} 条 · 联网缓存 ${cacheCount} 条`;
      primaryEl.textContent = fmt.primary || "暂无语录";
      if (fmt.secondary) {
        secondaryEl.textContent = fmt.secondary;
        secondaryEl.hidden = false;
      } else if (fmt.fullEn && fmt.fullZh) {
        secondaryEl.textContent = fmt.activeLang === "en" ? fmt.fullZh : fmt.fullEn;
        secondaryEl.hidden = false;
      } else {
        secondaryEl.textContent = "";
        secondaryEl.hidden = true;
      }
    };
    this.paintQuotePreview = paintPreview;
    paintPreview();

    btn(previewActions, "下一句", () => {
      this.p.nextQuote();
      paintPreview();
    }, "ow-quiet");

    const fetchBtn = btn(previewActions, "联网抓取新句", async () => {
      fetchBtn.disabled = true;
      cacheInfo.textContent = "正在联网抓取…";
      try {
        await this.p.fetchQuote(true);
        paintPreview();
        if (this.state) this.state.textContent = "已抓取新语录";
      } catch (err) {
        new Notice(`抓取失败：${err.message || err}`);
        paintPreview();
      } finally {
        fetchBtn.disabled = false;
      }
    }, "ow-quiet");

    btn(previewActions, "复制全文", async () => {
      const fmt = this.p.currentQuote().formatted;
      const lines = [fmt.fullEn, fmt.fullZh].filter(Boolean);
      const out = lines.length ? lines.join("\n") + (fmt.author ? `\n—— ${fmt.author}` : "") : fmt.primary;
      try {
        await navigator.clipboard?.writeText?.(out);
        new Notice("已复制语录");
      } catch {
        new Notice("复制失败");
      }
    }, "ow-ghost");

    const modeCard = makeGroup(host, "联网与双语呈现");
    const onlineRow = makeRow(
      modeCard,
      "启用联网抓取",
      "每天自动获取新鲜中英双语每日一句与全球名言并本地缓存；断网时自动无缝使用缓存与内置双语精选。"
    );
    makeSwitch(onlineRow.ctrl, q.online, "启用每日一言联网抓取", (checked) => {
      q.online = checked;
      this.commit(checked ? "已开启联网抓取" : "已切换为离线语录").then(() => {
        if (checked) this.p.fetchQuote(false).then(paintPreview).catch(() => {});
        else paintPreview();
      });
    });

    const dispRow = makeRow(
      modeCard,
      "语言显示模式",
      "「双语对照」在顶栏以紧凑双行呈现中英翻译对照；「中英轮替」每次切换交替呈现中英文（悬停均可见完整双语）。"
    );
    makeSegmented(
      dispRow.ctrl,
      core.QUOTE_DISPLAY_MODES.map((m) => ({ value: m, label: core.QUOTE_DISPLAY_LABELS[m] })),
      q.displayMode,
      (v) => {
        q.displayMode = v;
        this.commit("语言模式已切换").then(paintPreview);
      }
    );

    const srcRow = makeRow(modeCard, "内容抓取源", "智能双语混合扇贝/词霸每日精译、一言中文文学诗词与 DummyJSON 英文名言自动翻译。");
    const srcSel = el(srcRow.ctrl, "select", "ow-select");
    srcSel.setAttribute("aria-label", "每日一言内容源");
    for (const key of core.QUOTE_SOURCES) {
      const opt = el(srcSel, "option", "", core.QUOTE_SOURCE_LABELS[key]);
      opt.value = key;
      if (q.source === key) opt.selected = true;
    }
    srcSel.onchange = () => {
      q.source = srcSel.value;
      this.commit("抓取源已保存").then(() => {
        paintPreview();
        if (q.online && q.source !== "custom") this.p.fetchQuote(true).then(paintPreview).catch(() => {});
      });
    };

    const rotRow = makeRow(modeCard, "自动轮换频率", "长时间学习时按间隔自动切到下一句（设为关闭则按日固定，点击随时可换）。");
    makeSegmented(
      rotRow.ctrl,
      [
        { value: 0, label: "关闭" },
        { value: 15, label: "15 分" },
        { value: 30, label: "30 分" },
        { value: 60, label: "60 分" },
      ],
      q.autoRotateMinutes,
      (v) => { q.autoRotateMinutes = v; this.commit(); }
    );

    const clearRow = makeRow(modeCard, "管理联网缓存", "清空本地已缓存的联网语录，下次将重新抓取全新句子。");
    btn(clearRow.ctrl, "清空缓存", async () => {
      q.cache = [];
      q.lastFetchDay = "";
      this.p.quoteCursor = 0;
      await this.commit("语录缓存已清空");
      paintPreview();
    }, "ow-ghost");

    const customCard = makeGroup(host, "自定义语录库");
    const customWrap = el(customCard, "div", "ow-row ow-row--stack");
    el(customWrap, "div", "ow-row-desc", "每行一句；支持用竖线分隔写双语，例如：Stay hungry, stay foolish. | 求知若饥，虚心若愚。——Steve Jobs。清空后恢复默认。");
    const area = el(customWrap, "textarea", "ow-textarea");
    area.value = q.lines.join("\n");
    area.rows = 5;
    area.setAttribute("aria-label", "语录，每行一句");
    area.onchange = () => {
      const lines = area.value.split("\n").map((line) => line.trim()).filter(Boolean).slice(0, 200);
      q.lines = lines.length ? lines : core.DEFAULT_QUOTES.slice();
      area.value = q.lines.join("\n");
      this.commit(lines.length ? "自定义语录已保存" : "清空后恢复了默认几句").then(paintPreview);
    };
  }

  /* ===================== 4. 天气与定位 ===================== */

  renderWeather(host) {
    const w = this.p.data.weather;

    const preview = el(host, "div", "ow-wx-preview");
    const wxLeft = el(preview, "div", "ow-wx-preview-left");
    const wxArtHost = el(wxLeft, "div", "ow-wx-preview-art");
    const wxInfo = el(wxLeft, "div", "ow-wx-preview-info");
    const wxTemp = el(wxInfo, "div", "ow-wx-preview-temp", "");
    const wxSub = el(wxInfo, "div", "ow-wx-preview-sub", "");
    const wxRight = el(preview, "div", "ow-wx-preview-right");

    const paintWeather = () => {
      wxArtHost.replaceChildren();
      const cache = this.p.data.weather.cache;
      if (cache) {
        this.p.weatherArt(wxArtHost, cache.code, this.p.weatherMoves());
        wxTemp.textContent = `${cache.temp}°`;
        const parts = [core.weatherText(cache.code), this.p.data.weather.place || "未命名", formatAgo(cache.at)];
        wxSub.textContent = parts.filter(Boolean).join(" · ");
      } else {
        wxTemp.textContent = "--°";
        wxSub.textContent = this.p.weatherError || "尚未获取天气，请选择城市或填写经纬度";
      }
    };
    this.paintWeatherPreview = paintWeather;
    paintWeather();

    const refreshBtn = btn(wxRight, "立即刷新", async () => {
      refreshBtn.disabled = true;
      try {
        await this.p.fetchWeather(true);
        paintWeather();
        await this.commit("天气已更新");
      } catch (e) {
        new Notice(e.message || String(e));
        paintWeather();
      } finally {
        refreshBtn.disabled = false;
      }
    }, "ow-quiet");

    const presetCard = makeGroup(host, "快捷城市");
    const presetRow = el(presetCard, "div", "ow-chip-grid");
    let placeInput = null;
    let latInput = null;
    let lonInput = null;
    for (const city of core.CITY_PRESETS) {
      const chip = el(presetRow, "button", `ow-city-chip${w.place === city.name ? " is-active" : ""}`, city.name);
      chip.type = "button";
      chip.onclick = async () => {
        w.place = city.name;
        w.lat = city.lat;
        w.lon = city.lon;
        w.cache = null;
        if (placeInput) placeInput.value = city.name;
        if (latInput) latInput.value = String(city.lat);
        if (lonInput) lonInput.value = String(city.lon);
        for (const c of presetRow.querySelectorAll(".ow-city-chip")) c.classList.toggle("is-active", c === chip);
        await this.commit(`已定位至 ${city.name}`);
        this.p.fetchWeather(true).then(paintWeather).catch((e) => new Notice(e.message));
      };
    }

    const cfgCard = makeGroup(host, "坐标与显示");
    const placeRow = makeRow(cfgCard, "显示地名", "仅用于界面展示，不会发送给天气接口。");
    placeInput = el(placeRow.ctrl, "input", "ow-input ow-input-sm");
    placeInput.value = w.place || "";
    placeInput.placeholder = "例如：米兰";
    placeInput.setAttribute("aria-label", "地名（只用于显示）");
    placeInput.onchange = () => {
      w.place = placeInput.value.trim().slice(0, 24);
      this.commit().then(paintWeather);
    };

    const coordRow = makeRow(cfgCard, "经纬度", "自动截断到两位小数（约 1 公里精度）再请求 Open-Meteo。");
    const coordWrap = el(coordRow.ctrl, "div", "ow-coord-pair");
    latInput = el(coordWrap, "input", "ow-input ow-input-xs");
    latInput.value = w.lat === null ? "" : String(w.lat);
    latInput.placeholder = "纬度 45.46";
    latInput.setAttribute("aria-label", "纬度");
    lonInput = el(coordWrap, "input", "ow-input ow-input-xs");
    lonInput.value = w.lon === null ? "" : String(w.lon);
    lonInput.placeholder = "经度 9.19";
    lonInput.setAttribute("aria-label", "经度");
    const applyCoords = () => {
      const a = core.roundCoord(latInput.value);
      const o = core.roundCoord(lonInput.value);
      if (a === null || o === null || Math.abs(a) > 90 || Math.abs(o) > 180) {
        new Notice("经纬度需要是数字，纬度 ±90、经度 ±180。");
        return;
      }
      w.lat = a;
      w.lon = o;
      w.cache = null;
      latInput.value = String(a);
      lonInput.value = String(o);
      this.commit("坐标已保存").then(() => this.p.fetchWeather(true).then(paintWeather).catch((e) => new Notice(e.message)));
    };
    latInput.onchange = applyCoords;
    lonInput.onchange = applyCoords;

    const condRow = makeRow(cfgCard, "顶栏显示天气状况文字", "开启后显示如「0° 晴 · 米兰」；关闭则更紧凑，如「0° 米兰」。");
    makeSwitch(condRow.ctrl, w.showCondition, "顶栏显示天气状况文字", (checked) => {
      w.showCondition = checked;
      this.commit();
    });

    const minRow = makeRow(cfgCard, "自动刷新间隔", "后台静默更新周期（10–720 分钟）。");
    const minutes = el(minRow.ctrl, "input", "ow-input ow-number");
    minutes.type = "number";
    minutes.min = "10";
    minutes.max = "720";
    minutes.value = String(w.refreshMinutes);
    minutes.setAttribute("aria-label", "刷新间隔（分钟）");
    el(minRow.ctrl, "span", "ow-unit", "分钟");
    minutes.onchange = () => {
      const value = Number(minutes.value);
      if (!Number.isInteger(value) || value < 10 || value > 720) {
        minutes.value = String(w.refreshMinutes);
        new Notice("请输入 10 到 720 之间的整数分钟。");
        return;
      }
      w.refreshMinutes = value;
      this.commit();
    };
  }

  /* ===================== 5. 倒计日 ===================== */

  renderCountdown(host) {
    const cd = this.p.data.countdown;
    const card = makeGroup(host, "重要日程与倒计日");
    const list = el(card, "div", "ow-count-editor");

    const draw = () => {
      list.replaceChildren();
      cd.items.forEach((item, index) => {
        const row = el(list, "div", "ow-count-edit-row");
        const days = core.daysUntil(item.date);
        const badge = el(
          row,
          "span",
          `ow-cd-badge${days !== null && days < 0 ? " is-past" : days !== null && days <= 7 ? " is-near" : ""}`,
          core.countdownLabel(days)
        );
        const name = el(row, "input", "ow-input");
        name.value = item.name;
        name.placeholder = "例如：期末考试";
        name.setAttribute("aria-label", "倒计日名称");
        name.onchange = () => {
          item.name = name.value.trim().slice(0, 40);
          this.commit();
        };
        const date = el(row, "input", "ow-input ow-input-date");
        date.type = "date";
        date.value = item.date;
        date.min = "0001-01-01";
        date.max = "9999-12-31";
        date.setAttribute("aria-label", "倒计日日期");
        date.onchange = () => {
          if (!core.validDate(date.value)) {
            date.value = item.date;
            new Notice("请选择有效日期。");
            return;
          }
          item.date = date.value;
          const nextDays = core.daysUntil(item.date);
          badge.textContent = core.countdownLabel(nextDays);
          badge.className = `ow-cd-badge${nextDays !== null && nextDays < 0 ? " is-past" : nextDays !== null && nextDays <= 7 ? " is-near" : ""}`;
          this.commit();
        };
        const delBtn = btn(row, "删除", () => {
          cd.items.splice(index, 1);
          draw();
          this.commit("已删除");
        }, "ow-ghost ow-danger-text");
        delBtn.setAttribute("aria-label", `删除 ${item.name || "倒计日"}`);
      });
      if (!cd.items.length) {
        el(list, "div", "ow-empty-note", "还没有倒计日。点击下方按钮添加一条，如「期末考 · 2027-01-15」。");
      }
    };
    draw();

    const footRow = makeRow(card, "添加新倒计日", "首页顶栏会自动挑选距离今天最近的未过期日程。");
    btn(footRow.ctrl, "＋ 添加一条", () => {
      if (cd.items.length >= 20) { new Notice("最多 20 条倒计日。"); return; }
      cd.items.push({ name: "新日程", date: day() });
      draw();
      this.commit();
    }, "ow-quiet");

    const maxCard = makeGroup(host, "展示上限");
    const maxRow = makeRow(maxCard, "工作台左栏最多展示条数", "在 L-OS 工作台侧栏挂件中最多列出的倒计日数量（1–8 条）。");
    const count = el(maxRow.ctrl, "input", "ow-input ow-number");
    count.type = "number";
    count.min = "1";
    count.max = "8";
    count.value = String(cd.max);
    count.setAttribute("aria-label", "左栏最多显示几条倒计日");
    el(maxRow.ctrl, "span", "ow-unit", "条");
    count.onchange = () => {
      const value = Number(count.value);
      if (!Number.isInteger(value) || value < 1 || value > 8) {
        count.value = String(cd.max);
        new Notice("请输入 1 到 8 之间的整数。");
        return;
      }
      cd.max = value;
      this.commit();
    };
  }

  /* ===================== 6. 专注与目标 ===================== */

  renderFocus(host) {
    const focus = this.pluginOf("l-os-focus");
    const hub = this.pluginOf("sidebar-hub");
    const home = this.p.data.home;

    if (focus?.settings && focus?.setSettings) {
      const fSettings = focus.settings();
      const timerCard = makeGroup(host, "番茄钟默认时长");

      const focusRow = makeRow(timerCard, "专注时长", "启动新番茄钟时的默认分钟数（5–120 分钟）。");
      const focusInput = el(focusRow.ctrl, "input", "ow-input ow-number");
      focusInput.type = "number";
      focusInput.min = "5";
      focusInput.max = "120";
      focusInput.value = String(fSettings.focusMinutes ?? 25);
      focusInput.setAttribute("aria-label", "默认专注时长（分钟）");
      el(focusRow.ctrl, "span", "ow-unit", "分钟");
      const focusPresets = el(timerCard, "div", "ow-preset-strip");
      for (const m of [25, 45, 50, 60]) {
        const b = el(focusPresets, "button", `ow-city-chip${Number(focusInput.value) === m ? " is-active" : ""}`, `${m} 分`);
        b.type = "button";
        b.onclick = async () => {
          focusInput.value = String(m);
          for (const x of focusPresets.querySelectorAll(".ow-city-chip")) x.classList.toggle("is-active", x === b);
          await focus.setSettings({ focusMinutes: m });
          if (this.state) this.state.textContent = `专注时长已设为 ${m} 分钟`;
        };
      }
      focusInput.onchange = async () => {
        const val = Math.round(Number(focusInput.value));
        if (!Number.isFinite(val) || val < 5 || val > 120) {
          focusInput.value = String(focus.settings().focusMinutes ?? 25);
          new Notice("专注时长需在 5 到 120 分钟之间。");
          return;
        }
        await focus.setSettings({ focusMinutes: val });
        if (this.state) this.state.textContent = `专注时长已设为 ${val} 分钟`;
      };

      const breakRow = makeRow(timerCard, "休息时长", "番茄结束后的默认休息分钟数（1–45 分钟）。");
      makeSegmented(
        breakRow.ctrl,
        [{ value: 5, label: "5 分" }, { value: 10, label: "10 分" }, { value: 15, label: "15 分" }],
        [5, 10, 15].includes(fSettings.breakMinutes) ? fSettings.breakMinutes : 5,
        async (m) => {
          await focus.setSettings({ breakMinutes: m });
          if (this.state) this.state.textContent = `休息时长已设为 ${m} 分钟`;
        }
      );
    }

    const goalCard = makeGroup(host, "每日节律目标");
    if (hub?.settings) {
      const goalRow = makeRow(goalCard, "每日专注目标", "首页「05 时间节律」今日专注进度条的满额目标（30–480 分钟）。");
      const goalInput = el(goalRow.ctrl, "input", "ow-input ow-number");
      goalInput.type = "number";
      goalInput.min = "30";
      goalInput.max = "480";
      goalInput.step = "15";
      goalInput.value = String(hub.settings.dailyGoalMinutes || 150);
      goalInput.setAttribute("aria-label", "每日专注目标分钟数");
      el(goalRow.ctrl, "span", "ow-unit", "分钟");
      goalInput.onchange = async () => {
        const val = Math.round(Number(goalInput.value));
        if (!Number.isFinite(val) || val < 30 || val > 480) {
          goalInput.value = String(hub.settings.dailyGoalMinutes || 150);
          new Notice("每日专注目标需在 30 到 480 分钟之间。");
          return;
        }
        hub.settings.dailyGoalMinutes = val;
        await hub.saveSettings?.();
        this.p.notifyChanged();
        if (this.state) this.state.textContent = `每日专注目标已设为 ${val} 分钟`;
      };
    }

    const actRow = makeRow(goalCard, "每日活跃参考基线", "首页「今日活跃（Obsidian 运行）」进度条 100% 对应的时长（60–720 分钟）。");
    const actInput = el(actRow.ctrl, "input", "ow-input ow-number");
    actInput.type = "number";
    actInput.min = "60";
    actInput.max = "720";
    actInput.step = "30";
    actInput.value = String(home.activeGoalMinutes);
    actInput.setAttribute("aria-label", "每日活跃参考分钟数");
    el(actRow.ctrl, "span", "ow-unit", "分钟");
    actInput.onchange = () => {
      const val = Math.round(Number(actInput.value));
      if (!Number.isFinite(val) || val < 60 || val > 720) {
        actInput.value = String(home.activeGoalMinutes);
        new Notice("活跃参考基线需在 60 到 720 分钟之间。");
        return;
      }
      home.activeGoalMinutes = val;
      this.commit();
    };
  }

  /* ===================== 7. 阅读与工作台 ===================== */

  renderWorkbench(host) {
    const wb = this.pluginOf("l-os-workbench");
    const code = this.pluginOf("l-os-code");

    if (wb?.data || code?.data) {
      const readCard = makeGroup(host, "阅读器与学习视图");

      if (wb?.data) {
        const pagedRow = makeRow(readCard, "课堂笔记默认左右翻页阅读", "打开课堂笔记时自动进入一屏一页横向翻页模式；关闭则回到上下滚动。");
        makeSwitch(pagedRow.ctrl, wb.data.noteReading?.paged !== false, "课堂笔记默认左右翻页阅读", async (checked) => {
          wb.data.noteReading = wb.data.noteReading || {};
          wb.data.noteReading.paged = checked;
          await wb.save?.();
          if (this.state) this.state.textContent = checked ? "已开启默认翻页阅读" : "已切换为上下滚动";
        });

        const pracRow = makeRow(readCard, "互动练习默认铺满一屏", "进入互动题组或应试模板时自动收起外框留出最大作答视野（Esc 可退出）。");
        makeSwitch(pracRow.ctrl, wb.data.practiceFull !== false, "互动练习默认铺满一屏", async (checked) => {
          wb.data.practiceFull = checked;
          await wb.save?.();
          if (this.state) this.state.textContent = "互动练习偏好已保存";
        });

        const labRow = makeRow(readCard, "研读实验室默认铺满一屏", "进入交互实验台时默认全屏铺满显示。");
        makeSwitch(labRow.ctrl, wb.data.studyLabFull !== false, "研读实验室默认铺满一屏", async (checked) => {
          wb.data.studyLabFull = checked;
          await wb.save?.();
          if (this.state) this.state.textContent = "研读实验室偏好已保存";
        });

        const sortRow = makeRow(readCard, "课堂笔记列表排序", "在工作台「课堂笔记 / 总结笔记」中各课笔记的排列方向。");
        makeSegmented(
          sortRow.ctrl,
          [{ value: "desc", label: "最新在前" }, { value: "asc", label: "按时间正序" }],
          wb.data.summaryOrder === "asc" ? "asc" : "desc",
          async (val) => {
            wb.data.summaryOrder = val;
            await wb.save?.();
            await wb.refresh?.();
            if (this.state) this.state.textContent = "笔记排序已保存";
          }
        );
      }

      if (code?.data) {
        const wrapRow = makeRow(readCard, "MATLAB 代码视图自动折行", "阅读课程 .m 脚本时自动按缩进折行，关闭则横向滚动。");
        makeSwitch(wrapRow.ctrl, code.data.wrap !== false, "MATLAB 代码视图自动折行", async (checked) => {
          if (typeof code.toggleWrap === "function" && Boolean(code.data.wrap) !== checked) {
            await code.toggleWrap();
          } else {
            code.data.wrap = checked;
            await code.saveData?.(code.data);
          }
          if (this.state) this.state.textContent = checked ? "代码长行已开启折行" : "代码长行改为横向滚动";
        });
      }
    }

    // 保留 L-OS 二级工作台左栏槽位排序（高级设置）
    const railCard = makeGroup(host, "L-OS 二级工作台 · 左栏挂件槽位");
    el(railCard, "div", "ow-rail-note", "控制进入「课程 / 课表 / 练习」等 L-OS 二级控制台视图时，左侧栏与页头挂件的摆放位置与先后顺序。");
    const orderHost = el(railCard, "div", "ow-order");
    const drawOrder = () => {
      orderHost.replaceChildren();
      this.p.data.order.forEach((entry, index) => {
        const row = el(orderHost, "div", "ow-order-row");
        const label = el(row, "div", "ow-order-label");
        makeSwitch(label, entry.on, `侧栏显示${core.LABELS[entry.id]}`, (checked) => {
          entry.on = checked;
          this.commit();
        });
        el(label, "span", "ow-order-name", core.LABELS[entry.id]);

        const move = (delta) => {
          const to = index + delta;
          if (to < 0 || to >= this.p.data.order.length) return;
          const list = this.p.data.order;
          [list[index], list[to]] = [list[to], list[index]];
          drawOrder();
          this.commit("顺序已保存");
        };
        const slotHint = (id) => `${core.LABELS[entry.id]}：现在在${core.SLOT_LABELS[id]}，点击换到下一个位置`;
        const place = btn(row, core.SLOT_LABELS[entry.slot], () => {
          entry.slot = core.SLOTS[(core.SLOTS.indexOf(entry.slot) + 1) % core.SLOTS.length];
          place.textContent = core.SLOT_LABELS[entry.slot];
          place.setAttribute("aria-label", slotHint(entry.slot));
          this.commit("位置已保存");
        }, "ow-slot");
        place.setAttribute("aria-label", slotHint(entry.slot));
        btn(row, "↑", () => move(-1), "ow-move").setAttribute("aria-label", `${core.LABELS[entry.id]}上移`);
        btn(row, "↓", () => move(1), "ow-move").setAttribute("aria-label", `${core.LABELS[entry.id]}下移`);
      });
    };
    drawOrder();
  }
}

module.exports = { WidgetSettings, NAV_TABS, AESTHETICS };
