"use strict";

/**
 * 研读：把一篇课堂笔记切成六站——接上 · 认 · 推 · 例 · 辨 · 收，每站若干步。
 *
 * 纯函数，不碰 DOM、不碰 Obsidian，测试直接读库里的真笔记。笔记就是数据：研读页每次打开都从源码切，
 * 不存副本，自己只记「学到哪、自评什么」。一步只记它在原文的行号（0 起、含两端），显示时交给
 * Obsidian 渲染那几行；遮住只是学习动作，覆盖检查保证每一块都落进某一站的某一步。
 *
 * 认块、认题、图注、页码沿用 reading-rail-model.js（翻页阅读器同一套）。各站从哪取、标签怎么分，
 * 见 docs/架构与边界.md「研读」。
 */

const RR = require("./reading-rail-model");
/** 文件头的字节序标记（U+FEFF）。写成码位，免得源码里藏一个看不见的字符。 */
const BOM = new RegExp("^" + String.fromCharCode(0xfeff));

const STATIONS = [
  { key: "link", name: "接上" },
  { key: "know", name: "认" },
  { key: "derive", name: "推" },
  { key: "example", name: "例" },
  { key: "discern", name: "辨" },
  { key: "close", name: "收" },
];

// ---- 小节标题 -----------------------------------------------------------------
// 标题先去掉编号（「3 · 」「2.1 」「12. 」）和末尾页码（pageIn），再按下面的词归类。

const AREA = { intro: /课前衔接|课前导入/, after: /课后巩固|课后总结|巩固与总结/, core: /课堂核心|核心笔记/ };
const AREA_TITLE = /^(?:课前衔接与导入|课前衔接|课堂核心笔记|课后巩固与总结|课后巩固)(?:\s*[·：:].*)?$/;
/** 旧版笔记没有三个主区，二级标题本身就是小节：这些词归课后。 */
const AFTER_TITLE = /总结|自查|自测|易错|速查|来源|引用|参考|作业|术语对照|对照阅读|勘误/;
const TITLE = {
  twoWays: /国内[\s\S]*国外|国外[\s\S]*国内/,
  meta: /日期|范围|材料|来源|依据|边界|目标|入口|原资料|起止|授课|核实|定位|资料/,
  glossary: /术语|意大利语|中意|语速查/,
  pitfall: /易错|混淆|丢分|失分|出错|误区|陷阱|辨析|必须分清|容易错|勘误/,
  selfcheck: /自查|自测|自检|检查自己|不看解答|口头解释|三个问题检查/,
  refs: /来源|引用|参考资料|参考与|参考来源|对照阅读|讲解方法|借鉴/,
  practice: /课后练习|自主练习|动手|练习安排/,
  homework: /作业/,
  method: /通法|主线|顺序|解题步骤|解题方法|怎么选|如何选择|判断入口|知识脉络|固定走|四个判断|选法/,
  summary: /速查|公式表|结论|要点|带走|总结|复盘|核心公式|矩阵/,
  records: /记录|答案汇总|核实|核对|代码入口|运行|复现|日历对照/,
};
/** 题目小节：RR.isProblem 之外，这几种开头也是题。 */
const EXAMPLE_EXTRA = /^(?:综合题|课后题|课后例|补充强化|补充习题)/;

// ---- 加粗标签 -----------------------------------------------------------------

const LABEL = {
  step: /^(?:步骤|第\s*[一二三四五六七八九十\d]+\s*步|step\s*\d|解法\s*[一二三四\d])/i,
  stem: /^(?:题目|已知|求|来源|条件|数据|题意|原题|要求)$/,
  check: /数值自查|数值复算|数值与检查|小算例|数值检查|数值验证/,
  answer: /^(?:答案|答|核对答案|参考答案|答案提示)\s*(?:[\d①-⑩]+(?:\s*[–—~-]\s*[\d①-⑩]+)?)?$/,
  question: /^自查\s*[\d①-⑩]*$|^自查问题$/,
  meta: /范围|日期|核实|依据|整理|说明$|入口|原资料|主资料|课件|原题|程序|定位|起点|终点|停课|已确认|本篇性质|图文|读法|联动|编写|图源|查阅|声明|边界$|衔接|回接|预备知识|已建笔记|^\[\d+\]/,
  pitfall: /易错|混淆|误区|陷阱|常见错误|勘误|辨析|反例|正负号边界|符号边界/,
  method: /主线|通法|顺序/,
  next: /迁移|衔接|下次|下一步|下一课|后续|预习|动手|延伸|拓展|作业/,
};
/**
 * 认站的卡：加粗标签是一个术语、记号或约定，后面那段是它的含义——遮住含义，先说再揭开。
 * 不算卡的是「说明」，照样排在认站里、不遮：问句（为什么要换模型）、泛称（单位、思路、假设）、
 * 一句话（残差小不等于位置准确）、步骤、出处和元信息。括号里的「（复习）」「（原文）」不参与判断。
 */
const QUESTION = /为什么|为何|怎样|怎么|如何|何时|何处|是否|能否|可否|什么|哪|谁|几个|多少|吗|呢|[？?]/;
const SENTENCE = /不等于|不是|不能|不会|不要|不必|不一定|并非|并不|没有|无须|无需|必须|应当|应该|只能|才能|就是|只是|要先|还会|^先|^再|^别|^勿|^把|^用|^将|^从|^由|^对|^只|^仅|^也|^还|^另|^后面|^两者|^少|^漏|^错|时$/;
const GENERIC = /^(?:单位|说明|注意|提示|提醒|补充|备注|小结|总结|直觉|物理直觉|理解|图解|读图|例子|小例|要点|关键|思路|检查|结论|结果|方法|做法|原因|目的|背景|前提|假设|条件|建模|模型|图像|物理图像|意义|物理意义|推导|证明|验证|验算|讨论|分析|解释|定义|性质|特点|应用|用法|注|补记|设定|记号|约定|主线|衔接|问题|物理问题|工程问题)$|(?:检查|核对|补充|规律|写法|做法|读法|口诀|技巧|主线|的)$/;
/** 日期、课次（「9/30（周三）L06」）不是术语。 */
const DATED = /\d+\s*\/\s*\d+|\d+\s*月|周[一二三四五六日]|^L\d+|^E\d+/;

const bare = (label) => String(label || "").replace(/[（(][^（）()]*[）)]/g, "").trim();
function isTerm(label) {
  const t = bare(label);
  if (!t || [...t].length > 16 || /[：:；;，,。]/.test(t)) return false;
  return ![QUESTION, SENTENCE, GENERIC, DATED, LABEL.step, LABEL.stem, LABEL.meta, LABEL.pitfall, LABEL.check, LABEL.answer, LABEL.question]
    .some((re) => re.test(t));
}

