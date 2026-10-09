"use strict";

/**
 * 对抗性背景闸门：任何背景下文字都要认得出。
 *
 * 存在的理由：6.7 给页面底挂上 Windows 聚焦壁纸之后，整套配色的前提没了——
 * 它是按一个固定的底设计的，而壁纸是每天换的不受控输入。实拍截图上取样
 * 14 处文字，7 处低于 AA 4.5、5 处低于 3.0；页标题 2.15、分段未选 2.10。
 *
 * 更要命的是 --os-scrim 归用户那个「图片可见度」滑块管，能一路滑到 0——
 * 可读性被做成了一个能滑到零的设置项，而且对已有的两道闸门都不可见：
 * check.js 的色值规则只匹配六位十六进制，contrast.js 的 themes() 也只收
 * 十六进制，rgba 和运行时状态它们都量不到。
 *
 * 所以这一道不量令牌，量**渲染结果**：把界面摆在一组最坏背景上，
 * 在文字锚点处采样它真正压着的合成底色，和 getComputedStyle 的字色比。
 * 采样办法是把字设成 transparent 再截那一小块——这样拿到的是合成之后的
 * 真实底，而不是某个令牌声称的底。设计系统里那句「--os-paper 是玻璃叠在
 * 页面底上算出来的等效色，两者必须同步改」，说的就是手算等效色这件事
 * 靠人记；这里改成量出来。
 *
 * 用法：
 *   node tools/legibility.cjs            # 独立跑，用本文件自带的代表性结构
 *   require('./legibility.cjs').measure  # smoke-visual.cjs 拿它去量真实界面
 */

const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");

/** WCAG AA 正文下限。锚点表里全是文字，所以不用 3.0 那档。 */
const MIN = 4.5;

/**
 * 最坏背景。全部是 CSS 渐变而不是图片：闸门不该依赖任何素材文件，
 * 否则素材丢了闸门就静默失效。前四种是极端值，后三种照着真实照片里
 * 最难对付的那几类挑——亮天空那条的色值直接取自实拍截图。
 * null 那一档是「没挂壁纸」，默认安装就是它，走的是钳位不生效的另一条路径。
 */
const BACKDROPS = {
  "纯白": "linear-gradient(#fff,#fff)",
  "纯黑": "linear-gradient(#000,#000)",
  "高饱和红": "linear-gradient(#e10600,#e10600)",
  "高饱和蓝": "linear-gradient(#0047d6,#0047d6)",
  "亮天空(实拍同色)": "linear-gradient(#045295 0%,#8fc7ee 60%,#dff1ff 100%)",
  "雪山高光": "linear-gradient(#f2f6fa 0%,#ffffff 50%,#e7eef4 100%)",
  "明暗对半": "linear-gradient(#08131c 0%,#08131c 49%,#f4fbff 51%,#f4fbff 100%)",
  "无壁纸": null,
};

/**
 * 锚点：每一类文字里余量最小的那个代表，不是全部文字——全部文字会让闸门
 * 跑得太慢，慢到有人想把它关掉。
 *
 * 新加的文字要么进这张表，要么在评审时明确说它是装饰。表本身不许悄悄变短：
 * measure() 会断言实际量到的锚点数不少于 minAnchors，否则选择器改名之后
 * 闸门会一声不响地什么都不量，然后报「全部达标」。
 */
