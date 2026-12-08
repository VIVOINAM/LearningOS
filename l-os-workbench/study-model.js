"use strict";

/**
 * 研读页（7.10.0）的纯函数。note-stations.js 把一篇课堂笔记切成六站，这里把它排成页面要走的路线：
 * - 每一步一个稳定的 id（站 · 小节标题 · 标签）。记录按 id 记，不按行号——笔记改了几行，学到哪、自评还对得上。
 * - 一步在页面上显示成什么：压成一行 / 全文 / 当前 / 灰着；遮住时露什么、提示是什么、揭开后是什么。
 * - 数值自查判对错：笔记里写的结果（12.5\sqrt3\approx21.65）和作答都交给公共公式输入的 calculate 求值。
 * - 研读记录：一篇一个 JSON，只由插件写。页面攒下这一轮的动作（ops），写盘时合并进盘上那一份。
 * 不碰 DOM、不碰 Obsidian，单测直接喂库里的真笔记。版式和交互见 docs/架构与边界.md「研读」。
 */

const FI = require("../shared/formula-input");

const RECORD_DIR = "03 知识库/研读/记录";
/** 复习速刷（7.11.0，六站）另记一份：复习从全遮开始，不接研读时揭开过的；研读（叙事推演流）接着用 RECORD_DIR。 */
const REVIEW_DIR = "03 知识库/研读/速刷";
const RECORD_VERSION = 1;
/** 本站自评三档，键和练习页同一套（learn / ok / solid），字照卷面。 */
const LEVELS = ["learn", "ok", "solid"];
const LEVEL_LABEL = { learn: "未掌握", ok: "基本掌握", solid: "熟练" };
/** 每站的说法：标题、页首那行做法、路线总览里「取自哪」、遮住时的提示、揭开后问的那句和两个答法。 */
const TEXT = {
  link: { title: "先回忆上两篇，再揭开", how: "从上两篇抽两条：一条结论、一条自查　·　说出来再揭开", from: "课前衔接与导入，上两篇的结论和自查",
    prompt: "先说出来，再揭开", ask: "说出来了吗", got: "说出来了", miss: "没说出" },
  know: { title: "先说出含义，再揭开", how: "一张卡一个加粗标签：只露标签，先说再揭开　·　说不出的标红", from: "加粗标签开头的定义段，一段一张卡",
    prompt: "先说出它的含义，再揭开", ask: "说出来了吗", got: "说出来了", miss: "没说出" },
  derive: { title: "", how: "读过的压成一行　·　当前一步遮着，想好再揭开　·　后面只露标签", from: "带步骤标签的公式块，和前后的说明段",
    prompt: "先在纸上写出这一步，再揭开", ask: "想到了吗", got: "想到了 ✓", miss: "没想到 ✗" },
  example: { title: "", how: "", from: "例题：题目、图、步骤、数值自查",
    prompt: "先在纸上写出这一步，再揭开", ask: "想到了吗", got: "想到了 ✓", miss: "没想到 ✗" },
  discern: { title: "先说错在哪，再揭开理由", how: "每条易错是一行驳回：红字、波浪线　·　说出错在哪，再揭开理由", from: "易错点、正负号边界、两种讲法",
    prompt: "先说出错在哪，再揭开理由", ask: "说对了吗", got: "说对了", miss: "没说对" },
  close: { title: "自查逐问回忆，再揭开", how: "一问一问来　·　答不上的标红，收站回来再看", from: "结论、解题通法、自查、迁移、来源",
    prompt: "先说出答案，再揭开", ask: "答上了吗", got: "答上了", miss: "没答上" },
};
/** 例站三道题三种做法（note-stations 给的 mode）。 */
const MODE = {
  demo: { tag: "示范", how: "第一道：全程示范，一步一步看下去" },
  mask: { tag: "遮步骤", how: "第二道：遮住步骤，想好再揭开" },
  solo: { tag: "自己做", how: "只给题面和图，自己做完再一步步对" },
};
/** 这两站按小节走（纸上只摆当前这一节），其余按站走（一站的条目都摆在纸上）。 */
const BY_GROUP = new Set(["derive", "example"]);
/** 当前一步后面最多露几行灰着的标签，再多的收成一行「还有 N 步」。 */
const TODO_ROWS = 4;

// ---- 一步的几样东西 -----------------------------------------------------------

/** 一段 Markdown 里的独立公式块（$$…$$），返回块里的 TeX。 */
function mathBlocks(markdown) {
  const out = [], lines = String(markdown || "").split("\n");
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim();
    if (!t.startsWith("$$")) continue;
    if (t.length > 4 && t.endsWith("$$")) { out.push(t.slice(2, -2).trim()); continue; }
    const body = [t.slice(2)];
    let j = i + 1;
    for (; j < lines.length; j++) {
      const u = lines[j].trim();
      if (u.endsWith("$$")) { body.push(u.slice(0, -2)); break; }
      body.push(lines[j]);
    }
    out.push(body.join("\n").trim());
    i = j;
  }
  return out;
}

/** 公式块去掉首行的步骤标签（\text{斜面应力：}\quad），只留式子。 */
const stripCue = (tex) => String(tex).replace(/^\s*\\text\{[^}]*\}\s*(?:\\q?quad)?\s*/, "").trim();

/**
 * 压成一行时的「结果式」：这一步最后一块公式，去掉步骤标签，排成一行。
 * 多行对齐（aligned、\\ 换行）排成一行会坏，就不给，退回说明的头一句。
 */