/** 段首加粗：**标签**：正文 / **标签：**正文 / **标签**。正文 / **术语**（原文）正文 / 单独一行 **标签**。 */
const BOLD = /^\*\*(?!\*)([\s\S]+?)\*\*(?!\*)/;
function boldLead(text) {
  const t = String(text || "").trimStart(), m = BOLD.exec(t);
  if (!m) return null;
  const inner = m[1].trim(), after = t.slice(m[0].length);
  const original = /^\s*[（(]([^（）()]*[A-Za-zÀ-ÿ][^（）()]*)[）)]/.exec(after)?.[1]
    || /[（(]([^（）()]*[A-Za-zÀ-ÿ][^（）()]*)[）)]\s*$/.exec(inner)?.[1] || "";
  return {
    label: inner.replace(/[：:。.，,；;]\s*$/, "").trim(),
    rest: after.replace(/^\s*[：:。.，,]\s*/, "").trim(),
    original: original.trim(),
  };
}

// ---- 块 ----------------------------------------------------------------------

const COMMENT = /^<!--[\s\S]*-->$/;
const RULE = /^(?:[-*_]\s*){3,}$/;
const HTML_LINE = /^<\/?(?:details|summary|br|div)\b[^>]*>(?:[^<]*<\/summary>)?$/i;
const CAPTION = /^(?:[*_](?![*_\s])[\s\S]*[^*_\s][*_]|图\s*\d+\s*[｜|:：][\s\S]*|图中[\s\S]*)$/;
const READ_FIGURE = /^(?:\*\*)?(?:上图|读图|由图|从图)/;
/** 接在式子后面的这些段落是上一步的续句，不另起一步。 */
const CONTINUE = /^(?:同理|其中|这里|此处|于是|所以|因此|由此|即|此时|式中|上式|代入|可见|也就是说|换句话说)/;
const ITEM = /^(\s*)(?:[-*+]|\d+[.)])\s+/;

/** RR.scan 的块再细分一层：注释、分隔线、HTML 外壳不算内容；单行 $$…$$ 是公式。 */
function kindOf(block) {
  if (block.type !== "para") return block.type;
  if (COMMENT.test(block.text)) return "comment";
  if (RULE.test(block.text)) return "rule";
  if (block.text.split("\n").every((l) => HTML_LINE.test(l.trim()))) return "html";
  if (/^\$\$[\s\S]+\$\$$/.test(block.text)) return "math";
  return "para";
}
const SKIP = new Set(["heading", "comment", "rule", "html"]);

/** 列表拆成项：和第一项同一缩进（或更浅）的项目符号起一项，其余行跟着上一项。 */
function listItems(block, lines) {
  const items = [];
  let base = null;
  for (let i = block.start; i <= block.end; i++) {
    const m = ITEM.exec(lines[i]);
    if (m && (base === null || m[1].length <= base)) { base ??= m[1].length; items.push({ start: i, end: i }); }
    else if (items.length) items[items.length - 1].end = i;
  }
  return items.map((it) => ({ ...it, kind: "item", text: lines.slice(it.start, it.end + 1).join("\n") }));
}
const itemBody = (text) => String(text).replace(/^\s*(?:[-*+]|\d+[.)])\s+(?:\[.\]\s+)?/, "");

/** 公式块首行的步骤标签：\text{斜面应力：}\quad … */
function mathLabel(tex) {
  const first = String(tex).replace(/^\s*\$\$\s*/, "").split("\n").find((l) => l.trim() && l.trim() !== "$$") || "";
  return /^\s*\\text\{([^}]*)\}/.exec(first)?.[1].trim() || "";
}

/** 一段话的头一句，做没有标签的步骤的标签。 */
function leadText(text, max = 28) {
  const t = String(text || "").replace(/^\s*(?:[-*+]|\d+[.)])\s+(?:\[.\]\s+)?/, "").replace(/^>\s*(?:\[![^\]]*\][-+]?\s*)?/, "").split("\n")[0].trim();
  const cut = /[。；！？!?]/.exec(t);
  const s = cut ? t.slice(0, cut.index + 1) : t;
  return [...s].length > max ? [...s].slice(0, max).join("") + "…" : s;
}