// 今日页（7.5.5 今日页重构方案）。原来的「卡内主标」「统计瓦片」「今天的课 · 课名 / 教室」换成新结构的
// 此刻、块标题、课行、笔记状态、欠账、今天那一行、在学——锚点换，数量不减，阈值不动。
const TODAY_ANCHORS = [
  ["页标题", ".os-heading h1", "页面底"],
  ["页副标题", ".os-page-status", "页面底"],
  ["左栏品牌", ".os-wordmark", "左栏玻璃"],
  ["挂件标题", ".ow-title", "左栏玻璃"],
  ["此刻 · 提示", ".os-today-now-kicker", "填充块"],
  ["此刻 · 标题", ".os-today-now-title", "填充块"],
  ["此刻 · 说明", ".os-today-now-meta", "填充块"],
  ["块标题", ".os-today-block-head h3", "填充块"],
  // 「还欠什么」里的作业和行动页是同一种行（task-view.js）。
  ["任务标题", ".os-trow-title", "填充块"],
  ["任务药丸", ".os-trow-pills .os-pill", "淡底药丸"],
  // 课行。没课的日子是下一个上课日的课，也是这几样——量不到的锚点不算数，防空转靠 minAnchors。
  ["课行 · 时间", ".os-today-row-time strong", "填充块"],
  ["课行 · 课名", ".os-today-course", "填充块"],
  ["课行 · 教室", ".os-today-row-main>span", "填充块"],
  ["笔记状态", ".os-today-row-end .os-pill", "淡底药丸"],
  ["欠账 · 类别", ".os-today-kind", "填充块"],
  ["今天读数", ".os-today-numbers", "填充块"],
  ["在学", ".os-today-bound", "填充块"],
  ["热力格子", ".os-heat-cell", "填充块"],
  ["分段选中", ".os-modes .os-mode.is-active", "玻璃药丸"],
  ["分段未选", ".os-modes .os-mode:not(.is-active)", "玻璃槽"],
  ["页脚", ".os-footer", "页面底"],
];
// measure() 不给锚点表时量的就是今日页（smoke-visual 默认那一趟在今日页上量）。
const ANCHORS = TODAY_ANCHORS;

/**
 * 行动页（行动模块重构方案 · 三）：分组头、行标题、课程药丸、截止药丸、列表栏；任务卡另一张表。
 * 课程药丸压在课程色淡底上，截止药丸是 alert 组——两样都是「看一眼就要认出」的状态。
 */
const ACTION_ANCHORS = [
  ["分组头", ".os-action-group-head", "玻璃卡"],
  ["任务行标题", ".os-action-groups .os-trow-title", "玻璃卡"],
  ["课程药丸", ".os-action-groups .os-pill.is-course", "课程色药丸"],
  ["截止药丸", ".os-action-groups .os-pill.is-alert", "alert 药丸"],
  ["中性药丸", ".os-action-groups .os-pill.is-quiet", "填充药丸"],
  ["列表栏", ".os-action-list:not(.is-active) .os-action-list-label", "玻璃卡"],
  ["列表栏选中", ".os-action-list.is-active .os-action-list-label", "卡面"],
];
const ACTION_CARD_ANCHORS = [
  ["任务卡标题", ".os-task-card .os-card-title", "卡面"],
  ["任务卡标签", ".os-task-card .os-card-label", "填充块"],
  ["任务卡选项", ".os-task-card .os-card-choice:not(.is-active)", "卡面按钮"],
  ["任务卡选中", ".os-task-card .os-card-choice.is-active", "实色按钮"],
  ["任务卡来源", ".os-task-card .os-card-source-path", "卡面"],
];

/**
 * 学习页（学习页重构方案）：总览表和课程主页。课程主页的块是 --os-fill 填充，
 * 块里的次要字（提示、小标题、读到哪）最容易在亮壁纸上变淡，都各量一个。
 */
const LEARN_ANCHORS = [
  ["总览 · 表头", ".os-learn-thead span", "玻璃卡"],
  ["总览 · 课名", ".os-learn-row .os-learn-cell.is-name strong", "玻璃卡"],
  ["总览 · 空读数", ".os-learn-row .os-learn-cell.is-none", "玻璃卡"],
  ["总览 · 需巩固", ".os-learn-weak", "玻璃卡"],
  ["总览 · 下学期", ".os-learn-later", "玻璃卡"],
  ["列表栏", ".os-learn-lists .os-action-list:not(.is-active) .os-action-list-label", "玻璃卡"],
  ["主页 · 身份行", ".os-learn-id", "玻璃卡"],
  ["主页 · 块标题", ".os-learn-block-head h3", "填充块"],
  ["主页 · 笔记状态", ".os-learn-note .os-pill", "状态药丸"],
  ["主页 · 笔记时间", ".os-learn-note-meta>span:not(.os-pill)", "填充块"],
  ["主页 · 笔记日期", ".os-learn-date small", "填充块"],
  ["主页 · 图例", ".os-learn-legend-text", "填充块"],
  ["主页 · 小标题", ".os-learn-sub", "填充块"],
  ["主页 · 提示", ".os-learn-hint", "填充块"],
  ["主页 · 等 agent", ".os-learn-wait", "填充块"],
  ["主页 · 文件夹", ".os-learn-folder-count", "卡面药丸"],
  ["主页 · 读到哪", ".os-learn-book .os-learn-meta", "填充块"],
  ["书架 · 读到哪", ".os-shelf-section .os-learn-meta", "玻璃卡"],
  ["书架 · 索引标题", ".os-shelf-md h4, .os-shelf-md h3", "玻璃卡"],
  ["书架 · 索引链接", ".os-shelf-md a.internal-link", "玻璃卡"],
  ["书架 · 链接旁读到哪", ".os-shelf-progress", "玻璃卡"],
];