function resultTex(markdown) {
  const last = mathBlocks(markdown).pop();
  if (!last) return "";
  const tex = stripCue(last).replace(/\s*\n\s*/g, " ");
  if (!tex || /\\begin\{|\\\\/.test(tex)) return "";
  return tex.replace(/\\qquad/g, "\\quad ").replace(/[.,，。]\s*$/, "").trim();
}

/** 头一句：到第一个句末标点为止（公式里的不算），去掉图和链接的外壳。 */
function firstSentence(markdown) {
  const text = String(markdown || "")
    .replace(/^>\s?/gm, "").replace(/^\s*\[![^\]]*\][-+]?.*\n/, "")
    .replace(/!\[\[[^\]]*\]\]|!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, "$2").replace(/\[\[([^\]]+)\]\]/g, "$1")
    .replace(/\$\$[\s\S]*?\$\$/g, " ").split(/\n\s*\n/)[0].replace(/\s*\n\s*/g, " ").trim();
  // 公式（$…$）和结论（==…==）里的句号不断句。
  let math = false, mark = false;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "$") math = !math;
    else if (!math && text.startsWith("==", i)) { mark = !mark; i++; }
    else if (!math && !mark && /[。；！？]/.test(text[i])) return text.slice(0, i + 1);
  }
  return text;
}

/** 段首的加粗标签（连同列表记号、原文括号和后面的冒号）。揭开后正文从它后面开始，标签已经在这一行的头上了。 */
const LEAD = /^\s*(?:>\s*)?(?:[-*+]\s+|\d+[.)]\s+)?(?:\[.\]\s+)?\*\*(?!\*)[\s\S]+?\*\*(?!\*)\s*(?:[（(][^（）()\n]*[）)])?\s*[：:。.，,]?[ \t]*/;

/** 页面上一步要用的几样：头（遮住时露的那句）、正文（揭开后）、提示、式子的步骤标签、压成一行的那句。 */
function partsOf(step) {
  const head = String(step.question || step.label || "").trim();
  let body;
  if (step.role === "conclusions") body = (step.refs || []).map((c) => `==${c.text}==`).join("\n\n");
  else if (step.question !== undefined || step.role === "recall") body = String(step.answer || "");
  else if (step.labelFrom === "bold") body = String(step.markdown || "").replace(LEAD, "");
  else body = String(step.markdown || "");
  body = withoutFigures(body, step.figures);
  const blocks = mathBlocks(body);
  // 提示：加粗标签后面那句说明。只在这一步还有式子要遮时给——没有式子，说明就是全部答案。
  const lead = String(step.body || "").trim();
  const hint = blocks.length && lead && !/^\$\$/.test(lead) ? firstPara(lead) : "";
  const result = blocks.length ? resultTex(body) : "";
  const one = result ? `$${result}$` : firstSentence(body);
  return { head, original: step.original || "", body: body.trim(), hint, cues: (step.cues || []).slice(), blocks, one };
}
const firstPara = (text) => String(text).split(/\n\s*\n/)[0].trim();
const IMAGE_LINE = /^\s*(?:!\[\[[^\]]+\]\]|!\[[^\]]*\]\([^)]+\))\s*$/;
/**
 * 纸上不放图：这一步挂着的图连同图注、「读图」都上图版（揭开这一步才换上），正文里去掉那几段。
 * 只去整段是图、图注或读图的段落，别的一字不动。
 */
function withoutFigures(body, figures) {
  if (!figures?.length) return body;
  const own = new Set(figures.flatMap((f) => [f.caption, f.read]).filter(Boolean).map((t) => t.trim()));
  return String(body).split(/\n\s*\n/).filter((par) => {
    const t = par.trim();
    return t && !own.has(t) && !t.split("\n").every((l) => IMAGE_LINE.test(l) || own.has(l.trim()));
  }).join("\n\n");
}

// ---- 数值自查 -----------------------------------------------------------------

const unbrace = (a) => (a.startsWith("{") ? a.slice(1, -1) : a);
/** 笔记里写的值（TeX）换成公式输入能求值的写法：\frac、\sqrt、\pi、\times。 */
function texToExpr(tex) {
  let s = String(tex).replace(/\\(?:left|right)/g, "").replace(/\\[,;:! ]|~/g, " ");
  for (let k = 0; k < 8 && /\\[dt]?frac/.test(s); k++)
    s = s.replace(/\\[dt]?frac\s*(\{[^{}]*\}|[^\s{}])\s*(\{[^{}]*\}|[^\s{}])/, (_, a, b) => `((${unbrace(a)})/(${unbrace(b)}))`);
  s = s.replace(/\\sqrt\s*(\{[^{}]*\}|\d+(?:\.\d+)?|[^\s{}])/g, (_, a) => `sqrt(${unbrace(a)})`)
    .replace(/\\pi(?![a-zA-Z])/g, "pi").replace(/\\(?:times|cdot)/g, "*")
    .replace(/[{}]/g, (c) => (c === "{" ? "(" : ")"));
  return s.trim();
}
/** 值后面的单位：\ \mathrm{MPa}、\,\mathrm N、^\circ。 */
const UNIT = /(?:\\[ ,;!]|\s)*(\\mathrm\s*(?:\{(?:[^{}]|\{[^{}]*\})*\}|[A-Za-z]+)|\^\s*\\circ|\^\s*\{\\circ\})\s*$/;
/** 把「12.5\sqrt3\approx21.65\ \mathrm{MPa}」拆成可接受的数（精确式、近似值都算）、单位和原样。 */
function expectOf(rhs) {
  const raw = String(rhs).trim();
  const unit = UNIT.exec(raw)?.[1] || "";
  const bare = unit ? raw.slice(0, raw.length - UNIT.exec(raw)[0].length) : raw;
  const values = [];
  for (const part of bare.split(/\\approx|≈/)) {
    try { const v = FI.calculate(texToExpr(part)); if (Number.isFinite(v)) values.push(v); } catch { /* 求不出值的不算 */ }
  }
  return { values, unit, show: bare.trim() };
}
/** 量的左边：「法向力」这样写在正文里的量是字，\sigma_n 这样的是式子。 */
const isWords = (lhs) => /[一-鿿]/.test(lhs) && !/\\/.test(lhs);
/** 一步数值自查要填的空：笔记里不是已知（given）、求得出值的那些。 */
function fieldsOf(step) {
  const out = [], seen = new Map();
  for (const v of step.values || []) {
    if (v.given) continue;
    const e = expectOf(v.rhs);
    if (!e.values.length) continue;
    const n = (seen.get(v.lhs) || 0) + 1;
    seen.set(v.lhs, n);
    out.push({ key: n > 1 ? `${v.lhs}#${n}` : v.lhs, lhs: v.lhs, words: isWords(v.lhs), unit: e.unit, expect: e.values, show: e.show });
  }
  return out;
}