/** 正文里的引用 [1]、[2]，不含 [[链接]] 和 [文字](网址)。 */
function citesIn(text) {
  const out = new Set();
  for (const m of String(text).matchAll(/(?<!\[)\[(\d{1,2})\](?![\](])/g)) out.add(Number(m[1]));
  return [...out].sort((a, b) => a - b);
}

/** ==结论== 的句子。 */
const marksIn = (text) => [...String(text).matchAll(/==([^=\n]+)==/g)].map((m) => m[1].trim());

// ---- 自查：问和答 ------------------------------------------------------------

/**
 * 一条自查拆成问和答。四种写法：加粗问句后接答（**为什么……？** 答）、「——」后接答、
 * 「答：」「答案：」后接答、问句后直接接答（取最后一个问号）。没有问号也没有记号的是一道没写答案的题。
 */
function splitQA(markdown) {
  const t = itemBody(markdown).trim();
  const bold = /^\*\*([^*]+?[？?])\*\*\s*([\s\S]*)$/.exec(t);
  if (bold) return { question: bold[1].trim(), answer: bold[2].trim() };
  const mark = /\s*(?:——|\*\*答案?\*\*\s*[：:]|\*\*答案?[：:]\*\*|答案?\s*[：:])\s*/.exec(t);
  if (mark && mark.index > 0) return { question: t.slice(0, mark.index).trim(), answer: t.slice(mark.index + mark[0].length).trim() };
  // 问号不能在公式或代码里。
  const masked = t.replace(/\$[^$]*\$|`[^`]*`/g, (s) => " ".repeat(s.length));
  const q = Math.max(masked.lastIndexOf("？"), masked.lastIndexOf("?"));
  if (q > 0 && t.slice(q + 1).trim()) return { question: t.slice(0, q + 1).trim(), answer: t.slice(q + 1).trim() };
  return { question: t, answer: "" };
}
const isQuestion = (text) => /[？?]/.test(String(text).replace(/\$[^$]*\$|`[^`]*`/g, ""));

// ---- 数值自查 ----------------------------------------------------------------

/**
 * 数值自查里「量 = 数」的行内式，留给研读页机判：$\sigma_n=37.5\ \mathrm{MPa}$ → 左边、右边。
 * 「取」「若」「设」「沿用」引出的那一小句是已知（given），到下一个逗号、分号或句号为止；其余是要对的结果。
 */
const GIVEN = /取|若|设|令|沿用|已知|给定/g;
function valuesIn(text) {
  const src = String(text), out = [];
  // 公式里的逗号、「设」字不算：先把行内式抹成空格再找小句。
  const plain = src.replace(/\$[^$]*\$/g, (s) => " ".repeat(s.length));
  const breaks = [...plain.matchAll(/[，,；;。]/g)].map((m) => m.index);
  const starts = [...plain.matchAll(GIVEN)].map((m) => m.index);
  for (const m of src.matchAll(/\$([^$]+)\$/g)) {
    const from = starts.filter((s) => s < m.index).pop();
    const given = from !== undefined && (breaks.find((b) => b > from) ?? src.length) > m.index;
    // 「法向力为 $10\sqrt3\ \mathrm{kN}$」：量写在正文里，式子里只有数。
    const named = !m[1].includes("=") && /\d/.test(m[1]) && /([^\s，,。；;、$]{1,8}?)(?:约为|为|等于)\s*$/.exec(src.slice(Math.max(0, m.index - 12), m.index));
    if (named) { out.push({ lhs: named[1], rhs: m[1].trim(), given }); continue; }
    for (const piece of m[1].split(/,\s*|，|\\quad|\\qquad|、/)) {
      const eq = /^\s*([^=<>]+?)\s*=\s*(.*\d.*?)\s*$/.exec(piece);
      if (eq && !/=/.test(eq[2].replace(/\\approx/g, ""))) out.push({ lhs: eq[1].trim(), rhs: eq[2].trim(), given });
    }
  }
  return out;
}

// ---- 解析 --------------------------------------------------------------------

function frontmatter(lines) {
  const data = {}, at = {};
  if (lines[0]?.trim() !== "---") return { data, at, end: -1 };
  const end = lines.findIndex((l, i) => i > 0 && l.trim() === "---");
  if (end < 0) return { data, at, end: -1 };
  const scalar = (v) => {
    const t = String(v).trim();
    if (/^\[.*\]$/.test(t)) return t.slice(1, -1).split(",").map(scalar).filter((x) => x !== "");
    return t.replace(/^(["'])([\s\S]*)\1$/, "$2");
  };
  let key = null;
  for (let i = 1; i < end; i++) {
    const m = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(lines[i]);
    if (m) { key = m[1]; data[key] = scalar(m[2]); at[key] = i; continue; }
    const item = /^\s+-\s+(.*)$/.exec(lines[i]);
    if (item && key) { if (!Array.isArray(data[key])) data[key] = []; data[key].push(scalar(item[1])); }
  }
  return { data, at, end };
}

/**
 * 标题末尾括号里的出处页码：「（板书第 6–8 页）」「（PDF 第 3、6 页）」「（pp.1–2）」「（板书 p.2–3；力系解释为自编）」。
 * RR.pageOf 只管阅读器目录的徽标（通名出处跟页码一起拆走、两处页码不拆）；这里还要页码前的出处名，另写一份。
 * 返回去掉页码括号的标题、页码（统一写成 p.6–8）和页码前的出处名（板书、PDF、讲义……）。
 */
const PAGE = /(?:(板书|PDF|讲义|课件|教材|原件|E\d+)\s*)?(?:pp?\.\s*|第\s*)(\d+(?:\s*(?:[–—~-]|、|，|,)\s*\d+)*)\s*页?/i;
function pageIn(heading) {
  const text = String(heading || "");
  const m = /\s*[（(]([^（）()]*)[）)]\s*$/.exec(text);
  const hit = m && m.index > 0 ? PAGE.exec(m[1]) : null;
  if (!hit) return { title: text, page: "", from: "" };
  return { title: text.slice(0, m.index).trim(), page: "p." + hit[2].replace(/\s/g, "").replace(/[—~-]/g, "–").replace(/[，,]/g, "、"), from: hit[1] || "" };
}
const cleanTitle = (heading) => pageIn(heading).title.replace(/^\s*\d+(?:\.\d+)*\s*(?:[·.、．:：]\s*)?/, "").trim();

/** 笔记顶上的「上一篇」「下一篇」：别名或「上一篇：」后面的那个链接。 */
function neighbours(text) {
  const out = { prev: "", next: "" };
  for (const m of String(text).matchAll(/(?:(上一篇|下一篇)\s*[：:]\s*)?\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]*))?\]\]/g)) {
    const role = m[1] || (/上一篇/.test(m[3] || "") ? "上一篇" : /下一篇/.test(m[3] || "") ? "下一篇" : "");
    if (role === "上一篇" && !out.prev) out.prev = m[2].trim();
    if (role === "下一篇" && !out.next) out.next = m[2].trim();
  }
  return out;
}

/**
 * 小节分组。一道题连同它的小节是一组（题内的四级标题当步骤标签）；其余每个标题下直属的块是一组。
 * 篇首（一级标题和第一个二级标题之间）是一组。每组带上主区：intro / core / after / head。
 */
function groupsOf(doc, blocks) {
  const H = doc.headings, groups = [];
  const end = H.map((h, i) => { for (let j = i + 1; j < H.length; j++) if (H[j].level <= h.level) return H[j].line; return doc.lines; });
  const parent = H.map((h, i) => { for (let j = i - 1; j >= 0; j--) if (H[j].level < h.level) return j; return -1; });
  const topOf = (i) => { let k = i; while (parent[k] >= 0 && H[parent[k]].level > 1) k = parent[k]; return k; };
  // 研读的叙事推演流（7.11.0）按「幕」走：主区（三个二级主区）底下那一层标题是一幕；旧版笔记没有主区，二级标题本身是一幕。
  // 幕里更深的标题（题内的四级标题、节里的小节）跟着这一幕。
  const actOf = (i) => {
    const top = topOf(i);
    if (i === top || !AREA_TITLE.test(cleanTitle(H[top].heading))) return top;
    let k = i;
    while (parent[k] !== top) k = parent[k];
    return k;
  };
  const areaOf = (i) => {
    const t = H[topOf(i)].heading;
    for (const [area, re] of Object.entries(AREA)) if (re.test(t)) return area;
    return AFTER_TITLE.test(t) ? "after" : "core";
  };
  const first = H.findIndex((h) => h.level >= 2);
  const headEnd = first < 0 ? doc.lines : H[first].line;
  groups.push({ index: -1, kind: "head", area: "head", title: "篇首", blocks: blocks.filter((b) => b.start < headEnd && b.kind !== "heading") });
  const inside = new Set();
  H.forEach((h, i) => {
    if (h.level === 1 || inside.has(i) || h.line < headEnd) return;
    const area = areaOf(i), title = cleanTitle(h.heading);
    // 三个主区本身（「## 课后巩固与总结」）只是容器；旧版的「## 7. 课后总结与自查」是一个有内容的小节。
    const isArea = topOf(i) === i && AREA_TITLE.test(title);
    const example = !isArea && (RR.isProblem(doc, i) || EXAMPLE_EXTRA.test(title)) && !TITLE.selfcheck.test(title) && !TITLE.pitfall.test(title);
    if (example) {
      for (let j = i + 1; j < H.length && H[j].line < end[i]; j++) inside.add(j);
      groups.push({ index: i, kind: "example", area, title, blocks: blocks.filter((b) => b.start > h.line && b.start < end[i]) });
      return;
    }
    const stop = H[i + 1]?.line ?? doc.lines;
    groups.push({ index: i, kind: isArea ? "preface" : kindOfGroup(area, title), area, title, blocks: blocks.filter((b) => b.start > h.line && b.start < stop && b.kind !== "heading") });
  });
  for (const g of groups) {
    g.heading = g.index < 0 ? null : H[g.index];
    if (g.index >= 0) {
      const a = actOf(g.index), at = pageIn(H[a].heading);
      g.act = { line: H[a].line, title: cleanTitle(H[a].heading), page: at.page, pageFrom: at.from };
    } else g.act = null;
    // 页码：这一组的标题，没有就往上找。
    let k = g.index, page = "";
    let from = "";
    while (k >= 0 && !page) { ({ page, from } = pageIn(H[k].heading)); k = parent[k]; }
    g.page = page;
    g.pageFrom = from;
  }
  return groups.filter((g) => g.blocks.some((b) => !SKIP.has(b.kind)));
}