/** 学习进展（7.5.6）：总览表、学期条、周趋势、一门课的时间线。笔记卡另一张表，要先把卡打开。 */
const PROGRESS_ANCHORS = [
  ["学期条 · 读数", ".os-progress-stat b", "填充块"],
  ["学期条 · 标签", ".os-progress-stat span", "填充块"],
  ["提示条", ".os-progress-notice p", "填充块"],
  ["总览 · 表头", ".os-progress-thead span", "玻璃卡"],
  ["总览 · 课名", ".os-progress-row .os-progress-cell.is-name strong", "玻璃卡"],
  ["总览 · 章数", ".os-progress-outline-count", "玻璃卡"],
  ["总览 · 测过几个", ".os-progress-row .os-progress-sub", "玻璃卡"],
  ["总览 · 空读数", ".os-progress-row .os-progress-cell.is-none", "玻璃卡"],
  ["总览 · 精简笔记", ".os-progress-outcome-link>span:first-child", "玻璃卡"],
  ["总览 · 未收", ".os-progress-row .os-progress-wait", "玻璃卡"],
  ["总览 · 下一步", ".os-progress-row .os-progress-next", "玻璃卡"],
  ["周趋势 · 课名", ".os-progress-trend-name:not(.is-axis)>span:last-child", "填充块"],
  ["周趋势 · 周号", ".os-progress-week-no", "填充块"],
  ["列表栏", ".os-progress .os-action-list:not(.is-active) .os-action-list-label", "玻璃卡"],
];
const PROGRESS_COURSE_ANCHORS = [
  ["身份行", ".os-progress .os-learn-id", "玻璃卡"],
  ["事实药丸", ".os-progress-head .os-pill.is-quiet", "卡面药丸"],
  ["块标题", ".os-progress-notes .os-learn-block-head h3", "填充块"],
  ["笔记标题", ".os-progress-outcome-main strong", "填充块"],
  ["笔记提示", ".os-progress-outcome-cue", "填充块"],
  ["笔记日期", ".os-progress-outcome .os-learn-date small", "填充块"],
  ["章日期", ".os-progress-chapter-date", "填充块"],
  ["章名", ".os-progress-chapter-head h4", "填充块"],
  ["概念日期", ".os-progress-concept-date", "填充块"],
  ["概念名", ".os-progress-concept-title", "填充块"],
  ["档位", ".os-progress-concept:not(.is-review) .os-progress-level>span", "填充块"],
  ["档位 · 需巩固", ".os-progress-concept.is-review .os-progress-level>span", "填充块"],
  ["里程碑", ".os-progress-milestone-main span", "卡面"],
  ["等 agent", ".os-progress-summary .os-learn-wait", "填充块"],
  ["没讲的章", ".os-progress-planned>summary", "填充块"],
];
const PROGRESS_CARD_ANCHORS = [
  ["卡 · 出处", ".os-progress-card .os-card-where", "卡片底"],
  ["卡 · 标题", ".os-progress-card-title", "卡片底"],
  ["卡 · 截至", ".os-progress-card>.os-card-note", "卡片底"],
  ["卡 · 未收", ".os-progress-card .os-card-conflict", "暖色条"],
  ["卡 · 先想一想", ".os-progress-cue .os-card-label", "填充块"],
  ["卡 · 提示", ".os-progress-cue-text", "填充块"],
  ["卡 · 小节", ".os-progress-section>summary", "卡片底"],
  ["卡 · 正文", ".os-progress-md", "卡片底"],
];