// ---- 方程关键槽位自动提取（7.11.x L1 减负引擎） -------------------------------

/**
 * 规则 A（正负号与反作用方向槽）：匹配平衡方程、力系搬移式、本构/梯度式中的显式负项。
 * 规则 B（几何投影与三角幂次槽）：匹配三角幂次、面积/双剪投影、法向面积投影因子，并自动生成常见干扰项。
 * 规则 C（微元阶数与极限槽）：匹配体积微元、h/3 极限因子、高阶无穷小或面积微元。
 * 未命中任何高价值模式时返回 []（首学直接顺读，不弹空白大虚框）。
 */
const SIGN_PATTERNS = [
  { re: /(-\s*)(\\vec\s*p_[xyz]\s*\\Delta\s*S_[xyz])/, reason: "背面外法线与坐标轴反向，牵引力项取负号" },
  { re: /(-\s*)(\\vec\s*t\s*\([^)]*\))/, reason: "作用与反作用：切面两侧外法线反向，牵引向量变负" },
  { re: /(-\s*)(F\s*(?:\\,\s*)?e\b|\\overrightarrow\{[^}]+\}\s*\\times\s*\\vec\s*[A-Za-z_]+)/, reason: "向偏心点搬移力系，须补顺时针（负号）附加力偶" },
  { re: /(-\s*)(a\s*S_x|b\s*S_y|A\s*X_C\s*Y_C|I_\{xy\}\s*\\sin\s*2\s*\\theta)/, reason: "平行移轴或转轴公式中的方向耦合负项" },
  { re: /(-\s*)(k\s*\\nabla\s*T|(?:\\frac\{1\}\{\\rho\}\s*)?\\frac\{\\partial\s*p\}\{\\partial\s*[xyz]\}|\\partial_[xyz]\s*p|\\frac\{\\rho\s*g_[xyz]\}\{\\mu\}|f\([A-Za-z0-9_]+\)\s*\\frac)/, reason: "逆梯度传递或迭代修正方向取负号" },
  { re: /(?:\b\\Delta\s*S\b|=)\s*(-\s*)(\\vec\s*[A-Za-z_]+|n_[xyz]\s*\\vec\s*p_[xyz])/, reason: "反向作用力项在平衡方程中取负号" },
  { re: /(?:\\sum\s*(?:\\vec\s*)?[FM][^\n=]*=[^-\n]+)(-\s*)([A-Za-z\\][A-Za-z0-9\\_{}()^·\s]*)/, reason: "平衡方程中与正方向或逆时针转向相反的分力/力矩项取负号" },
  { re: /(-\s*)(y_i\s*F_\{?xi\}?|x_A\s*F_z|z_A\s*F_y|y_A\s*F_x)/, reason: "右手螺旋叉乘展开中的反向分量项取负号" },
  { re: /(-\s*)(\(y_A\s*-\s*y_B\)\s*F\s*\\cos|\(x_A\s*-\s*x_B\)\s*F\s*\\sin)/, reason: "瓦里农定理中使刚体绕矩心顺时针转动的分力矩项取负号" },
  { re: /(-\s*)(2\s*P\s*Q\s*\\cos\s*\\hat\s*B)/, reason: "首尾相接力三角形余弦定理中，内角 B̂ = 180°−θ 对应的交叉项带负号" },
];

const PROJ_PATTERNS = [
  {
    re: /\\[dt]?frac\{A\}\{\\cos\s*\\theta\}/,
    distractors: () => ["A\\cos\\theta", "A"],
    reason: "斜截面面积被拉大为 A/cosθ，分母是 cosθ 而非乘 cosθ",
  },
  {
    re: /\\cos\^2\s*\\theta/,
    distractors: () => ["\\cos\\theta", "\\sin\\theta\\cos\\theta"],
    reason: "法向分力乘 cosθ、斜面面积除以 cosθ，合并得 cos²θ",
  },
  {
    re: /\\sin\^2\s*\\theta/,
    distractors: () => ["\\sin\\theta", "\\cos^2\\theta"],
    reason: "两次正弦投影叠加得 sin²θ",
  },
  {
    re: /\\sin\s*\\theta\s*\\cos\s*\\theta/,
    distractors: () => ["\\sin\\theta", "\\cos^2\\theta"],
    reason: "切向分力 Fsinθ 除以斜面面积 A/cosθ，得 sinθcosθ",
  },
  {
    re: /A\s*\/\s*\\cos\s*\\theta/,
    distractors: () => ["A\\cos\\theta", "A"],
    reason: "斜截面面积被拉大为 A/cosθ，分母是 cosθ 而非乘 cosθ",
  },
  {
    re: /\\[dt]?frac\{F\}\{2\s*A_s\}|F\s*\/\s*\(2\s*A_s\)/,
    distractors: () => ["\\frac{F}{A_s}", "\\frac{2F}{A_s}"],
    reason: "对称双剪由两个剪切面共同分担总传力 F，分母为 2A_s",
  },
  {
    re: /n_([xyz])\s*\\Delta\s*S(?!_[xyz])/,
    distractors: (m) => [`\\frac{\\Delta S}{n_${m[1]}}`, "\\Delta S"],
    reason: "坐标面面积是斜面面积 ΔS 在外法线分量 n_i 上的正投影",
  },
  {
    re: /\\sin\s*2\s*\\theta/,
    distractors: () => ["\\sin\\theta", "\\cos2\\theta"],
    reason: "转轴二倍角耦合项为 sin2θ",
  },
  {
    re: /\\[dt]?frac\{([A-Za-z0-9_]+)\}\{\\cos\s*(\d+\s*(?:\\circ|°)|\\theta(?:_[xyz])?|\\alpha|\\beta|\\varphi)\}/,
    distractors: (m) => [`${m[1]}\\cos ${m[2]}`, m[1]],
    reason: "已知邻边分量反求斜向全量或斜面面积时，分母为余弦因子",
  },
  {
    re: /\\[dt]?frac\{([A-Za-z0-9_]+)\}\{\\sin\s*(\d+\s*(?:\\circ|°)|\\theta(?:_[xyz])?|\\alpha|\\beta|\\varphi)\}/,
    distractors: (m) => [`${m[1]}\\sin ${m[2]}`, `\\frac{${m[1]}}{\\cos ${m[2]}}`],
    reason: "力三角形正弦定理中，各力模长除以各自在三角形中的对角正弦",
  },
  {
    re: /\b([FTPRQNW](?:_\{?[A-Za-z0-9]+\}?)?)\s*\\(cos|sin)\s*(\d+\s*(?:\\circ|°)|\\theta_[xyz]|\\alpha|\\beta|\\varphi)/,
    distractors: (m) => [`${m[1]}\\${m[2] === "cos" ? "sin" : "cos"} ${m[3]}`, `\\frac{${m[1]}}{\\${m[2]} ${m[3]}}`],
    reason: "向坐标轴投影时须核对夹角与邻边/对边三角函数关系",
  },
];