function kindOfGroup(area, title) {
  if (area === "intro") {
    if (TITLE.twoWays.test(title)) return "twoWays";
    if (TITLE.meta.test(title)) return "meta";
    if (TITLE.glossary.test(title)) return "glossary";
    return "introTopic";
  }
  if (TITLE.glossary.test(title)) return "glossary";
  const pit = TITLE.pitfall.test(title), self = TITLE.selfcheck.test(title);
  if (pit && self) return "pitfallSelf";
  if (pit) return "pitfall";
  if (self) return "selfcheck";
  if (TITLE.refs.test(title)) return "refs";
  if (TITLE.practice.test(title)) return "practice";
  if (TITLE.homework.test(title)) return "homework";
  if (area === "core") return "concept";
  for (const kind of ["method", "summary", "records"]) if (TITLE[kind].test(title)) return kind;
  return "after";
}
/** 这几种组逐条切：一条易错、一问自查、一个术语各是一步。 */
const BY_ITEM = new Set(["pitfall", "selfcheck", "pitfallSelf", "glossary"]);
/** 讲授小节里的加粗标签清单也逐项切。 */
const SPLIT_LISTS = new Set(["concept", "introTopic"]);
/** 这几种组整组一步：参考来源、作业清单、运行记录只是对照着读，十几行拆成十几步没有意义。 */
const MERGED = new Set(["refs", "homework", "records"]);

/** 一张图连同它的图注和「读图」：挂在它前面那一步上，揭开那一步才换上（设计定案 6）。 */
function figureItem(blocks, k) {
  const b = blocks[k], parts = [b], rows = b.text.split("\n");
  const images = rows.map((l, n) => ({ n, img: RR.imageIn(l.trim()) })).filter((x) => x.img);
  const rest = rows.filter((l) => !RR.imageIn(l.trim())).join("\n").trim();
  let caption = rest && CAPTION.test(rest) ? rest : "", read = "", j = k;
  if (!rest && blocks[j + 1]?.kind === "para" && CAPTION.test(blocks[j + 1].text)) { caption = blocks[j + 1].text; parts.push(blocks[++j]); }
  if (blocks[j + 1]?.kind === "para" && READ_FIGURE.test(blocks[j + 1].text)) { read = blocks[j + 1].text; parts.push(blocks[++j]); }
  const figures = images.map(({ n, img }) => ({ line: b.start + n, link: img.link, alt: img.alt, markdown: img.markdown, caption, read }));
  const number = /^\s*[*_]?\s*图\s*(\d+)/.exec(caption)?.[1] || /^\s*图\s*(\d+)/.exec(images[0]?.img.alt || "")?.[1];
  if (number) figures.forEach((f) => { f.number = Number(number); });
  return { parts, figures, last: j };
}

/**
 * 一组切成单元，一个单元就是一步：
 * - 加粗标签开头的段落起一步；公式、代码跟着它，式子后面的段落（「同理……」）也跟着。
 * - 没有标签的段落自己是一步，标签取头一句。
 * - 图（连同图注、读图）挂在前面那一步上；组里第一块就是图，就挂到下一步。
 * - 带 \text{} 标签的公式，前面没有段落时自己起一步；题内的四级标题给下一步当标签。
 * - BY_ITEM 的组里列表逐项、段落逐段各是一步。
 */
function unitsOf(group, lines) {
  const units = [], blocks = group.blocks, byItem = BY_ITEM.has(group.kind);
  let cur = null, waiting = [], heading = null, answersNext = false;
  const open = (first) => {
    cur = { parts: [], figures: [], math: 0, code: 0, heading, first, lastKind: "" };
    heading = null;
    units.push(cur);
    for (const f of waiting) addFigure(cur, f);
    waiting = [];
    return cur;
  };
  const add = (u, part) => {
    u.parts.push(part);
    u.lastKind = part.kind;
    if (part.kind === "math") u.math++;
    if (part.kind === "code") u.code++;
  };
  const addFigure = (u, f) => { f.parts.forEach((p) => u.parts.push(p)); u.figures.push(...f.figures); u.lastKind = "figure"; };
  for (let k = 0; k < blocks.length; k++) {
    const b = blocks[k];
    if (b.kind === "heading") { heading = b; cur = null; continue; }
    // <details><summary>展开核对思路</summary> 底下的列表是答案。
    if (b.kind === "html" && /<summary>[^<]*(?:答案|核对|思路|提示)/.test(b.text)) answersNext = true;
    if (SKIP.has(b.kind)) continue;
    if (b.kind === "figure") {
      const f = figureItem(blocks, k);
      k = f.last;
      if (cur) addFigure(cur, f); else waiting.push(f);
      continue;
    }
    if (b.kind === "math" || b.kind === "code") {
      const labelled = b.kind === "math" && !!mathLabel(b.text);
      if (!cur || (cur.mathOnly && labelled && cur.math)) { open(b); cur.mathOnly = true; }
      add(cur, b);
      continue;
    }
    // 「**名称**：取值」式的清单（AGENTS.md：约束度、适用条件这类写成加粗标签开头的列表）在讲授小节里逐项拆，
    // 每项可能是一张术语卡；不带标签的步骤列表（解题通法六条）整张一步。
    const items = b.kind === "list" ? listItems(b, lines) : [];
    const definitions = SPLIT_LISTS.has(group.kind) && items.length > 1 && items.filter((it) => boldLead(itemBody(it.text))).length * 2 > items.length;
    if (b.kind === "list" && (byItem || definitions)) {
      for (const item of items) { add(open(item), item); cur.answerItem = answersNext; }
      answersNext = false;
      continue;
    }
    if (b.kind === "para") {
      const lead = boldLead(b.text);
      const continues = cur && !lead && !byItem && (cur.lastKind === "math" || cur.lastKind === "code" || CONTINUE.test(b.text));
      if (continues) { add(cur, b); continue; }
      add(open(b), b);
      continue;
    }
    // 列表、表格：上一段以冒号引出它的，跟着上一段；否则自己一步。引用框（callout）自己一步。
    const last = cur?.parts[cur.parts.length - 1];
    if ((b.kind === "list" || b.kind === "table") && cur && last?.kind === "para" && /[：:]\s*$/.test(last.text)) { add(cur, b); continue; }
    add(open(b), b);
  }
  if (waiting.length) { open(null); for (const f of waiting) addFigure(cur, f); waiting = []; }
  units.forEach((u) => describe(u));
  // 一组开头就是没有标签的列表或表格（「解题通法」底下直接六条），标签用小节标题。
  const u0 = units[0];
  if (u0 && u0.labelFrom !== "bold" && (u0.first?.kind === "list" || u0.first?.kind === "table")) { u0.label = group.title; u0.labelFrom = "heading"; }
  return units;
}

