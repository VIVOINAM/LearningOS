"use strict";
// 图文卡（7.7.0）：一张卡 = 一张图 + 一句话，翻面是「为什么」、出处和参考（7.7.2）。
// 卡片是笔记，不是数据：一课一篇 `03 知识库/图文卡/<代码 课名>/<YYYY-MM-DD 主题>.md`，
// 每个 `## 标题` 是一张卡。写法见 docs/图文卡规范.md；这里是解析契约，纯函数，测试直接读库里的真卡组。

const ROOT = '03 知识库/图文卡/';
// 一句话的上限。超了不拦，只在检查脚本和卡片角上提示——图文卡靠图记，字多了就退回成笔记。
const LINE_MAX = 24;

function isDeckFile(file) {
  return file?.extension === 'md' && /^03 知识库\/图文卡\/[^/]+\/[^/]+\.md$/.test(file.path);
}

function validDate(value) {
  const text = value instanceof Date ? value.toISOString().slice(0, 10) : String(value || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return '';
  const date = new Date(text + 'T12:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === text ? text : '';
}

/** `[[目标#小节|显示]]` → {target, label}；不是 wikilink 就当纯文字。 */
function parseLink(text) {
  const m = String(text || '').match(/\[\[([^\]|]+)(?:\|([^\]]*))?\]\]/);
  if (!m) return null;
  const target = m[1].trim();
  return {target, label: (m[2] || '').trim() || target.split('#').pop().split('/').pop()};
}

/** 卡片上的行内文字：链接只留显示文字，**粗体** 和 $公式$ 留给视图排版。 */
function plainInline(text) {
  return String(text || '').replace(/<!--[^]*?-->/g, '')
    .replace(/\[\[([^\]|]+)\|?([^\]]*)\]\]/g, (_, target, label) => label || target.split('#').pop().split('/').pop())
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/\s+/g, ' ').trim();
}

/** 参考那一行：wikilink 只留显示文字，外链 [文字](https://…) 留着给视图做成链接。 */
function refInline(text) {
  return String(text || '').replace(/<!--[^]*?-->/g, '')
    .replace(/\[\[([^\]|]+)\|?([^\]]*)\]\]/g, (_, target, label) => label || target.split('#').pop().split('/').pop())
    .replace(/\[([^\]]+)\]\((?!https?:\/\/)(?:[^()]|\([^()]*\))*\)/g, '$1').replace(/\s+/g, ' ').trim();
}

/** 一句话的字数：公式和粗体记号不算字。 */
function lineLength(text) {
  return [...String(text || '').replace(/\*\*|\$/g, '').replace(/\s+/g, '')].length;
}

function parseImage(line) {
  let m = line.match(/^!\[([^\]]*)\]\(([^)]+)\)\s*$/);
  if (m) return {ref: decodeURI(m[2].trim().replace(/^<|>$/g, '')), alt: m[1].trim(), wiki: false};
  m = line.match(/^!\[\[([^\]|]+)(?:\|([^\]]*))?\]\]\s*$/);
  if (m) return {ref: m[1].trim(), alt: (m[2] || '').trim(), wiki: true};
  return null;
}

function parseCard(title, lines, key) {
  const card = {key, title: title.trim(), image: null, line: '', back: [], source: null, sourceText: '', refs: [], problems: []};
  let block = [];
  const flush = () => { if (block.length) card.back.push(plainInline(block.join(' '))); block = []; };
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) { flush(); continue; }
    const image = !card.image && parseImage(line);
    if (image) { flush(); card.image = image; continue; }
    if (/^>/.test(line)) {
      flush();
      const text = line.replace(/^>\s?/, '');
      // 第一段引用是正面那句话；callout 不算。
      if (!card.back.length && !/^\[!/.test(text)) card.line = (card.line ? card.line + ' ' : '') + plainInline(text);
      else block.push(text);
      continue;
    }
    const src = line.match(/^(?:\*\*)?出处(?:\*\*)?[：:]\s*(.*)$/);
    if (src) { flush(); card.source = parseLink(src[1]); card.sourceText = plainInline(src[1]); continue; }
    // 参考：借鉴的教材、图号和在线链接。和出处一样单独一段，可以有几段。
    const ref = line.match(/^(?:\*\*)?参考(?:\*\*)?[：:]\s*(.*)$/);
    if (ref) { flush(); ref[1] && card.refs.push(refInline(ref[1])); continue; }
    block.push(line);
  }
  flush();
  if (!card.image) card.problems.push('缺图');
  if (!card.line) card.problems.push('缺一句话');
  else if (lineLength(card.line) > LINE_MAX) card.problems.push(`一句话超过 ${LINE_MAX} 字`);
  return card;
}