const SCALE_PATTERNS = [
  {
    re: /\\Delta\s*V\b/,
    answer: "\\Delta V = \\frac{1}{3}h\\Delta S",
    distractors: ["\\Delta S"],
    options: [
      { key: "A", label: "\\Delta S（二阶面力微元）", tex: "\\Delta S", ok: false },
      { key: "B", label: "\\Delta V = \\frac{1}{3}h\\Delta S（高一阶体积微元）", tex: "\\Delta V = \\frac{1}{3}h\\Delta S", ok: true },
    ],
    reason: "体力作用在体积微元 ΔV = (1/3)hΔS 上，除以 ΔS 后随 h→0 消去",
  },
  {
    re: /\\[dt]?frac\{?1\}?\{?3\}?\s*\\Delta\s*S\s*(?:\\,\s*)?h|\\[dt]?frac\{h\}\{3\}|\bh\s*\/\s*3\b/,
    answer: "\\frac{h}{3}",
    distractors: ["\\Delta S"],
    options: [
      { key: "A", label: "\\Delta S（同阶面积项，极限不消去）", tex: "\\Delta S", ok: false },
      { key: "B", label: "\\Delta V = \\frac{1}{3}h\\Delta S（含高一阶因子 h/3）", tex: "\\frac{h}{3}", ok: true },
    ],
    reason: "体积比面积多一个长度量级 h/3，取 h→0 极限时消去",
  },
  {
    re: /o\(\\Delta\s*[A-Za-z]+\)|e_k\^2/,
    answer: null,
    distractors: ["\\Delta x", "O(1)"],
    options: null,
    reason: "高阶无穷小余项在局部线性化或极限中比主部快一阶趋于零",
  },
  {
    re: /(?:\\,|\\!|\s)*d(?:S|A)\b/,
    answer: "dS",
    distractors: ["\\Delta V = \\frac{1}{3}h\\Delta S"],
    options: [
      { key: "A", label: "dS（截面面积微元）", tex: "dS", ok: true },
      { key: "B", label: "\\Delta V = \\frac{1}{3}h\\Delta S（体积微元）", tex: "\\Delta V = \\frac{1}{3}h\\Delta S", ok: false },
    ],
    reason: "截面内力与主矩是对分布牵引在面积微元 dS 上的积分",
  },
];