/** 单元的标签、标签从哪来、标签的类别。 */
function describe(u) {
  const first = u.first, text = first?.text || "";
  // 引用框去掉「> 」再看；[!type] 标题是 callout，「> **核对答案：**」这种当加粗标签。
  const body = first?.kind === "item" ? itemBody(text) : first?.kind === "quote" ? text.replace(/^>\s?/gm, "") : text;
  const callout = first?.kind === "quote" ? /^\[!([^\]]+)\][-+]?\s*(.*)$/.exec(body.split("\n")[0]) : null;
  const lead = first && !callout && ["para", "item", "quote"].includes(first.kind) ? boldLead(body) : null;
  let label = "", from = "";
  if (lead) { label = lead.label; from = "bold"; }
  else if (u.heading) { label = cleanTitle(u.heading.text.replace(/^#+\s*/, "")); from = "heading"; }
  else if (first?.kind === "math" && mathLabel(text)) { label = mathLabel(text).replace(/[：:]\s*$/, ""); from = "math"; }
  else if (callout) { label = callout[2].trim() || callout[1]; from = "callout"; }
  else if (first?.kind === "table") {
    label = text.split("\n")[0].split("|").map((c) => c.trim()).filter(Boolean).join(" / ");
    from = "table";
  } else if (!first && u.figures.length) { label = u.figures[0].caption.replace(/^[*_]|[*_]$/g, "") || u.figures[0].alt; from = "figure"; }
  else { label = leadText(body); from = "lead"; }
  u.label = label;
  u.labelFrom = from;
  u.lead = lead;
  u.cues = u.parts.filter((p) => p.kind === "math").map((p) => mathLabel(p.text)).filter(Boolean);
  const t = bare(label);
  u.type = from !== "bold" && from !== "heading" && from !== "math" ? "text"
    : LABEL.stem.test(t) ? "stem" : LABEL.check.test(t) ? "check" : LABEL.answer.test(t) ? "answer" : LABEL.question.test(t) ? "question"
    : LABEL.step.test(t) ? "step" : LABEL.pitfall.test(t) ? "pitfall" : LABEL.meta.test(t) ? "meta"
    : isTerm(label) ? "term" : "note";
  return u;
}

// ---- 分站 --------------------------------------------------------------------

const mathy = (u) => u.math + u.code > 0;
const role = (u, station, kind, r) => Object.assign(u, { station, kind, role: r });
/** 推、例的一步：有标签（加粗、公式标签、题内小标题）就遮，想好再揭开；没有标签的照读。 */
const stepKind = (u) => (u.labelFrom === "bold" || u.labelFrom === "heading" || u.labelFrom === "math") && u.type !== "meta" && u.type !== "stem" ? "reveal" : "read";

/**
 * 每个单元落到哪一站：
 * - 篇首、范围依据类小节 → 接上；课前衔接的其余小节，术语卡占多数的 → 认，否则 → 接上。
 * - 课堂核心里不是题的小节：两个以上带式子（或代码）的步、或两个以上「第 N 步」，是推导，整节 → 推；
 *   没有式子而以加粗标签为主的 → 认；只有一处式子的，式子之前的定义段 → 认，式子起 → 推；其余 → 推。
 * - 题 → 例。易错、混淆、勘误、反例、正负号边界这类标签，不论在哪一节 → 辨。
 * - 易错、自查、来源、作业、解题通法等小节 → 辨 / 收；易错节里的迁移、衔接、动手 → 收。
 */
function assign(group, units) {
  const k = group.kind;
  if (k === "head" || k === "meta" || (k === "preface" && group.area !== "after")) {
    units.forEach((u) => role(u, "link", "read", u.type === "meta" ? "meta" : "intro"));
  } else if (k === "introTopic") {
    const cards = units.filter((u) => u.type === "term" && !mathy(u)).length;
    const know = cards >= 2 && cards * 2 > units.length;
    units.forEach((u) => (know ? card(u) : role(u, "link", "read", u.type === "meta" ? "meta" : "intro")));
  } else if (k === "twoWays") {
    units.forEach((u) => (u.type === "meta" ? role(u, "link", "read", "meta") : role(u, "discern", "read", "compare")));
  } else if (k === "glossary") {
    units.forEach((u) => (u.labelFrom === "bold" ? role(u, "know", "reveal", "term") : role(u, "know", "read", "note")));
  } else if (k === "concept") {
    const derivation = units.filter(mathy).length >= 2 || units.filter((u) => u.type === "step").length >= 2;
    const firstMath = units.findIndex(mathy);
    const prefix = derivation ? [] : firstMath < 0 ? units : units.slice(0, firstMath);
    const labelled = prefix.filter((u) => u.labelFrom === "bold").length;
    const know = prefix.length > 0 && labelled * 2 >= prefix.length && prefix.some((u) => u.type === "term");
    units.forEach((u) => ((know && prefix.includes(u)) ? card(u) : role(u, "derive", u.type === "check" ? "check" : stepKind(u), "step")));
  } else if (k === "example") {
    units.forEach((u) => {
      if (u.type === "stem" || (u === units[0] && u.labelFrom === "lead")) return role(u, "example", "read", "stem");
      if (u.type === "check") return role(u, "example", "check", "check");
      role(u, "example", stepKind(u), "step");
    });
  } else if (k === "pitfall" || k === "selfcheck" || k === "pitfallSelf") {
    units.forEach((u) => item(u, group));
  } else {
    units.forEach((u) => role(u, "close", "read", k === "preface" ? "after" : k));
  }
  // 易错类标签不论在哪一节都进辨站（10-28 例 3 的「正负号边界」）。
  for (const u of units) if (u.type === "pitfall" && u.station !== "discern" && u.station !== "close") role(u, "discern", "reveal", "pitfall");
}
function card(u) {
  if (u.type === "pitfall") return role(u, "discern", "reveal", "pitfall");
  return u.type === "term" && !mathy(u) ? role(u, "know", "reveal", "term") : role(u, "know", "read", "note");
}
/**
 * 易错节、自查节逐条。易错和自查并成一节的，按写法分：带问号的（「**静矩下标**：为什么用 y？因为……」
 * 也算）是自查，进收；陈述是易错，进辨。迁移、衔接、动手、主线 → 收。
 */
function item(u, group) {
  const k = group.kind;
  const text = u.first?.kind === "item" ? itemBody(u.first.text) : u.first?.text || "";
  const label = bare(u.label);
  if (u.labelFrom === "bold" && (LABEL.next.test(label) || LABEL.method.test(label))) return role(u, "close", "read", LABEL.method.test(label) ? "method" : "next");
  if (u.type === "answer" || u.answerItem) return role(u, "close", "read", "answers");
  const asks = u.type === "question" || isQuestion(text) || (u.first?.kind === "quote" && /^>\s*\[!question\]/i.test(u.first.text));
  // 标题带「答案」的自查节（「自测（答案附后）」「自查答案提示」）里没有问号的段落是答案，不是题。
  if (k === "selfcheck" && !asks && u.labelFrom !== "bold" && /答案/.test(group.title)) return role(u, "close", "read", "answers");
  const self = k === "selfcheck" || (k === "pitfallSelf" && asks);
  if (self && (u.first?.kind === "item" || u.first?.kind === "para" || u.first?.kind === "quote")) {
    const qa = u.first.kind === "quote" ? calloutQA(u.first.text) : u.type === "question" ? { question: u.lead.rest, answer: "" } : splitQA(text);
    Object.assign(u, qa);
    return role(u, "close", qa.answer ? "reveal" : "ask", "question");
  }
  if (self) return role(u, "close", "read", "text");
  return role(u, "discern", u.labelFrom === "bold" ? "reveal" : "read", "pitfall");
}
/** > [!question]- 问题 / > 答案 */
function calloutQA(text) {
  const lines = String(text).split("\n").map((l) => l.replace(/^>\s?/, ""));
  const head = /^\[![^\]]+\][-+]?\s*(.*)$/.exec(lines[0]);
  return head ? { question: head[1].trim(), answer: lines.slice(1).join("\n").trim() } : splitQA(lines.join("\n"));
}

/**
 * 自查答案另写在后面的，配回各问：
 * - 「**自查 1**：问」紧跟「**答案**：答」，「**答案 2**：答」：这一段并进那一问（一问占两处行）。
 * - 「**答案：**」「**核对答案**」或「<summary>核对思路</summary>」之后，以 ①②、1. 2. 编号的段落或列表项，
 *   按号并进各问；没有编号的按先后。
 * - 一段装了全部答案（「**答案：** ①…②…③…」）：段落自己留成一步，按 ①② 把答案文字抄给各问。
 */
const CIRCLED = /^[①-⑩]/;
const circled = (s) => s.charCodeAt(0) - 0x2460;
function pairAnswers(units) {
  const questions = [], out = [];
  let answering = -1;
  const give = (q, u, answer) => {
    if (!q || q.answer) return false;
    q.answer = answer; q.parts.push(...u.parts); q.figures.push(...u.figures); q.kind = "reveal";
    return true;
  };
  for (const u of units) {
    const text = (u.first?.kind === "item" ? itemBody(u.first.text) : u.first?.text || "").replace(/^>\s?/gm, "");
    if (u.answerItem && answering < 0) answering = 0;
    if (u.role === "answers" && !u.answerItem && u.labelFrom === "bold") {
      const rest = u.lead?.rest || "";
      const pieces = rest.split(/(?=[①-⑩])/).filter((s) => CIRCLED.test(s));
      const n = /^\D*(\d+)\s*$/.exec(bare(u.label))?.[1];
      if (pieces.length) {
        for (const s of pieces) { const q = questions[circled(s)]; if (q && !q.answer) { q.answer = s.slice(1).trim(); q.kind = "reveal"; q.answerAt = u.parts[0].start; } }
        out.push(u); answering = -1; continue;
      }
      if (n && give(questions[Number(n) - 1], u, rest)) { answering = -1; continue; }
      const prev = out[out.length - 1];
      if (rest && !n && prev?.role === "question" && give(prev, u, rest)) continue;
      out.push(u); answering = 0; continue;
    }
    if (answering >= 0 && (u.role === "question" || u.role === "answers" || u.answerItem) && u.labelFrom !== "bold") {
      const m = CIRCLED.test(text) ? circled(text) : /^\s*(\d+)[.)、]/.test(u.first?.text || "") ? Number(/^\s*(\d+)/.exec(u.first.text)[1]) - 1 : answering;
      if (give(questions[m], u, text.replace(/^[①-⑩]\s*/, "").trim())) { answering = m + 1; continue; }
    }
    if (u.labelFrom === "bold" && u.role !== "question") answering = -1;
    if (u.role === "question") questions.push(u);
    out.push(u);
  }
  return out;
}