/** 课表页自己的一张表。课块是实色，照理不受壁纸影响——这张表就是来证明「照理」的。 */
const SCHEDULE_ANCHORS = [
  ["页标题", ".os-heading h1", "页面底"],
  ["星期", ".os-week-weekday", "玻璃卡"],
  ["时间刻度", ".os-week-hour", "玻璃卡"],
  ["今天的日期", ".os-week-head.is-today .os-week-date", "墨绿圆片"],
  ["课块标题", ".os-class-title", "实色课块"],
  ["课块时间", ".os-class-meta", "实色课块"],
  ["下一节时间", ".os-class-time strong", "玻璃卡"],
  ["课程事实", ".os-class-facts dd", "玻璃卡"],
  ["色标说明", ".os-course-key-row span", "玻璃卡"],
];

/**
 * 知识地图的导图。节点是实底（--os-mastery-*），和课块一样「照理不受壁纸影响」；
 * 控件和概念卡压在玻璃和卡面上。四档各量一个节点，未学章是虚线框。
 * 选中概念时其余节点故意变淡，那不是要读的字，所以这张表在没有选中时量，卡片另一张表量。
 */
// 朗读页（7.6.0）：正在读那一条、朗读内容、右栏设置。块都是填充底，文本框和下拉框是近白的面。
const READER_ANCHORS = [
  ["页标题", ".os-heading h1", "页面底"],
  ["页副标题", ".os-page-status", "页面底"],
  ["正在读 · 提示", ".osr-kicker>span:last-child", "填充块"],
  ["正在读 · 句子", ".osr-line", "填充块"],
  ["正在读 · 下一句", ".osr-next", "填充块"],
  ["停止", ".osr-stop", "玻璃药丸"],
  ["块标题", ".osr-block-head h3:not([hidden])", "填充块"],
  ["句数与时长", ".osr-count", "填充块"],
  ["朗读内容", ".osr-textarea", "近白面"],
  ["提示", ".osr-hint:not([hidden])", "填充块"],
  ["设置名", ".osr-field-label", "填充块"],
  ["设置值", ".osr-field-value", "填充块"],
  ["音色", ".osr-select", "近白面"],
  ["定时选中", "[aria-label=\"定时停止\"] button.is-active", "玻璃药丸"],
  ["定时未选", "[aria-label=\"定时停止\"] button:not(.is-active)", "玻璃槽"],
  ["说明", ".osr-note", "填充块"],
  // 7.6.2 朗读稿：正在读那一条上的篇名和课程药丸，列表里的组名、稿名、句数、状态药丸。
  ["篇名", ".osr-source-title", "填充块"],
  ["课程药丸", ".osr-source-course", "淡底药丸"],
  ["打开稿件", ".osr-link", "玻璃药丸"],
  ["课程 · 选中", ".osr-course.is-active", "玻璃药丸"],
  ["课程 · 未选", ".osr-course:not(.is-active)", "玻璃槽"],
  ["列表 · 稿名", ".osr-script-title", "填充块"],
  ["列表 · 句数", ".osr-script-meta", "填充块"],
  ["列表 · 状态", ".osr-script-state", "淡底药丸"],
  ["分段 · 朗读稿", ".osr-tabs button.is-active", "玻璃药丸"],
];

const MAP_ANCHORS = [
  ["导图 · 课程", ".os-mind-node.is-root", "实色节点"],
  ["导图 · 章", ".os-mind-node.is-chapter:not(.is-planned)", "实色节点"],
  ["导图 · 未学章", ".os-mind-node.is-planned", "实色节点"],
  ["导图 · 待自评", ".os-mind-node.is-concept.is-unknown", "实色节点"],
  ["导图 · 需巩固", ".os-mind-node.is-concept.is-review", "实色节点"],
  ["导图 · 已理解", ".os-mind-node.is-concept.is-understood", "实色节点"],
  ["导图 · 能应用", ".os-mind-node.is-concept.is-applied", "实色节点"],
  ["导图 · 控件", ".os-mind-controls .os-button", "实色按钮"],
  ["筛选未选", ".os-map-toolbar .os-segments .os-button:not(.is-active)", "玻璃槽"],
];
const MAP_CARD_ANCHORS = [
  ["概念卡标题", ".os-mind-card h2", "卡面"],
  ["概念卡依据", ".os-mind-card .os-concept-basis", "卡面"],
  ["概念卡章节", ".os-mind-card .os-overline", "卡面"],
  ["导图 · 要点", ".os-mind-node.is-leaf", "实色节点"],
  ["导图 · 选中", ".os-mind-node.is-selected", "实色节点"],
];