function extractSlots(step) {
  const s = step?.step || step;
  if (!s) return [];
  if (typeof s === "object") {
    if (s.station && s.station !== "derive" && s.station !== "example") return [];
    if (["stem", "meta", "conclusions", "question", "pitfall", "recall", "links", "summary"].includes(s.raw?.role)) return [];
    if (s.act === "check" || s.raw?.kind === "check") return [];
  }
  const rawBlocks = typeof s === "string"
    ? (mathBlocks(s).length ? mathBlocks(s) : (s.trim() ? [s.trim()] : []))
    : s.parts?.blocks?.length ? s.parts.blocks
    : typeof s.tex === "string" && s.tex.trim() ? [s.tex.trim()]
    : mathBlocks(s.parts?.body || s.markdown || s.raw?.markdown || "");
  // 若本步无独立 $$ 块，仅对含显式高价值分岔（如 -Fe、F/(2A_s)、-\vec t(Q,\vec n)）的行内式做提取
  const inlineCandidates = !rawBlocks.length && typeof s === "object"
    ? [...String(s.parts?.body || s.markdown || s.raw?.markdown || "").matchAll(/\$([^$\n]+)\$/g)]
        .map((m) => m[1].trim())
        .filter((t) => /-\s*F\s*(?:\\,\s*)?e\b|-\s*\\vec\s*t\s*\(|\\[dt]?frac\{F\}\{2\s*A_s\}|F\s*\/\s*\(2\s*A_s\)|\\Delta\s*V\s*\/\s*\\Delta\s*S\s*=\s*h\s*\/\s*3/.test(t))
    : [];
  const blocks = rawBlocks.length ? rawBlocks : inlineCandidates;
  if (!blocks.length) return [];

  const slots = [];
  for (let bIdx = 0; bIdx < blocks.length && slots.length < 2; bIdx++) {
    const rawTex = blocks[bIdx];
    const eqTex = stripCue(rawTex);
    if (!eqTex || /\\begin\{(?:bmatrix|pmatrix|vmatrix|matrix|cases)\}/.test(eqTex)) continue;
    let masked = eqTex;
    const blockSlots = [];

    // 1. 规则 A：正负号与反作用方向槽
    for (const pat of SIGN_PATTERNS) {
      const m = pat.re.exec(eqTex);
      if (!m) continue;
      const num = slots.length + blockSlots.length + 1;
      const placeholder = `\\boxed{\\text{(${num}) 符号?}}`;
      const fullMatch = m[0], signPart = m[1], restPart = m[2];
      const at = eqTex.indexOf(fullMatch);
      if (at >= 0) {
        masked = masked.replace(fullMatch, ` ${placeholder}\\,${restPart}`);
      }
      blockSlots.push({
        index: num,
        kind: "sign",
        rule: "A",
        label: `(${num}) 符号?`,
        placeholder,
        target: "-",
        answer: "-",
        distractors: ["+"],
        options: [
          { key: "+", label: "[ + 正号 ]", text: "+ 正号", tex: "+", ok: false },
          { key: "-", label: "[ - 负号（反作用/顺时针）]", text: "- 负号（反作用/顺时针）", tex: "-", ok: true },
        ],
        reason: pat.reason,
        blockIndex: bIdx,
        tex: eqTex,
      });
      break;
    }

    // 2. 规则 B：几何投影与三角幂次槽
    if (slots.length + blockSlots.length < 2) {
      for (const pat of PROJ_PATTERNS) {
        const m = pat.re.exec(eqTex);
        if (!m) continue;
        const num = slots.length + blockSlots.length + 1;
        const target = m[0].trim();
        const placeholder = "\\boxed{\\text{投影项?}}";
        const distractors = pat.distractors(m);
        masked = masked.replace(m[0], placeholder);
        blockSlots.push({
          index: num,
          kind: "projection",
          rule: "B",
          label: "投影项?",
          placeholder,
          target,
          answer: target,
          distractors,
          options: [
            { key: "A", label: distractors[0], text: distractors[0], tex: distractors[0], ok: false },
            { key: "B", label: target, text: target, tex: target, ok: true },
            ...(distractors[1] ? [{ key: "C", label: distractors[1], text: distractors[1], tex: distractors[1], ok: false }] : []),
          ],
          reason: pat.reason,
          blockIndex: bIdx,
          tex: eqTex,
        });
        break;
      }
    }

    // 3. 规则 C：微元阶数与极限槽
    if (slots.length + blockSlots.length < 2) {
      for (const pat of SCALE_PATTERNS) {
        // 若同块已命中 n_x\Delta S 等投影槽且当前模式只是 dS，不重复挖空
        if (pat.answer === "dS" && blockSlots.length > 0) continue;
        const m = pat.re.exec(eqTex);
        if (!m) continue;
        const num = slots.length + blockSlots.length + 1;
        const target = m[0].trim();
        const placeholder = blockSlots.length > 0 ? `\\boxed{\\text{(${num}) 微元量?}}` : "\\boxed{\\text{微元量?}}";
        const answer = pat.answer || target;
        const options = pat.options || [
          { key: "A", label: pat.distractors[0], text: pat.distractors[0], tex: pat.distractors[0], ok: false },
          { key: "B", label: target, text: target, tex: target, ok: true },
        ];
        masked = masked.replace(m[0], placeholder);
        blockSlots.push({
          index: num,
          kind: "scale",
          rule: "C",
          label: blockSlots.length > 0 ? `(${num}) 微元量?` : "微元量?",
          placeholder,
          target,
          answer,
          distractors: pat.distractors,
          options,
          reason: pat.reason,
          blockIndex: bIdx,
          tex: eqTex,
        });
        break;
      }
    }

    for (const sl of blockSlots) {
      sl.maskedTex = masked;
      slots.push(sl);
    }
  }
  return slots;
}
/** 作答换成可求值的写法：小数逗号、√3、上标、乘号、末尾写上的单位。 */
function answerExpr(text) {
  let s = String(text || "").trim().replace(/\s+/g, " ");
  if (/^[^.]*,[^.,]*$/.test(s) && /\d,\d/.test(s)) s = s.replace(",", ".");
  s = s.replace(/[，]/g, ",").replace(/[·×]/g, "*").replace(/²/g, "^2").replace(/³/g, "^3")
    .replace(/\s*(?:[kMGmμu]?Pa|[kM]?N|mm|cm|m|°)(?:\^?[23])?(?:\s*\/\s*[a-zA-Z]+(?:\^?[23])?)?\s*$/, "")
    .replace(/√\s*(\d+(?:\.\d+)?|[a-zA-Zπ]+)/g, "√($1)");
  return s.trim();
}
/**
 * 数值自查的题面：把笔记里要填的那几个值换成带号的空框（$\sigma_n=\boxed{1}\ \mathrm{MPa}$），已知的照旧。
 * 先找「量=值」，找不到（法向力为 $10\sqrt3\ \mathrm{kN}$）再找值本身；都在上一个空的后面找，免得换到已知里同样的数。
 */
function maskValues(markdown, fields) {
  let out = String(markdown || ""), from = 0;
  fields.forEach((f, i) => {
    const box = `\\boxed{${i + 1}}`;
    for (const probe of [`${f.lhs}=${f.show}`, `${f.lhs} = ${f.show}`, f.show]) {
      const at = out.indexOf(probe, from);
      if (at < 0) continue;
      const start = at + probe.length - f.show.length;
      out = out.slice(0, start) + box + out.slice(start + f.show.length);
      from = start + box.length;
      return;
    }
  });
  return out;
}

/** 判一个空：作答求值后和笔记的值相差 0.5% 以内算对（写 21.7 和 12.5√3 都行）。 */
function judge(field, text) {
  const expr = answerExpr(text);
  if (!expr) return { ok: false, empty: true, value: null, error: "" };
  let value;
  try { value = FI.calculate(expr); } catch (error) { return { ok: false, empty: false, value: null, error: error.message }; }
  const ok = field.expect.some((v) => Math.abs(value - v) <= Math.max(1e-9, Math.abs(v) * 5e-3));
  return { ok, empty: false, value, error: "" };
}

// ---- 路线 -------------------------------------------------------------------

/** 这一步在页面上怎么学：read 照读、reveal 遮住再揭开、ask 没写答案只自评、check 数值自查机判。 */
function actOf(step, group, parts) {
  if (step.role === "conclusions" || step.role === "links" || step.role === "summary") return "read";
  if (step.kind === "check") return "check";
  if (step.kind === "ask") return "ask";
  if (step.kind !== "reveal") return "read";
  // 例站第一道是示范，步骤都摆出来；揭开后什么也不多的（只有一个标签）也不用遮。
  if (group.mode === "demo") return "read";
  return parts.body || step.figures?.length ? "reveal" : "read";
}

/** 免修题：每站最后一条（接上、收没有）。推取最后一步带式子的推导，例取最后一组数值自查。 */
function waiverOf(key, steps) {
  const last = (fn) => [...steps].reverse().find(fn) || null;
  if (key === "know") return last((s) => s.raw.role === "term") || last((s) => s.act === "reveal");
  if (key === "derive") return last((s) => s.act === "reveal" && s.parts.blocks.length) || last((s) => s.act === "reveal");
  if (key === "example") return last((s) => s.act === "check") || last((s) => s.act === "reveal");
  if (key === "discern") return last((s) => s.act === "reveal");
  return null;
}

/**
 * 把切好的笔记排成路线：只留有步的站（缺哪站不显示哪站），每一步带上 id、学法、几样内容、式号。
 * 式号只在推、例两站：一节里的独立公式块按先后编 (1)(2)…；收站的自查按问编号。
 * 篇首的入口行和摘要不当一步走（没什么可遮、可想的），放进 head，接上站的图版和路线总览摆它们。
 */
function buildRoute(note) {
  const stations = [], all = [], head = {};
  note.stations.forEach((st, index) => {
    const steps = [], ids = new Map();
    st.groups.forEach((g, gi) => {
      let eq = 0, asked = 0;
      g.steps.forEach((raw) => {
        if (st.key === "link" && g.kind === "head" && (raw.role === "links" || raw.role === "summary")) { head[raw.role] ||= raw; return; }
        const parts = partsOf(raw);
        const base = `${st.key}|${g.title}|${String(raw.question || raw.label || "").trim()}`;
        const n = (ids.get(base) || 0) + 1;
        ids.set(base, n);
        const step = { id: n > 1 ? `${base}#${n}` : base, station: st.key, group: g, groupIndex: gi, raw, parts, act: actOf(raw, g, parts),
          line: raw.ranges?.length ? raw.ranges[0][0] : (raw.from?.line ?? (raw.refs?.[0]?.line ?? -1)), figures: raw.figures || [] };
        if (BY_GROUP.has(st.key) && parts.blocks.length) step.eqs = parts.blocks.map(() => ++eq);
        if (raw.role === "question") step.number = ++asked;
        if (step.act === "check") step.fields = fieldsOf(raw);
        if (step.act === "check" && !step.fields.length) step.act = "read";
        const slots = extractSlots(step);
        if (slots.length) step.slots = slots;
        steps.push(step);
      });
    });
    if (!steps.length) return;
    steps.forEach((s, i) => { s.index = i; });
    const station = { key: st.key, name: st.name, index, groups: st.groups, steps, text: TEXT[st.key] };
    station.waiver = waiverOf(st.key, steps);
    if (station.waiver) station.waiver.waiver = true;
    stations.push(station);
    all.push(...steps);
  });
  all.forEach((s, i) => { s.order = i; });
  return { note, head, stations, steps: all, byId: new Map(all.map((s) => [s.id, s])) };
}

const stationOf = (route, key) => route.stations.find((s) => s.key === key) || null;
/** 纸上摆哪些步：推、例按小节，其余按站。 */
function scopeOf(route, step) {
  const st = stationOf(route, step.station);
  return BY_GROUP.has(step.station) ? st.steps.filter((s) => s.group === step.group) : st.steps;
}

// ---- 记录 -------------------------------------------------------------------

/** 记录放在哪：研读/记录/<课程文件夹>/<笔记文件名>.json，一篇一个（复习速刷传 REVIEW_DIR，放研读/速刷/）。 */
function recordPath(notePath, dir = RECORD_DIR) {
  const parts = String(notePath || "").split("/");
  const name = (parts.pop() || "").replace(/\.md$/i, "");
  const folder = parts.pop() || "未归课";
  return `${dir}/${folder}/${name}.json`;
}
function emptyRecord(note = {}) {
  return { version: RECORD_VERSION, note: note.path || "", course: note.meta?.course || "", date: note.meta?.date || "",
    updated: 0, at: null, steps: {}, stations: {}, acts: {}, checks: {} };
}
const obj = (x) => (x && typeof x === "object" && !Array.isArray(x) ? x : {});
const time = (x) => (Number.isFinite(x) && x > 0 ? x : 0);
/** 盘上读来的记录：认不出的字段丢掉，坏了就当空的（写回时不会把坏内容带下去）。 */
function cleanRecord(raw, note) {
  const base = emptyRecord(note), r = obj(raw);
  const out = { ...base, note: typeof r.note === "string" ? r.note : base.note, course: typeof r.course === "string" ? r.course : base.course,
    date: typeof r.date === "string" ? r.date : base.date, updated: time(r.updated) };
  const at = obj(r.at);
  out.at = typeof at.step === "string" ? { step: at.step, station: String(at.station || ""), screen: at.screen === "route" ? "route" : "station" } : null;
  for (const [id, s] of Object.entries(obj(r.steps))) {
    const x = obj(s), clean = {};
    for (const k of ["seen", "revealed", "hint", "checked", "at"]) if (time(x[k])) clean[k] = x[k];
    if (x.self === "got" || x.self === "miss") clean.self = x.self;
    if (Object.keys(clean).length) out.steps[id] = clean;
  }
  for (const [key, s] of Object.entries(obj(r.stations))) {
    const x = obj(s), clean = {};
    if (LEVELS.includes(x.rating)) clean.rating = x.rating;
    for (const k of ["waived", "failed", "at"]) if (time(x[k])) clean[k] = x[k];
    if (Object.keys(clean).length) out.stations[key] = clean;
  }
  // 研读（7.11.0 叙事推演流）的本幕自评：幕的 id（study-flow.js 的 act.key）→ {rating, at}。
  for (const [key, s] of Object.entries(obj(r.acts))) {
    const x = obj(s), clean = {};
    if (LEVELS.includes(x.rating)) clean.rating = x.rating;
    if (time(x.at)) clean.at = x.at;
    if (clean.rating) out.acts[key] = clean;
  }
  for (const [id, c] of Object.entries(obj(r.checks))) {
    const x = obj(c), attempt = (a) => {
      const y = obj(a);
      if (!time(y.at)) return null;
      const answers = Object.fromEntries(Object.entries(obj(y.answers)).filter(([, v]) => typeof v === "string").map(([k, v]) => [k, v.slice(0, 200)]));
      const ok = Object.fromEntries(Object.entries(obj(y.ok)).filter(([, v]) => typeof v === "boolean"));
      return { at: y.at, answers, ok };
    };
    const first = attempt(x.first);
    if (first) out.checks[id] = { first, last: attempt(x.last) || first, tries: Math.max(1, Math.floor(Number(x.tries) || 1)) };
  }
  return out;
}
function parseRecord(text, note) {
  if (!String(text || "").trim()) return emptyRecord(note);
  return cleanRecord(JSON.parse(text), note);
}
const serializeRecord = (record) => `${JSON.stringify(record, null, 1)}\n`;

/**
 * 把一串动作合并进记录（不改原对象）。动作：
 * at（学到哪）、seen、reveal、hide（再遮上）、hint、self（got / miss）、rate（本站自评，同档再点是撤销）、
 * rate-act（研读的本幕自评，同上）、waive（免修过了）、fail（免修没过）、
 * check（数值自查：首次作答只记一次，之后只更新 last；total 个空全对记会了）。
 */
function applyOps(record, ops) {
  const r = JSON.parse(JSON.stringify(record));
  for (const op of ops || []) {
    const at = time(op.at) || Date.now();
    const step = () => (r.steps[op.step] ||= {});
    const station = () => (r.stations[op.station] ||= {});
    switch (op.type) {
      case "at": r.at = { step: op.step, station: op.station || "", screen: op.screen === "route" ? "route" : "station" }; break;
      case "seen": if (!step().seen) step().seen = at; break;
      case "reveal": step().revealed = at; step().seen ||= at; break;
      case "hide": delete step().revealed; break;
      case "hint": step().hint = at; break;
      case "self": if (op.value === "got" || op.value === "miss") { step().self = op.value; step().at = at; } else delete step().self; break;
      case "rate": if (LEVELS.includes(op.value)) { station().rating = op.value; station().at = at; } else { delete station().rating; delete station().at; } break;
      case "rate-act": { const acts = (r.acts ||= {}); if (LEVELS.includes(op.value)) acts[op.act] = { rating: op.value, at }; else delete acts[op.act]; break; }
      case "waive": station().waived = at; delete station().failed; break;
      case "fail": station().failed = at; break;
      case "check": {
        const attempt = { at, answers: { ...op.answers }, ok: { ...op.ok } };
        const prev = r.checks[op.step];
        r.checks[op.step] = prev ? { first: prev.first, last: attempt, tries: (prev.tries || 1) + 1 } : { first: attempt, last: attempt, tries: 1 };
        step().checked = at; step().seen ||= at;
        // 全部空都对了才算会了（total 是这一步要填几个空；只填了两个、两个都对，不算）。
        if (op.total && Object.values(attempt.ok).filter(Boolean).length >= op.total) step().self = "got";
        break;
      }
      default: break;
    }
    for (const [id, s] of Object.entries(r.steps)) if (!Object.keys(s).length) delete r.steps[id];
    for (const [key, s] of Object.entries(r.stations)) if (!Object.keys(s).length) delete r.stations[key];
    r.updated = at;
  }
  return r;
}

// ---- 状态 -------------------------------------------------------------------

/** 一步做完没有：照读的看过就算，遮着的要揭开，没写答案的要自评，数值自查要交过或揭开。 */
function isDone(step, record) {
  const s = record.steps[step.id] || {};
  if (step.act === "reveal") return !!s.revealed;
  if (step.act === "ask") return !!s.self;
  if (step.act === "check") return !!(s.checked || s.revealed);
  return !!(s.seen || s.revealed);
}
const isMiss = (step, record) => (record.steps[step.id] || {}).self === "miss";

/** 一站的进度：做完几步、过没过（全做完或免修过了记 ∎）、去没去过、标红几处。 */
function stationStatus(station, record) {
  const s = record.stations[station.key] || {};
  const done = station.steps.filter((x) => isDone(x, record)).length;
  const visited = station.steps.some((x) => (record.steps[x.id] || {}).seen);
  return { done, total: station.steps.length, passed: !!s.waived || done === station.steps.length, waived: !!s.waived, failed: !!s.failed,
    visited, miss: station.steps.filter((x) => isMiss(x, record)).length, rating: s.rating || "" };
}

/**
 * 纸上每一步怎么摆（压法 A：当前和前一步留全文，更早的压成一行）：
 * compact 压成一行 · full 全文 · current 当前 · todo 灰着只露标签 · skip 跳过没学（灰的一行） · more 收进「还有 N 步」。
 * 题面（例题的 stem）一直全文：后面每一步都要对着它。
 * all 是「本站全揭」：整站全文，不压不遮。
 */
function rowsOf(route, current, record, { all = false } = {}) {
  const scope = all ? stationOf(route, current.station).steps : scopeOf(route, current);
  const at = scope.indexOf(current);
  let todo = 0;
  const after = scope.slice(at + 1).filter((s) => !isDone(s, record)).length;
  return scope.map((s, i) => {
    let show;
    if (all) show = s === current ? "current" : "full";
    else if (s.raw.role === "stem" && i !== at) show = "full";
    else if (i === at) show = "current";
    else if (i < at) show = !isDone(s, record) ? "skip" : i === at - 1 ? "full" : "compact";
    else if (isDone(s, record)) show = "compact";
    else show = after > TODO_ROWS + 1 && ++todo > TODO_ROWS ? "more" : "todo";
    return { step: s, show, miss: isMiss(s, record) };
  });
}

/** 页眉右边那个数：接上数条、认数卡、推数带式号的步、辨数易错、收数问；当前这步不在数的范围里就写它的标签。 */
function counterOf(route, step) {
  const st = stationOf(route, step.station), scope = scopeOf(route, step);
  const count = (list, unit, pre = "第 ") => {
    const i = list.indexOf(step);
    return i < 0 ? "" : `${pre}${i + 1} / ${list.length}${unit}`;
  };
  switch (step.station) {
    case "link": return count(st.steps.filter((s) => s.raw.role === "recall"), " 条") || labelOf(step);
    case "know": return count(st.steps, "", "卡 ");
    case "derive": return count(scope.filter((s) => s.eqs), " 步") || labelOf(step);
    case "discern": return count(st.steps.filter((s) => s.raw.role === "pitfall"), "", "易错 ") || labelOf(step);
    case "close": return count(st.steps.filter((s) => s.raw.role === "question"), " 问") || labelOf(step);
    default: return step.act === "check" ? "数值自查" : labelOf(step);
  }
}
/** 一步的名字（导航按钮、路线里用）：去掉末尾的冒号，太长截断。 */
function labelOf(step, max = 18) {
  const t = String(step.raw.role === "conclusions" ? "本课结论" : step.parts.head || step.raw.label || "").replace(/[：:]\s*$/, "").replace(/\$([^$]*)\$/g, "$1").trim();
  return [...t].length > max ? [...t].slice(0, max).join("") + "…" : t;
}
/** 小节的短名：去掉页码括号和冒号后面的说明（「例 3 · 拉杆斜截面：力和面积必须一起投影」→「例 3 · 拉杆斜截面」）。 */
const shortTitle = (title) => String(title || "").replace(/[（(][^（）()]*[）)]\s*$/, "").split(/[：:]/)[0].trim();

/** 前一步、后一步（跨站接着走）。 */
function neighbors(route, step) {
  return { prev: route.steps[step.order - 1] || null, next: route.steps[step.order + 1] || null };
}
/** 打开时停在哪：记录里学到的那一步；没有就是第一站第一步。 */
function resume(route, record) {
  const at = record.at?.step && route.byId.get(record.at.step);
  if (at) return at;
  return route.steps.find((s) => !isDone(s, record)) || route.steps[0] || null;
}

/**
 * 图版：这一步和它之前、已经揭开（或照读到）的步挂着的图。推、例按小节，例题往下接、前一张留着；
 * 其余只放最近的那一张。揭开这一步才换上它的图（图上常写着这一步的结果）。
 */
function plateOf(route, current, record, { all = false } = {}) {
  const scope = all ? stationOf(route, current.station).steps : scopeOf(route, current);
  const shown = (s) => all || isDone(s, record) || (s === current && (s.act === "read" || (record.steps[s.id] || {}).revealed));
  const upto = scope.slice(0, scope.indexOf(current) + 1).filter((s) => s.figures.length && shown(s));
  const figures = upto.flatMap((s) => s.figures.map((f) => ({ ...f, step: s })));
  const stack = current.station === "example";
  const pick = stack ? figures : figures.slice(-1);
  // 推站的「已揭开」：揭开过的式子，带式号。
  const known = current.station === "derive" ? scope.filter((s) => s.eqs && (all || (record.steps[s.id] || {}).revealed || s.act === "read" && isDone(s, record)))
    .flatMap((s) => s.parts.blocks.map((tex, k) => ({ n: s.eqs[k], tex: stripCue(tex) }))) : [];
  return { figures: pick, stack, known };
}

/**
 * 接上站的「板书」：从范围说明里认「第 1–2 页是……；第 3 页是……」，排成页码条；PDF 取篇首那一站里第一个 .pdf 链接。
 * 认不出两段以上就不画。
 */
function boardMap(route) {
  const link = stationOf(route, "link");
  if (!link) return null;
  const range = link.steps.find((s) => /范围/.test(s.raw.label || ""));
  const text = range ? String(range.raw.markdown || "") : "";
  const segments = [];
  for (const m of text.matchAll(/第\s*(\d+)(?:\s*[–—~-]\s*(\d+))?\s*页(?:是|为|讲|：|:)?\s*([^；;。，,]*)/g))
    segments.push({ from: Number(m[1]), to: Number(m[2] || m[1]), text: m[3].trim() });
  if (segments.length < 2) return null;
  const pdf = /\[\[([^\]|#]+\.pdf)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]/i.exec(link.steps.map((s) => s.raw.markdown).join("\n"))?.[1] || "";
  return { pdf, pages: Math.max(...segments.map((s) => s.to)), segments };
}

/** 标红的步（自评不会的），收站的图版按站列出来，点了回到那一步。 */
const missed = (route, record) => route.steps.filter((s) => isMiss(s, record));

module.exports = {
  RECORD_DIR, REVIEW_DIR, RECORD_VERSION, LEVELS, LEVEL_LABEL, TEXT, MODE, BY_GROUP, TODO_ROWS,
  mathBlocks, stripCue, resultTex, firstSentence, partsOf, texToExpr, expectOf, fieldsOf, extractSlots, answerExpr, maskValues, judge,
  buildRoute, stationOf, scopeOf, recordPath, emptyRecord, cleanRecord, parseRecord, serializeRecord, applyOps,
  isDone, isMiss, stationStatus, rowsOf, counterOf, labelOf, shortTitle, neighbors, resume, plateOf, boardMap, missed,
};