// ---- 步 ----------------------------------------------------------------------

function rangesOf(parts) {
  const sorted = parts.map((p) => [p.start, p.end]).sort((a, b) => a[0] - b[0]), out = [];
  for (const [s, e] of sorted) {
    const last = out[out.length - 1];
    if (last && s <= last[1] + 1) last[1] = Math.max(last[1], e);
    else out.push([s, e]);
  }
  return out;
}

function stepOf(u, group, lines) {
  const ranges = rangesOf(u.parts);
  const markdown = ranges.map(([s, e]) => lines.slice(s, e + 1).join("\n")).join("\n\n");
  const step = {
    station: u.station, kind: u.kind, role: u.role,
    label: u.label, labelFrom: u.labelFrom,
    start: ranges[0]?.[0] ?? -1, end: ranges[ranges.length - 1]?.[1] ?? -1, ranges,
    markdown,
    figures: u.figures,
    page: group.page, pageFrom: group.pageFrom, cites: citesIn(markdown),
  };
  if (u.cues.length) step.cues = u.cues;
  if (u.lead?.rest && u.labelFrom === "bold") step.body = u.lead.rest;
  if (u.lead?.original) step.original = u.lead.original;
  if (u.question !== undefined) { step.question = u.question; step.answer = u.answer; }
  if (u.answerAt !== undefined) step.answerAt = u.answerAt;
  if (u.kind === "check") step.values = valuesIn(markdown);
  const marks = marksIn(markdown);
  if (marks.length) step.conclusions = marks;
  return step;
}

/** 各站里组的先后。接上、认、推、例按原文；辨先列易错节，再列别处挪来的、两种讲法；收按复盘的顺序。 */
const CLOSE_ORDER = ["conclusions", "method", "summary", "question", "text", "practice", "next", "homework", "records", "answers", "after", "refs"];
function stationOrder(key, g) {
  if (key === "discern") return g.steps[0].role === "compare" ? 2 : (g.kind === "pitfall" || g.kind === "pitfallSelf") ? 0 : 1;
  if (key === "close") {
    const r = g.steps[0].role === "pitfall" ? "text" : g.steps[0].role;
    const i = CLOSE_ORDER.indexOf(g.kind === "selfcheck" || g.kind === "pitfallSelf" ? (r === "next" || r === "method" ? r : "question") : r);
    return i < 0 ? CLOSE_ORDER.length : i;
  }
  return 0;
}

/**
 * 接上站的回忆：从上一篇（不够再往前一篇）抽两条——最早的一处 ==结论==，最后一道带答案的自查；
 * 先说出来，再揭开。上一篇的笔记由调用方给（previous，最近的在前）。
 */