function luminance(r, g, b) {
  const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

function ratio(a, b) {
  const x = luminance(...a), y = luminance(...b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

const hex = (c) => "#" + c.slice(0, 3).map((v) => Math.round(v).toString(16).padStart(2, "0")).join("").toUpperCase();

/**
 * 在一个已经渲染好的页面上量。
 *
 * @param page       Playwright 的 page，界面必须已经挂好
 * @param anchors    [[名字, 选择器, 压在什么上], ...]
 * @param themes     要量哪几套主题
 * @param minAnchors 至少要量到多少个锚点
 */
async function measure(page, { anchors = ANCHORS, themes = ["light", "dark"], minAnchors = 6 } = {}) {
  const rows = [];
  const seen = new Set();
  const themeBefore = await page.evaluate(() => document.body.className);

  for (const theme of themes) {
    for (const [backdrop, image] of Object.entries(BACKDROPS)) {
      await page.evaluate(({ theme, image }) => {
        // 最坏情况：用户把「图片可见度」滑到 100，画面层遮罩为 0。
        // 托底层不跟这个滑块走，所以这里量的正是「滑块滑到底之后还剩什么」。
        document.documentElement.style.setProperty("--os-scrim-opacity", "0");
        // 同理：玻璃浓度滑到最清透。闸门量的是两个滑块都拖到最坏那一端之后还剩什么。
        document.documentElement.style.setProperty("--os-glass-tint", "0");
        const dark = theme === "dark" ? "theme-dark" : "";
        if (image === null) {
          document.body.style.removeProperty("--os-wallpaper");
          document.body.className = dark;
        } else {
          document.body.style.setProperty("--os-wallpaper", image);
          document.body.className = (dark ? dark + " " : "") + "os-wallpaper-on";
        }
      }, { theme, image });
      await page.waitForTimeout(80);

      for (const [name, selector, on] of anchors) {
        const target = page.locator(selector).first();
        if (!(await target.count())) continue;
        const box = await target.boundingBox();
        if (!box || box.width < 4 || box.height < 4) continue;
        seen.add(name);

        const ink = await target.evaluate((el) => getComputedStyle(el).color);
        // 把字设成透明再采样：拿到的是这段字真正压着的合成底色。
        await target.evaluate((el) => { el.dataset.osProbe = el.style.color; el.style.color = "transparent"; });
        const shot = await page.screenshot({
          clip: { x: box.x + 3, y: box.y + box.height / 2 - 1, width: 6, height: 3 },
        });
        await target.evaluate((el) => { el.style.color = el.dataset.osProbe || ""; delete el.dataset.osProbe; });

        const bg = await page.evaluate(async (b64) => {
          const img = new Image();
          img.src = "data:image/png;base64," + b64;
          await img.decode();
          const canvas = document.createElement("canvas");
          canvas.width = img.width; canvas.height = img.height;
          const ctx = canvas.getContext("2d");
          ctx.drawImage(img, 0, 0);
          const d = ctx.getImageData(0, 0, img.width, img.height).data;
          let r = 0, g = 0, b = 0, n = 0;
          for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; }
          return [r / n, g / n, b / n];
        }, shot.toString("base64"));

        const rgb = ink.match(/\d+/g).slice(0, 3).map(Number);
        const value = ratio(bg, rgb);
        rows.push({ theme, backdrop, name, on, bg: hex(bg), ink: hex(rgb), value, ok: value >= MIN - 0.005 });
      }
    }
  }

  // 还原，免得把测量用的状态留给后面的断言。
  await page.evaluate((cls) => {
    document.body.className = cls;
    document.body.style.removeProperty("--os-wallpaper");
    document.documentElement.style.removeProperty("--os-scrim-opacity");
    document.documentElement.style.removeProperty("--os-glass-tint");
  }, themeBefore);

  if (seen.size < minAnchors) {
    throw new Error(`只量到 ${seen.size} 个锚点（要求至少 ${minAnchors}）：锚点表和界面对不上了。` +
      `选择器改名之后闸门会一声不响地什么都不量。量到的是：${[...seen].join("、")}`);
  }
  return rows;
}

/** 整理成「哪些不过」「最难的一处」「每个组合最难的那一处」。 */
function report(rows) {
  const bad = rows.filter((r) => !r.ok);
  const worst = rows.reduce((m, r) => (r.value < (m ? m.value : Infinity) ? r : m), null);
  const combos = new Map();
  for (const r of rows) {
    const key = `${r.theme === "light" ? "浅" : "深"} / ${r.backdrop}`;
    if (!combos.has(key) || r.value < combos.get(key).value) combos.set(key, r);
  }
  return { bad, worst, combos };
}

module.exports = { BACKDROPS, ANCHORS, TODAY_ANCHORS, READER_ANCHORS, ACTION_ANCHORS, ACTION_CARD_ANCHORS, LEARN_ANCHORS, PROGRESS_ANCHORS, PROGRESS_COURSE_ANCHORS, PROGRESS_CARD_ANCHORS, SCHEDULE_ANCHORS, MAP_ANCHORS, MAP_CARD_ANCHORS, MIN, measure, report, ratio, luminance };

/* ---------------- 独立模式 ---------------- */

// 独立跑时用下面这段代表性结构，图的是快：改完令牌想马上知道数字，
// 不必把整个工作台挂起来。**它不是闸门本身**——闸门是 smoke-visual.cjs
// 里那一趟，量的是真正挂载的界面。这段结构和真界面对不上时，那一趟先失败。
const STANDALONE = `<div class="os-root" style="height:100vh"><div class="os-app">
 <div class="os-rail"><div class="os-brand"><div class="os-mark">L</div>
   <div class="os-wordmark">Learning OS</div></div>
   <div class="ow-card"><div class="ow-title">时间</div></div></div>
 <div class="os-main">
  <div class="os-header"><div class="os-heading"><h1>今日</h1>
    <div class="os-page-status">9月30日 周三 · 第 3 周 · 3 门课，下一节 12:15</div></div></div>
  <div class="os-content">
   <div class="os-panel" style="margin-bottom:16px">
    <div class="os-panel-head"><h2>下一步行动</h2></div>
    <div class="os-panel-body">
      <div class="os-task-title">复习伯努利方程的适用条件</div>
      <div class="os-row-meta">本周学习计划</div>
      <p class="os-today-numbers">专注<strong>30</strong>分</p>
    </div></div>
   <div class="os-panel os-focus"><div class="os-panel-body">
    <div class="os-modes" style="width:260px">
      <button class="os-mode is-active">专注</button><button class="os-mode">短休</button>
    </div></div></div>
  </div>
  <div class="os-footer">85 项待办 · 1 篇待复习</div>
 </div></div></div>`;

if (require.main === module) {
  (async () => {
    const { chromium } = require(process.env.PLAYWRIGHT_PATH ||
      "C:/Users/longf/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright");
    const browser = await chromium.launch({ headless: true, channel: "msedge" });
    const page = await browser.newPage();
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.setContent(`<style>*{box-sizing:border-box}html,body{margin:0;height:100%}
      body{--font-interface:"Segoe UI","Microsoft YaHei",sans-serif}button,input{font:inherit}</style>${STANDALONE}`);
    await page.addStyleTag({ content: fs.readFileSync(path.join(ROOT, "shared/tokens.css"), "utf8") });
    await page.addStyleTag({ content: fs.readFileSync(path.join(ROOT, "l-os-workbench/styles.css"), "utf8") });
    await page.addStyleTag({ content: fs.readFileSync(path.join(ROOT, "l-os-widgets/styles.css"), "utf8") });

    const rows = await measure(page);
    const { bad, worst, combos } = report(rows);
    console.log(`[可读性] ${rows.length} 次取样（2 主题 × ${Object.keys(BACKDROPS).length} 背景），下限 ${MIN}`);
    if (bad.length) {
      console.error(`[可读性] ${bad.length} 处不达标：`);
      console.table(bad.slice(0, 40).map((r) => ({
        主题: r.theme === "light" ? "浅" : "深", 背景: r.backdrop, 文字: r.name,
        压在: r.on, 局部底: r.bg, 字色: r.ink, 实测: r.value.toFixed(2),
      })));
    }
    console.table([...combos].map(([k, r]) => ({
      组合: k, 最难的文字: r.name, 压在: r.on, 实测: r.value.toFixed(2), 结论: r.ok ? "过" : "不过",
    })));
    console.log(`最难的一处：${worst.theme === "light" ? "浅" : "深"} / ${worst.backdrop} / ${worst.name} = ${worst.value.toFixed(2)}`);
    await browser.close();
    process.exit(bad.length ? 1 : 0);
  })().catch((e) => { console.error(e); process.exit(2); });
}