/** 解析一篇卡组。courses 是课程目录（[{id,title}]），用来把文件夹里的代码换成课名。 */
function parseDeck(text, {path = '', frontmatter = {}, courses = []} = {}) {
  const body = String(text || '').replace(/^﻿?---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, '').replace(/\r\n?/g, '\n');
  const parts = path.split('/');
  const folder = parts[parts.length - 2] || '';
  const basename = (parts[parts.length - 1] || '').replace(/\.md$/i, '');
  const code = String(frontmatter.course || '').trim() || folder.match(/^(\d+)\s/)?.[1] || folder;
  const course = courses.find(c => c.id === code)?.title || folder.replace(/^\d+\s+/, '') || code;
  const date = validDate(frontmatter.date) || validDate(basename.match(/^(\d{4}-\d{2}-\d{2})/)?.[1]);
  const heading = body.match(/^#\s+(.+)$/m)?.[1]?.trim();
  const topic = String(frontmatter.topic || '').trim() || heading || basename.replace(/^\d{4}-\d{2}-\d{2}\s*/, '') || basename;
  const deck = {path, code, course, date, topic, source: parseLink(frontmatter.source), cards: []};
  // 围栏里的 `##` 不是卡（规范里的示例写在代码块里）。
  let fence = false, current = null;
  for (const line of body.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    const h = !fence && line.match(/^##\s+(.+)$/);
    if (h) { current = {title: h[1], lines: []}; deck.cards.push(current); continue; }
    if (current && !/^#\s/.test(line)) current.lines.push(line);
  }
  deck.cards = deck.cards.map((c, i) => parseCard(c.title, c.lines, `${path}#${i + 1}`));
  return deck;
}

/** 相对卡组笔记的图片路径 → 库内路径。wikilink 交给 Obsidian 的链接解析，这里返回空。 */
function imagePath(deckPath, image) {
  if (!image || image.wiki) return '';
  if (/^[a-z]+:/i.test(image.ref)) return '';
  const out = image.ref.startsWith('/') ? [] : deckPath.split('/').slice(0, -1);
  for (const seg of image.ref.replace(/^\//, '').split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') out.pop(); else out.push(seg);
  }
  return out.join('/');
}

/** 按课程分组，课程按名字排；一门课里新的卡组在前。 */
function groupDecks(decks) {
  const groups = new Map();
  for (const d of decks) {
    if (!groups.has(d.code)) groups.set(d.code, {code: d.code, title: d.course, decks: []});
    groups.get(d.code).decks.push(d);
  }
  for (const g of groups.values()) g.decks.sort((a, b) => (b.date || '').localeCompare(a.date || '') || a.path.localeCompare(b.path));
  return [...groups.values()].sort((a, b) => a.title.localeCompare(b.title, 'zh-CN'));
}

/**
 * 7.7.1 起页面不按卡组列：一门课一叠卡，不写日期。课程按名字排；课内按学的顺序——
 * 卡组日期从早到晚、组内按原来的顺序。每张卡带上它的卡组（找图、出处、编辑要用）。
 */
function cardsByCourse(decks) {
  return groupDecks(decks).map(g => ({code: g.code, title: g.title,
    cards: [...g.decks].reverse().flatMap(d => d.cards.map(c => ({...c, deck: d})))}));
}

/** 随机抽 n 张，先从 recent（上一轮的 key）以外的抽，不够再从 recent 里补。rand 可注入，测试用。 */
function drawCards(cards, n = 2, recent = [], rand = Math.random) {
  const seen = new Set(recent), pick = [];
  const take = pool => { const a = [...pool]; while (a.length && pick.length < n) pick.push(a.splice(Math.floor(rand() * a.length), 1)[0]); };
  take(cards.filter(c => !seen.has(c.key)));
  take(cards.filter(c => seen.has(c.key)));
  return pick;
}

module.exports = {ROOT, LINE_MAX, isDeckFile, parseDeck, parseLink, plainInline, lineLength, imagePath, groupDecks, cardsByCourse, drawCards, validDate};