function recallSteps(previous) {
  const out = [];
  let conclusion = null, question = null;
  for (const p of previous) {
    const steps = p.stations.flatMap((s) => s.groups.flatMap((g) => g.steps.map((step) => ({ step, group: g }))));
    if (!conclusion) {
      const hit = steps.filter(({ step }) => step.conclusions && step.ranges.length).sort((a, b) => a.step.start - b.step.start)[0];
      if (hit) conclusion = { p, ...hit };
    }
    if (!question) {
      const qs = steps.filter(({ step }) => step.role === "question" && step.answer);
      if (qs.length) question = { p, ...qs[qs.length - 1], n: qs.length };
    }
  }
  const from = (x) => ({ path: x.p.path, date: x.p.meta.date, heading: x.group.title, line: x.step.start });
  if (conclusion) {
    const s = conclusion.step;
    const answer = s.labelFrom === "bold" ? s.body || "" : s.markdown;
    out.push({ station: "link", kind: "reveal", role: "recall", label: s.labelFrom === "bold" ? s.label : conclusion.group.title,
      labelFrom: "recall", answer, from: from(conclusion), start: -1, end: -1, ranges: [], markdown: "", figures: [], page: "", cites: [] });
  }
  if (question) {
    const s = question.step;
    const qs = question.group.steps.filter((x) => x.role === "question");
    out.push({ station: "link", kind: "reveal", role: "recall", label: s.question, labelFrom: "recall", question: s.question, answer: s.answer,
      from: { ...from(question), number: qs.indexOf(s) + 1 }, start: -1, end: -1, ranges: [], markdown: "", figures: [], page: "", cites: [] });
  }
  return out;
}

/**
 * 解析一篇课堂笔记。
 * opts.path：库内路径（只用来认课程和日期）；opts.previous：[{path, text}]，上一篇在前，接上站从这里抽回忆。
 * 返回 {path, meta, links, stations:[{key, name, groups:[{title, line, page, kind, steps:[…]}]}], conclusions, coverage}。
 */
function parseNote(text, opts = {}) {
  const src = String(text || "").replace(BOM, "").replace(/\r\n?/g, "\n");
  const lines = src.split("\n");
  const doc = RR.scan(src);
  const fm = frontmatter(lines);
  const pathInfo = /(\d{6}) ([^/]+)\/(\d{4}-\d{2}-\d{2})[^/]*\.md$/.exec(String(opts.path || ""));
  const h1 = doc.headings.find((h) => h.level === 1);
  const meta = {
    title: h1?.heading || "", summary: String(fm.data.summary || ""), summaryLine: fm.at.summary ?? -1,
    course: String(fm.data.course || pathInfo?.[1] || ""), courseTitle: String(fm.data.course_title || pathInfo?.[2] || ""),
    date: String(fm.data.date || pathInfo?.[3] || ""),
    noteMarks: [].concat(fm.data.cssclasses || []).includes("note-marks"),
  };
  const blocks = doc.blocks.map((b) => ({ ...b, kind: kindOf(b) }));
  const groups = groupsOf(doc, blocks);
  const placed = [];
  for (const g of groups) {
    let units = unitsOf(g, lines);
    assign(g, units);
    if (BY_ITEM.has(g.kind)) units = pairAnswers(units);
    // 整块的组（参考来源、作业、解题通法……）、两种讲法：一组只一步，免得十几行来源拆成十几步。
    if (MERGED.has(g.kind) && units.length > 1 && units.every((u) => u.station === "close")) {
      units = [merge(units, g.title)];
    }
    const compare = units.filter((u) => u.role === "compare");
    if (compare.length > 1) units = [...units.filter((u) => u.role !== "compare"), merge(compare, g.title)];
    placed.push(...units.map((u) => ({ u, g })));
  }
  placed.sort((a, b) => (a.u.parts[0]?.start ?? 0) - (b.u.parts[0]?.start ?? 0));

  const stations = STATIONS.map((s) => ({ ...s, groups: [] }));
  const byKey = Object.fromEntries(stations.map((s) => [s.key, s]));
  for (const { u, g } of placed) {
    const st = byKey[u.station], last = st.groups[st.groups.length - 1];
    const step = stepOf(u, g, lines);
    if (last && last.source === g) last.steps.push(step);
    else st.groups.push({ title: g.kind === "head" ? "篇首" : g.title, line: g.heading?.line ?? -1, page: g.page, pageFrom: g.pageFrom, kind: g.kind, area: g.area, act: g.act, source: g, steps: [step] });
  }
  // 篇首里的摘要框和链接行认个名分。
  for (const g of byKey.link.groups) if (g.kind === "head") for (const s of g.steps) {
    if (/^>\s*\[!(?:summary|abstract)\]/i.test(s.markdown)) Object.assign(s, { role: "summary", label: s.label || "本课摘要" });
    else if (/^\s*\[\[[^\]]+\]\](?:\s*·\s*\[\[[^\]]+\]\])+/.test(s.markdown) || /^\s*\[[^\]]+\]\([^)]+\)(?:\s*·\s*\[[^\]]+\]\([^)]+\))+/.test(s.markdown)) Object.assign(s, { role: "links", label: "入口" });
  }
  const note = { path: opts.path || "", meta, links: neighbours(lines.slice(0, (doc.headings.find((h) => h.level >= 2)?.line ?? lines.length)).join("\n")), stations };
  // 篇末来源的编号：正文的 [1] 指哪条；标题页码写「板书第 N 页」的，配上标签里有「板书」的那条。
  note.refs = refsOf(byKey.close.groups.flatMap((g) => g.steps).filter((s) => s.role === "refs"), lines);
  for (const st of stations) for (const g of st.groups) {
    const ref = g.pageFrom && note.refs.find((r) => r.label.includes(g.pageFrom));
    if (ref) { g.pageRef = ref.n; g.steps.forEach((s) => { s.pageRef = ref.n; }); }
  }

  // 收站开头：全篇的 ==结论== 一起复盘（只引用，不占行）。
  const conclusions = [];
  for (const st of stations) for (const g of st.groups) for (const s of g.steps) for (const text of s.conclusions || []) conclusions.push({ text, line: lineOf(lines, s, text), station: st.key, label: s.label });
  conclusions.sort((a, b) => a.line - b.line);
  note.conclusions = conclusions;
  if (conclusions.length) {
    byKey.close.groups.unshift({ title: "结论", line: -1, page: "", kind: "conclusions", steps: [{
      station: "close", kind: "read", role: "conclusions", label: "本课结论", labelFrom: "", start: -1, end: -1, ranges: [], markdown: "",
      figures: [], page: "", cites: [], refs: conclusions,
    }] });
  }
  // 接上：没有篇首的摘要框，就用 frontmatter 的 summary；再从上一篇抽回忆。
  const head = byKey.link.groups.find((g) => g.kind === "head");
  if (meta.summary && !(head && head.steps.some((s) => s.role === "summary"))) {
    const step = { station: "link", kind: "read", role: "summary", label: "本课摘要", labelFrom: "", start: -1, end: -1, ranges: [], markdown: meta.summary, figures: [], page: "", cites: [], fromFrontmatter: true };
    if (head) head.steps.unshift(step); else byKey.link.groups.unshift({ title: "篇首", line: -1, page: "", kind: "head", steps: [step] });
  }
  const previous = (opts.previous || []).filter((p) => p && p.text).map((p) => parseNote(p.text, { path: p.path }));
  const recall = recallSteps(previous);
  if (recall.length) {
    const at = byKey.link.groups.findIndex((g) => g.kind !== "head");
    byKey.link.groups.splice(at < 0 ? byKey.link.groups.length : at, 0, { title: "回忆上一篇", line: -1, page: "", kind: "recall", steps: recall });
  }
  for (const st of stations) {
    const order = st.groups.map((g, i) => ({ g, i, o: g.kind === "conclusions" ? -1 : stationOrder(st.key, g) }));
    st.groups = order.sort((a, b) => a.o - b.o || a.i - b.i).map((x) => x.g);
    st.groups.forEach((g) => { delete g.source; });
  }
  // 例站：第一道全程示范，第二道遮住步骤，第三道起只给题面和图（评估第三节）。
  byKey.example.groups.filter((g) => g.kind === "example").forEach((g, i) => { g.mode = i === 0 ? "demo" : i === 1 ? "mask" : "solo"; });
  note.coverage = coverage(note, src);
  return note;
}

