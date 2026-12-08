"use strict";

/**
 * 课堂笔记阅读栏的纯函数部分：不碰 DOM、不碰 Obsidian，可直接 node --test。
 *
 * 阅读模式和编辑模式共用这里的全部判断。两种模式唯一的差别是「屏幕顶上是第几行」
 * 和「点中的东西在第几行」怎么量——量出行号之后，块、题图、当前章节都只看源码。
 * 上一稿按阅读模式的 DOM 取段落，于是编辑模式下什么都做不了，必须先切阅读模式。
 */

const eligible = (file) => file?.extension === "md" && String(file.path).includes("/课堂笔记/") && !/\/(_assets|附件)\//.test(file.path);

/** 栏宽。下限要放得下两行目录，上限给题图留够——题图是这一栏最要紧的东西。 */
const railWidth = (value) => Math.max(260, Math.min(560, Math.round(Number(value)) || 340));

const IMAGE = /\.(png|jpe?g|gif|svg|webp|bmp|avif)$/i;
const FENCE = /^\s*(```+|~~~+|\$\$)/;

/** 一个固定参考。太长的不收：栏里放一整节，等于把正文抄一遍。 */
function pinValue(markdown, label, line = 0) {
  const text = String(markdown || "").trim();
  if (!text) throw Error("这里没有可以钉住的内容。");
  if (text.length > 20000) throw Error("这段太长，先选中需要的几行再钉住。");
  return { markdown: text, label: String(label || "固定参考").slice(0, 80), line: Math.max(0, Number(line) || 0) };
}

/** 每一行是否落在代码块或 $$ 公式块里，以及所在围栏的起止行。 */
function fences(lines) {
  const inside = new Array(lines.length).fill(null);
  let open = null;
  lines.forEach((line, i) => {
    const t = line.trim();
    if (open) {
      inside[i] = open;
      const closes = open.mark === "$$" ? t.endsWith("$$") : t.startsWith(open.mark) && !t.slice(open.mark.length).trim();
      if (closes) { open.end = i; open = null; }
      return;
    }
    const m = FENCE.exec(line);
    if (!m) return;
    const mark = m[1].startsWith("$") ? "$$" : m[1];
    // 单行的 $$ x $$ 不是围栏。
    if (mark === "$$" && t.length > 2 && t.endsWith("$$")) return;
    open = { mark, start: i, end: lines.length - 1 };
    inside[i] = open;
  });
  return inside;
}

/** frontmatter 的结束行（没有就是 -1）。它不是正文，不能被钉住，也不算题图。 */
function frontmatterEnd(lines) {
  if (lines[0]?.trim() !== "---") return -1;
  for (let i = 1; i < lines.length; i++) if (lines[i].trim() === "---") return i;
  return -1;
}

const headingOf = (line) => /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);

/**
 * 第 line 行所在的那一块 Markdown：围栏内取整个围栏，否则取上下连续的非空行，
 * 碰到标题就停。表格、引用、callout、列表都是「连续非空行」，不用各写一套。
 */
function blockAt(text, line) {
  const lines = String(text || "").replace(/\r\n?/g, "\n").split("\n");
  const at = Math.max(0, Math.min(lines.length - 1, Math.floor(Number(line) || 0)));
  if (at <= frontmatterEnd(lines)) return null;
  const inside = fences(lines), fence = inside[at];
  if (fence) return { start: fence.start, end: fence.end, markdown: lines.slice(fence.start, fence.end + 1).join("\n").trim() };
  if (!lines[at].trim()) return null;
  if (headingOf(lines[at])) return { start: at, end: at, markdown: lines[at].trim() };
  const joins = (i) => lines[i].trim() && !headingOf(lines[i]) && !inside[i];
  let start = at, end = at;
  while (start > 0 && joins(start - 1)) start--;
  while (end < lines.length - 1 && joins(end + 1)) end++;
  return { start, end, markdown: lines.slice(start, end + 1).join("\n").trim() };
}

/** 一行里的第一张本地或网络图片；不是图片的嵌入（笔记、PDF）不算。alt 是图下的那句说明（![[x.png|400]] 的 400 是尺寸，不算）。 */
function imageIn(line) {
  const wiki = /!\[\[([^\]|#]+)(#[^\]|]*)?(\|[^\]]*)?\]\]/.exec(line);
  if (wiki && IMAGE.test(wiki[1].trim())) {
    const pipe = (wiki[3] || "").slice(1).trim();
    return { markdown: wiki[0], link: wiki[1].trim(), alt: /^\d+(x\d+)?$/.test(pipe) ? "" : pipe };
  }
  const md = /!\[([^\]]*)\]\(\s*<?([^)>]+?)>?(\s+"[^"]*")?\s*\)/.exec(line);
  if (md) {
    const link = md[2].trim();
    if (IMAGE.test(link.split(/[?#]/)[0])) return { markdown: md[0], link, alt: md[1].replace(/\|\s*\d+(x\d+)?\s*$/, "").trim() };
  }
  return null;
}

/**
 * 标题末尾的页码拆出来，放到目录行右边当徽标：「4.2 静水总压力（spinte，p.26–30）」
 * → 标题「4.2 静水总压力（spinte）」、页码「p.26–30」。只认结尾那一对括号——
 * 「讲义 p.1–32：衡算方程」里的页码是标题的一部分，不拆。
 *
 * 括号里按「，；」分段，恰好一段是页码才拆：「（p.10，已发布资料整理）」留下「（已发布资料整理）」；
 * 「（题目 p.2；解答 p.4–5）」有两处页码，拆哪个都不对，原样留着。一段算页码，要带「p.」「第」「页」之一，
 * 页码可以是一串（「第 2、24、28 页」）。页码前的出处是通名（板书、PDF、讲义、课件）就跟着拆走——
 * 一篇里处处都是它；E03、L01、往年讲义这类分得出是哪份材料的，留在括号里。
 */
const TAIL = /(\s*)([（(])([^（）()]*)[）)]\s*$/;
const PAGE_PART = /^(.*?)\s*(pp?\.\s*|第\s*)?(\d+(?:\s*[–—~-]\s*\d+)?(?:\s*、\s*\d+(?:\s*[–—~-]\s*\d+)?)*)\s*(页)?$/i;
const PLAIN_SOURCE = /^(?:PDF|板书|讲义|课件|本课件|原件|教材)?$/i;
function pageOf(heading) {
  const text = String(heading || "");
  const m = TAIL.exec(text);
  if (!m || m.index === 0) return { title: text, page: "" };
  const parts = m[3].split(/(\s*[，,；;]\s*)/); // 偶数位是段，奇数位是分隔符
  const hits = [];
  for (let i = 0; i < parts.length; i += 2) {
    const p = PAGE_PART.exec(parts[i].trim());
    if (p && (p[2] || p[4])) hits.push({ i, source: p[1].trim(), pages: p[3] });
  }
  if (hits.length !== 1) return { title: text, page: "" };
  const [{ i, source, pages }] = hits;
  if (!PLAIN_SOURCE.test(source)) parts[i] = source;
  else parts.splice(i > 0 ? i - 1 : i, 2); // 连同它前面（打头的就是后面）的分隔符
  const inner = parts.join("").trim();
  const close = m[2] === "（" ? "）" : ")";
  return {
    title: text.slice(0, m.index) + (inner ? m[1] + m[2] + inner + close : ""),
    page: "p." + pages.replace(/\s/g, "").replace(/[—~-]/g, "–"),
  };
}

/** 当前章节和它的每一级上级（标题下标）。 */
function chainOf(headings, active) {
  const chain = new Set();
  if (!headings?.[active]) return chain;
  let level = headings[active].level + 1;
  for (let i = active; i >= 0; i--) if (headings[i].level < level) { chain.add(i); level = headings[i].level; }
  return chain;
}

/**
 * 手风琴：读到哪一章就展开哪一章（连同它的直属小节），和它同级的别的章收起来。
 * 只收「读到的那条链」的兄弟：在篇首、还没进任何一章时什么都不收——整份目录就是这时候最有用。
 * 用户亲手折过、展开过的听用户的（overrides：下标 → 是否折起）；expandAll 是「全部展开」。
 */
function foldedSet(headings, active, overrides = new Map(), expandAll = false) {
  const list = headings || [], chain = chainOf(list, active), folded = new Set();
  const parentOf = list.map((h, i) => { for (let j = i - 1; j >= 0; j--) if (list[j].level < h.level) return j; return -1; });
  const siblingsOf = new Set([...chain].map((i) => parentOf[i]));
  list.forEach((h, i) => {
    if (!((list[i + 1]?.level || 0) > h.level)) return;
    const auto = !expandAll && !chain.has(i) && siblingsOf.has(parentOf[i]);
    if (overrides.has(i) ? overrides.get(i) : auto) folded.add(i);
  });
  return folded;
}

/**
 * 这一节的图：标题下直属的图（不含小节里的）。自己没有，就往上找最近一个直属有图的上级——
 * 读「2.1 总质量衡算」时，它上级「第 2 章」开头那张通用控制体图就是这一节要对照的图。
 * 再往上都没有，就是没有；不把整本讲义三十张图塞进来。
 */
function sectionFigures(doc, active) {
  if (!doc) return [];
  if (!doc.headings.length || active < 0) return doc.figures.filter((f) => !f.section);
  for (const i of [...chainOf(doc.headings, active)]) {
    const own = doc.figures.filter((f) => f.section === doc.headings[i]);
    if (own.length) return own;
  }
  return [];
}

/**
 * 卡片版的 sectionFigures：图和代码块一起算，按行号排。编程课一节常常一张图都没有，要对照的是代码。
 * 自己没有，先看同组的兄弟节——「8.1 回代 · 差在哪」读的是「8.1 回代 · 教学版」「· 最优版」的代码——再往上找。
 */
const GROUP = /^(.+?)\s+·\s+\S/;
function ownItems(doc, i) {
  const h = doc.headings[i];
  return [...doc.figures.filter((f) => f.section === h).map(figureItem), ...(doc.codes || []).filter((c) => c.section === h).map(codeItem)]
    .sort((a, b) => a.line - b.line);
}
function groupItems(doc, i) {
  const h = doc.headings[i], key = GROUP.exec(h.heading)?.[1];
  if (!key) return [];
  const same = (j) => doc.headings[j].level === h.level && GROUP.exec(doc.headings[j].heading)?.[1] === key;
  let from = i, to = i;
  while (from > 0 && doc.headings[from - 1].level >= h.level) from--;
  while (to + 1 < doc.headings.length && doc.headings[to + 1].level >= h.level) to++;
  const out = [];
  for (let j = from; j <= to; j++) if (j !== i && same(j)) out.push(...ownItems(doc, j));
  return out;
}
function sectionItems(doc, active) {
  if (!doc) return [];
  if (!doc.headings.length || active < 0) {
    return [...doc.figures.filter((f) => !f.section).map(figureItem), ...(doc.codes || []).filter((c) => !c.section).map(codeItem)].sort((a, b) => a.line - b.line);
  }
  for (const i of chainOf(doc.headings, active)) {
    const own = ownItems(doc, i);
    if (own.length) return own;
    if (i === active) { const group = groupItems(doc, i); if (group.length) return group; }
  }
  return [];
}

/** 一节有几张图时默认看哪张：已经滚过屏幕顶上的最后一张（正在读它下面的推导），都还没滚到就第一张。 */
function pickFigure(figures, topLine) {
  if (!figures?.length) return -1;
  let pick = 0;
  figures.forEach((f, i) => { if (f.line < Number(topLine)) pick = i; });
  return pick;
}

/**
 * 栏怎么摆，只看笔记这一格有多宽。目录永远在左边——和书的目录、IDE 的文件树一个方向，
 * 眼睛从左往右是「在哪一章 → 读正文 → 对照图」。
 * - three：目录 | 正文 | 题图，三列。正文至少留 560。
 * - stack：目录 | 正文，题图卡收进左栏、跟在目录下面。
 * - compact：从左上角拉出来的抽屉。
 */
const DOC_MIN = 560;
function layoutMode(hostWidth) {
  const w = Number(hostWidth) || 0;
  if (w <= 0) return "stack";
  if (w < 860) return "compact";
  return w >= 1180 ? "three" : "stack";
}
/** 三列时左边目录的宽：200–420，缺省 260。 */
const navWidth = (value) => Math.max(200, Math.min(420, Math.round(Number(value)) || 260));
/**
 * 三列时右边题图的宽：300–640，而且不许把正文挤到 560 以下。
 * 没拖过（null）就是自动：正文一行只排 760，宽窗口下正文这一列两边剩的白边归题图，至少 380。
 * 扁宽的题图在 380 宽的栏里只有一百多像素高，字看不清；这些白边本来就空着。
 */
const DOC_ROOM = 840;
const figWidth = (value, hostWidth = Infinity, nav = 260) => {
  const room = Number(hostWidth) - Number(nav);
  const want = value == null ? Math.max(380, room - DOC_ROOM) : Math.round(Number(value)) || 380;
  return Math.max(300, Math.min(640, room - DOC_MIN, want));
};

/**
 * 源码切成块：围栏整块，其余是空行隔开的连续行，标题单独一块。
 * type：heading / math / code / figure（首行是一张图）/ table / quote / list / para。
 */
const LIST = /^\s*(?:[-*+]|\d+[.)])\s/;
function blocksOf(lines, inside, skip) {
  const blocks = [];
  for (let i = skip + 1; i < lines.length; i++) {
    const t = lines[i].trim();
    if (!t) continue;
    const fence = inside[i];
    if (fence) { blocks.push({ start: i, end: fence.end, type: fence.mark === "$$" ? "math" : "code", text: lines.slice(i, fence.end + 1).join("\n") }); i = fence.end; continue; }
    if (headingOf(lines[i])) { blocks.push({ start: i, end: i, type: "heading", text: t }); continue; }
    let end = i;
    while (end + 1 < lines.length && lines[end + 1].trim() && !headingOf(lines[end + 1]) && !inside[end + 1]) end++;
    const type = t.startsWith("!") && imageIn(t) && imageIn(t).markdown === t ? "figure"
      : t.startsWith("|") ? "table" : t.startsWith(">") ? "quote" : LIST.test(lines[i]) ? "list" : "para";
    blocks.push({ start: i, end, type, text: lines.slice(i, end + 1).join("\n").trim() });
    i = end;
  }
  return blocks;
}

/** 图注：紧跟在图后的一整行斜体，或以「图 3｜」「图中」开头的一段。「上图……」是讲图的话，算引导语。 */
const CAPTION = /^(?:[*_](?![*_\s])[\s\S]*[^*_\s][*_]|图\s*\d+\s*[｜|:：][\s\S]*|图中[\s\S]*)$/;
/** 引导语：图前面那一段说「下图」「如图」的；没有就看图后面以「上图」「读图」开头的那段。 */
const LEAD_BEFORE = /下图|如下图|如图|见图|左图|右图|示意图|（图\s*[a-z\d]）/;
const LEAD_AFTER = /^(?:\*\*)?(?:上图|读图|由图|从图)/;

/** 扫一遍源码：标题和题图，都带行号。题图记下它属于哪个标题，以及它的图注和引导语。 */
function scan(text) {
  const lines = String(text || "").replace(/\r\n?/g, "\n").split("\n");
  const inside = fences(lines), skip = frontmatterEnd(lines);
  const headings = [], figures = [];
  let current = null;
  lines.forEach((line, i) => {
    if (i <= skip || inside[i]) return;
    const h = headingOf(line);
    if (h) { current = { line: i, level: h[1].length, heading: h[2] }; headings.push(current); return; }
    const image = imageIn(line);
    if (image) figures.push({ line: i, ...image, section: current, caption: "", lead: "" });
  });
  const blocks = blocksOf(lines, inside, skip);
  const at = new Map(blocks.map((b, k) => [b.start, k]));
  for (const figure of figures) {
    const k = at.get(figure.line);
    if (k == null || blocks[k].type !== "figure") continue;
    const b = blocks[k], rest = b.text.split("\n").slice(1).join("\n").trim();
    const next = blocks[k + 1], prev = blocks[k - 1];
    let after = k + 1;
    if (rest && CAPTION.test(rest)) figure.caption = rest;
    else if (!rest && next?.type === "para" && CAPTION.test(next.text)) { figure.caption = next.text; after = k + 2; }
    if (prev?.type === "para" && LEAD_BEFORE.test(prev.text) && !CAPTION.test(prev.text)) figure.lead = prev.text;
    else if (blocks[after]?.type === "para" && LEAD_AFTER.test(blocks[after].text)) figure.lead = blocks[after].text;
  }
  // 代码块（$$ 不算）：编程课的「题图」是代码。引导语是紧挨在它前面的那段（「来源……下面是注释版」「**官方写法**：……」）。
  const codes = [];
  blocks.forEach((b, k) => {
    if (b.type !== "code") return;
    const section = headings.filter((h) => h.line < b.start).at(-1) || null;
    const prev = blocks[k - 1];
    codes.push({ line: b.start, markdown: b.text, section, lead: prev?.type === "para" ? prev.text : "" });
  });
  return { headings, figures, codes, blocks, lines: lines.length };
}

// ---- 本题卡 -----------------------------------------------------------------
// 习题课笔记：翻到第三页的解答时要对照的是「图 + 题面」，不是只有一张图。
// 所以跟随的单位是「题」：读到一道题的任何一页（含它的小节），卡片都是这道题的题面和图。

/** 题目标题：「例 3：…」「2.6 例题：…」「巩固题 A」「Esercizio 2」。「习题课」「例题逐题解析」是一组题的容器，不算。 */
const PROBLEM_TITLE = /^(?:\d+(?:\.\d+)*\s*[.、．·]?\s*)?(?:例题(?=[\s：:（(\d])|习题(?!课)|练习题?\s*[\dA-Z一二三四五六七八九十]|巩固题|思考题|Esercizio|Exercise|Problem|例\s*[\dA-Z一二三四五六七八九十]|题\s*[\dA-Z])/i;
/** 题面段：以「题目」「已知」「求」「来源」开头（可带加粗）。 */
const STEM = /^(?:\*\*)?\s*(?:题目|已知|求|来源|条件|数据|题意|原题|要求)[\s*：:，,。]/;

const directEnd = (doc, i) => doc.headings[i + 1]?.line ?? doc.lines;
function subtreeEnd(doc, i) {
  const level = doc.headings[i].level;
  for (let j = i + 1; j < doc.headings.length; j++) if (doc.headings[j].level <= level) return doc.headings[j].line;
  return doc.lines;
}
const blocksIn = (doc, from, to) => (doc.blocks || []).filter((b) => b.start > from && b.start < to);

function isProblem(doc, i) {
  const h = doc?.headings?.[i];
  if (!h) return false;
  if (PROBLEM_TITLE.test(h.heading)) return true;
  // 要真有「题目：」这个标签——「**题目最常见的给法是……**」是讲解，不是题。
  return blocksIn(doc, h.line, directEnd(doc, i)).slice(0, 6).some((b) => b.type === "para" && /^(?:\*\*题目\*\*\s*[：:]|\*\*题目[：:]\*\*|题目[：:])/.test(b.text));
}
const BOLD_LABEL = /^\*\*[^*]+\*\*/;

const figureItem = (f) => ({ kind: "figure", line: f.line, markdown: f.markdown, alt: f.alt, caption: f.caption, lead: f.lead });
const codeItem = (c) => ({ kind: "code", line: c.line, markdown: c.markdown, lead: c.lead });

/** 卡片标题。编程课一节没有图、只有代码，叫「本节题图」不对。 */
function cardTitle(card) {
  if (card.kind === "problem") return "本题";
  const figure = card.items.some((item) => item.kind === "figure"), code = card.items.some((item) => item.kind === "code");
  return figure && code ? "本节图与代码" : code ? "本节代码" : "本节题图";
}

/**
 * 一道题的题面：从标题往下，取图、图注和题面段，碰到解答（公式、表格、别的加粗小标题、普通段落）就停。
 * 开头的提示框（「本题数值是为说明方法而设」）跳过；第一段正文没有标签也算题面（图可以在它前面），
 * 以加粗小标题开头的（「**第一步**」）不算。图后面「图中 1 为油籽……以 1 kg/s 为基准」这种散文图注
 * 讲的是题给的数据，按题面排；斜体的「*图 3｜……*」才是图注。
 * 这道题（含小节）里后面的图接在题面后面；一张图也没有，就找点名了本题编号的图（「例 2.4 与例 2.5」）
 * 和正文里说到的「图 3」。
 */
function problemCard(doc, i) {
  const h = doc.headings[i], end = subtreeEnd(doc, i);
  const items = [], used = new Set();
  const blocks = blocksIn(doc, h.line, directEnd(doc, i));
  const byLine = new Map(doc.figures.map((f) => [f.line, f]));
  let opened = false;
  for (let k = 0; k < blocks.length; k++) {
    const b = blocks[k];
    if (b.type === "figure") {
      const f = byLine.get(b.start);
      // 题面里的图不带引导语：引导它的那段就是题面，已经在卡里了。
      const prose = f?.caption && !/^[*_]/.test(f.caption);
      if (f) { items.push({ ...figureItem(f), lead: "", caption: prose ? "" : f.caption }); used.add(f.line); }
      const separate = f?.caption && blocks[k + 1]?.text === f.caption;
      if (prose) { items.push({ kind: "text", line: separate ? blocks[k + 1].start : f.line + 1, markdown: f.caption }); opened = true; }
      if (separate) k++;
      continue;
    }
    if (b.type === "quote" && !opened && !items.length) continue;
    const last = items.at(-1);
    if (b.type === "para" && (STEM.test(b.text) || (!opened && !BOLD_LABEL.test(b.text)))) { items.push({ kind: "text", line: b.start, markdown: b.text }); opened = true; continue; }
    if (b.type === "list" && last?.kind === "text" && /[：:]\s*$/.test(last.markdown)) { items.push({ kind: "text", line: b.start, markdown: b.text }); continue; }
    break;
  }
  // 题面之后：这道题（含小节）里的图和代码，按行号排。代码的引导语若就是题面，不再重复。
  const stems = new Set(items.filter((item) => item.kind === "text").map((item) => item.markdown));
  const rest = [
    ...doc.figures.filter((f) => f.line > h.line && f.line < end && !used.has(f.line)).map(figureItem),
    ...(doc.codes || []).filter((c) => c.line > h.line && c.line < end).map((c) => ({ ...codeItem(c), lead: stems.has(c.lead) ? "" : c.lead })),
  ].sort((a, b) => a.line - b.line);
  items.push(...rest);
  const text = (doc.blocks || []).filter((b) => b.start > h.line && b.start < end).map((b) => b.text).join("\n");
  // 借来的图不带引导语：那段话讲的是别的题。
  items.unshift(...borrowedFigures(doc, i, text).map((f) => ({ ...figureItem(f), lead: "" })));
  return items.length ? finish({ kind: "problem", index: i, heading: h.heading, line: h.line, items }) : null;
}

/** 别处的图：本题一张图都没有时，前面 alt / 图注里点了本题编号的；以及正文说到的「图 N」。 */
function borrowedFigures(doc, i, text) {
  const h = doc.headings[i], out = [];
  const has = (f) => out.includes(f);
  const said = (f) => `${f.alt}\n${f.caption}`;
  const own = doc.figures.some((f) => f.line > h.line && f.line < subtreeEnd(doc, i));
  if (!own) {
    let parent = -1;
    for (let j = i - 1; j >= 0; j--) if (doc.headings[j].level < h.level) { parent = doc.headings[j].line; break; }
    const labels = new Set();
    for (const m of h.heading.matchAll(/(?:例|题|巩固题|习题|练习)\s*([A-Z]|\d+(?:\.\d+)*)(?![\d.])/g)) labels.add(m[1]);
    const lead = /^(\d+\.\d+(?:\.\d+)*)\s/.exec(h.heading);
    if (lead) labels.add(lead[1]);
    for (const label of labels) {
      const re = new RegExp(`(?:^|[^\\d.A-Za-z])${label.replace(/\./g, "\\.")}(?![\\d.]*\\d|[A-Za-z])`);
      for (const f of doc.figures) if (f.line > parent && f.line < h.line && /[例题]/.test(said(f)) && re.test(said(f)) && !has(f)) out.push(f);
    }
  }
  for (const m of text.matchAll(/图\s*(\d+)(?![\d.])/g)) {
    const n = m[1], re = new RegExp(`^\\s*[*_]?\\s*图\\s*${n}(?!\\d)`);
    for (const f of doc.figures) if ((re.test(f.caption) || re.test(f.alt)) && !has(f) && !(f.line > h.line && f.line < subtreeEnd(doc, i))) out.push(f);
  }
  return out.sort((a, b) => a.line - b.line);
}

/** 当前那张：滚过屏幕顶上的最后一张图。markdown 是整张卡拼起来的源码（钉住、放大都用它）。 */
function finish(card) {
  card.markdown = card.items.map(itemMarkdown).join("\n\n");
  return card;
}
function itemMarkdown(item) {
  if (item.kind === "text") return item.markdown;
  if (item.kind === "code") return [item.lead, item.markdown].filter(Boolean).join("\n\n");
  return [item.markdown, item.caption, item.lead].filter(Boolean).join("\n\n");
}

/**
 * 题图卡显示什么：读到的地方在一道题里（它自己或某一级上级是题目）就是这道题的本题卡；
 * 否则是这一节的图和代码（sectionItems），每张图带着图注和引导语，每段代码带着引导它的那段话。
 * current 是该高亮的那一项。
 */
function card(doc, active, topLine) {
  if (!doc) return null;
  let result = null;
  for (const i of chainOf(doc.headings, active)) if (isProblem(doc, i)) { result = problemCard(doc, i); if (result) break; }
  if (!result) {
    const items = sectionItems(doc, active);
    if (!items.length) return null;
    const first = doc.headings.filter((h) => h.line < items[0].line).at(-1);
    const index = first ? doc.headings.indexOf(first) : -1;
    result = finish({ kind: "section", index, heading: first?.heading || "", line: items[0].line, items });
  }
  // 图和代码都可以是「当前那一项」；题面段不算。
  const figures = result.items.map((item, k) => ({ line: item.kind === "text" ? Infinity : item.line, k })).filter((f) => f.line !== Infinity);
  const pick = pickFigure(figures, topLine);
  result.current = pick < 0 ? -1 : figures[pick].k;
  if (result.kind === "section" && result.current >= 0) result.line = result.items[result.current].line;
  return result;
}

/** 源码第 line 行落在哪道题里（钉住题里的图时整道题一起钉）。不在题里是 null。 */
function problemAt(doc, line) {
  const active = activeIndex(doc?.headings, line);
  for (const i of chainOf(doc?.headings, active)) if (isProblem(doc, i)) return problemCard(doc, i);
  return null;
}

/** 对照只使用题目自身子树或当前小节直属内容，不借用其他题的图。 */
function contrastCard(doc, active) {
  if (!doc || !doc.headings[active]) return null;
  for (const i of chainOf(doc.headings, active)) {
    if (!isProblem(doc, i)) continue;
    const original = problemCard(doc, i);
    if (!original) return null;
    const end = subtreeEnd(doc, i), start = doc.headings[i].line;
    let items = original.items.filter(item => item.line > start && item.line < end);
    const source = (doc.blocks || []).filter(b => b.start > start && b.start < end).map(b => b.text).join("\n");
    const overrides = [...source.matchAll(/<!--\s*对照主图\s*[:：]\s*图\s*(\d+)\s*-->/g)];
    let referenceError = "";
    if (overrides.length) {
      const n = overrides[0][1], re = new RegExp(`^\\s*[*_]?\\s*图\\s*${n}(?!\\d)`);
      const matches = items.filter(x => x.kind === "figure" && (re.test(x.caption || "") || re.test(x.alt || "")));
      if (overrides.length !== 1 || matches.length !== 1) {
        referenceError = "主图标记必须唯一匹配本题的一张图";
        items = items.filter(x => x.kind !== "figure");
      } else items = [matches[0], ...items.filter(x => x !== matches[0])];
    }
    return items.length || referenceError ? finish({ ...original, items, referenceError }) : null;
  }
  const items = ownItems(doc, active);
  return items.length ? finish({ kind: "section", index: active, heading: doc.headings[active].heading, line: doc.headings[active].line, items }) : null;
}

/** 页内各源码块按可见高度投票；无法映射的块不参与。 */
function visibleIndex(headings, blocks, fallback) {
  const weights = new Map();
  for (const block of blocks || []) {
    if (!Number.isFinite(block.line) || !(block.height > 0)) continue;
    const i = activeIndex(headings, block.line);
    if (i >= 0) weights.set(i, (weights.get(i) || 0) + block.height);
  }
  if (!weights.size) return fallback;
  return [...weights].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0];
}

const fingerprint = text => {
  let h = 2166136261;
  for (const c of String(text)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(16);
};
function sectionBlocks(doc, index) {
  const start = doc.headings[index].line, end = directEnd(doc, index);
  return doc.blocks.filter(b => b.start > start && b.start < end && b.type !== "heading");
}
/** 固定整块内容时用相邻块指纹定位，无法唯一定位即失效，不返回旧副本。 */
function blockReference(doc, line, markdown) {
  const index = activeIndex(doc.headings, line), h = doc.headings[index];
  if (!h || doc.headings.filter(x => x.heading === h.heading && x.level === h.level).length !== 1) return null;
  const blocks = sectionBlocks(doc, index), k = blocks.findIndex(b => b.start <= line && b.end >= line);
  if (k < 0) return null;
  const block = blocks[k], image = imageIn(markdown);
  const selected = String(markdown).trim(), start = block.text.indexOf(selected);
  if (start < 0 || block.text.indexOf(selected, start + 1) >= 0) return null;
  const whole = block.text.trim() === selected;
  return { heading: h.heading, level: h.level, blockType: block.type, previous: k ? fingerprint(blocks[k-1].text) : null, next: k + 1 < blocks.length ? fingerprint(blocks[k+1].text) : null, image: !!image && whole, selection: !whole ? { before: block.text.slice(Math.max(0, start - 32), start), after: block.text.slice(start + selected.length, start + selected.length + 32) } : null };
}
function resolveBlockReference(doc, ref) {
  const matches = doc.headings.map((h, i) => ({h, i})).filter(({h}) => h.heading === ref.heading && h.level === ref.level);
  if (matches.length !== 1) return null;
  const blocks = sectionBlocks(doc, matches[0].i);
  const found = blocks.filter((b, k) => b.type === ref.blockType && (k ? fingerprint(blocks[k-1].text) : null) === ref.previous && (k+1 < blocks.length ? fingerprint(blocks[k+1].text) : null) === ref.next);
  if (found.length !== 1) return null;
  const block = found[0], image = ref.image ? imageIn(block.text) : null;
  if (ref.image && !image) return null;
  let markdown = image ? image.markdown : block.text;
  if (ref.selection) {
    const { before, after } = ref.selection;
    const start = before ? block.text.indexOf(before) : 0;
    if (start < 0 || (before && block.text.indexOf(before, start + 1) >= 0)) return null;
    const from = start + before.length, end = after ? block.text.indexOf(after, from) : block.text.length;
    if (end < from || (after && block.text.indexOf(after, end + 1) >= 0)) return null;
    markdown = block.text.slice(from, end).trim();
    if (!markdown) return null;
  }
  return { line: block.start, markdown };
}
function migratePin(doc, pin) {
  if (!pin?.markdown) return null;
  if (pin.label === "题目") {
    const candidates = doc.headings.map((h, i) => ({h, i})).filter(({i}) => isProblem(doc, i)).filter(({i}) => problemCard(doc, i)?.markdown === pin.markdown);
    if (candidates.length === 1 && doc.headings.filter(h => h.heading === candidates[0].h.heading && h.level === candidates[0].h.level).length === 1) {
      const h = candidates[0].h; return { heading: h.heading, level: h.level, line: h.line, figure: 0 };
    }
  }
  const candidates = doc.blocks.filter(b => b.text.includes(pin.markdown)).map(b => blockReference(doc, b.start, pin.markdown)).filter(Boolean);
  return candidates.length === 1 ? { ...candidates[0], label: pin.label, line: pin.line } : null;
}
function figureByNumber(doc, number) {
  const n = String(number);
  if (!/^\d+$/.test(n)) return null;
  const pattern = new RegExp(`^\\s*[*_]?\\s*图\\s*${n}(?!\\d)`);
  const matches = (doc?.figures || []).filter(f => pattern.test(f.caption || "") || pattern.test(f.alt || ""));
  return matches.length === 1 ? matches[0] : null;
}

/** 当前章节：屏幕顶上那一行之前（含）的最后一个标题。多给半行，刚贴顶的标题也算读到了。 */
function activeIndex(headings, topLine) {
  const top = Number(topLine);
  if (!headings?.length || !Number.isFinite(top)) return -1;
  let index = -1;
  headings.forEach((h, i) => { if (h.line <= top + 0.5) index = i; });
  return Math.max(0, index);
}

/**
 * 目录行。笔记只有一个 H1 且它在最前面时，它就是标题，不进目录——
 * 上一稿把它画成目录第一行、再套一个选中框，整栏最显眼的东西是一句你已经读过的话。
 * 其余标题按层级缩进，最浅的一级顶格。折叠的标题藏起它下面更深的行。
 */
function outlineRows(headings, folded = new Set()) {
  const list = headings || [];
  const h1 = list.filter((h) => h.level === 1);
  const title = h1.length === 1 && list[0]?.level === 1 ? 0 : -1;
  const body = list.map((h, index) => ({ ...h, index })).filter((h) => h.index !== title);
  const base = Math.min(...body.map((h) => h.level), 6);
  const rows = [];
  let hideBelow = 7;
  body.forEach((h, k) => {
    if (h.level > hideBelow) return;
    hideBelow = 7;
    const parent = (body[k + 1]?.level || 0) > h.level;
    const isFolded = parent && folded.has(h.index);
    rows.push({ index: h.index, heading: h.heading, level: h.level, line: h.line, depth: Math.min(3, h.level - base), parent, folded: isFolded });
    if (isFolded) hideBelow = h.level;
  });
  return { rows, title };
}

/**
 * 讲解分色（cssclasses 带 note-marks 的笔记）：一处加粗是「标签」还是「术语」。
 * 段首或列表项开头、后面跟冒号或什么都不跟的，是「题目：」「刚性连接：3」这类标签，保持黑色；
 * 夹在句子里的，或段首但紧跟「（labile）」这类原文的，是术语，上色。
 * lead：加粗前面没有文字；inItem：在列表项开头；after：加粗后面紧跟的文字。
 */
function strongRole({ lead, inItem, text, after }) {
  if (!lead) return "term";
  const next = String(after || "").trimStart();
  return inItem || !next || /^[：:，,。.]/.test(next) || /[。：:]$/.test(String(text || "").trim()) ? "label" : "term";
}

module.exports = {
  eligible, railWidth, pinValue, blockAt, imageIn, scan, activeIndex, outlineRows,
  pageOf, chainOf, foldedSet, sectionFigures, sectionItems, cardTitle, pickFigure, layoutMode, navWidth, figWidth,
  isProblem, problemCard, card, contrastCard, visibleIndex, blockReference, resolveBlockReference, migratePin, figureByNumber, problemAt, itemMarkdown, strongRole,
};