/** 来源条目：「**[1] 教师同步板书**：…」「[2] 殷民……」「1. **原题与原答案**：…」。 */
function refsOf(steps, lines) {
  const out = [];
  for (const s of steps) for (const [a, b] of s.ranges) for (let i = a; i <= b; i++) {
    const t = lines[i];
    const m = /^\s*\*\*\[(\d+)\]\s*([^*]*)\*\*/.exec(t) || /^\s*\[(\d+)\]\s*(.+)$/.exec(t) || /^\s*(\d+)[.)]\s+\*\*([^*]+)\*\*/.exec(t);
    if (m && !out.some((r) => r.n === Number(m[1]))) out.push({ n: Number(m[1]), label: m[2].replace(/[：:。，,]\s*$/, "").trim(), line: i });
  }
  return out;
}

function merge(units, title) {
  const u = units[0];
  return Object.assign({}, u, {
    parts: units.flatMap((x) => x.parts), figures: units.flatMap((x) => x.figures), cues: units.flatMap((x) => x.cues),
    label: units.length > 1 ? title : u.label, labelFrom: units.length > 1 ? "heading" : u.labelFrom, lead: units.length > 1 ? null : u.lead,
    math: units.reduce((n, x) => n + x.math, 0), code: units.reduce((n, x) => n + x.code, 0),
  });
}
const lineOf = (lines, step, text) => {
  for (const [s, e] of step.ranges) for (let i = s; i <= e; i++) if (lines[i].includes(`==${text}`)) return i;
  return step.start;
};

/**
 * 覆盖检查：笔记里每一行内容（段落、公式、图、表、列表、引用框；标题、注释、分隔线除外）都要归某一步。
 * missing 是没归任何一步的行段，double 是被两步同时占着的。text 是这篇笔记的源码。
 */
function coverage(note, text) {
  const src = String(text || "").replace(BOM, "").replace(/\r\n?/g, "\n"), lines = src.split("\n");
  const blocks = RR.scan(src).blocks.map((b) => ({ ...b, kind: kindOf(b) }));
  const owner = new Map(), double = [];
  for (const st of note.stations) for (const g of st.groups) for (const s of g.steps) for (const [a, b] of s.ranges) {
    for (let i = a; i <= b; i++) {
      if (owner.has(i) && owner.get(i) !== s) double.push(i);
      owner.set(i, s);
    }
  }
  const need = [];
  for (const b of blocks) if (!SKIP.has(b.kind)) for (let i = b.start; i <= b.end; i++) if (lines[i].trim()) need.push(i);
  const miss = need.filter((i) => !owner.has(i));
  const spans = (list) => {
    const out = [];
    for (const i of list) {
      const last = out[out.length - 1];
      if (last && i <= last.end + 1) last.end = i; else out.push({ start: i, end: i });
    }
    return out.map((s) => ({ ...s, text: leadText(lines[s.start], 40) }));
  };
  return { lines: need.length, missing: spans(miss), double: spans([...new Set(double)].sort((a, b) => a - b)) };
}

// ---- 就绪 --------------------------------------------------------------------

/**
 * 研读就绪：每站够不够用来学。口径从评估第四节来，按解析器真切出来的数：
 * - 接上：有「课前衔接」切来的步；没有时，有摘要且从上一篇抽到回忆，算退回可用。
 * - 认：至少两张术语卡。
 * - 推：至少三步带式子或代码、可遮住的推导步。
 * - 例：至少一道题有题面。
 * - 辨：至少一条易错。
 * - 收：至少一道自查。
 */
function readiness(note) {
  const st = Object.fromEntries(note.stations.map((s) => [s.key, s.groups.flatMap((g) => g.steps.map((step) => ({ ...step, group: g })))]));
  const fromIntro = st.link.filter((s) => s.ranges.length && s.group.area === "intro").length;
  const recall = st.link.filter((s) => s.role === "recall").length;
  const summary = st.link.some((s) => s.role === "summary");
  const cards = st.know.filter((s) => s.role === "term").length;
  const derive = st.derive.filter((s) => s.kind === "reveal" && /^\s*(?:\$\$|```|~~~)/m.test(s.markdown)).length;
  const examples = st.example.filter((s) => s.role === "stem").length;
  const checks = st.example.concat(st.derive).filter((s) => s.kind === "check");
  const pitfalls = st.discern.filter((s) => s.role === "pitfall");
  const questions = st.close.filter((s) => s.role === "question");
  const out = {
    link: { ready: fromIntro > 0 || (summary && recall > 0), from: fromIntro > 0 ? "intro" : summary && recall > 0 ? "fallback" : "", steps: fromIntro, recall },
    know: { ready: cards >= 2, cards, notes: st.know.length - cards },
    derive: { ready: derive >= 3, steps: derive, all: st.derive.length },
    example: { ready: examples > 0, examples, checks: checks.length, values: checks.reduce((n, s) => n + (s.values?.length || 0), 0) },
    discern: { ready: pitfalls.length > 0, items: pitfalls.length, labelled: pitfalls.filter((s) => s.kind === "reveal").length },
    close: { ready: questions.length > 0, questions: questions.length, answered: questions.filter((s) => s.answer).length },
  };
  const missing = STATIONS.filter((s) => !out[s.key].ready).map((s) => s.name);
  return { stations: out, missing, all: !missing.length, five: STATIONS.slice(1).every((s) => out[s.key].ready) };
}

module.exports = { STATIONS, parseNote, readiness, coverage, splitQA, isTerm, boldLead, mathLabel, valuesIn, neighbours, frontmatter };
