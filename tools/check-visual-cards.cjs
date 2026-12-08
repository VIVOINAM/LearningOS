// 图文卡检查：node tools/check-visual-cards.cjs（工作目录 08 插件开发）。
// 逐组卡查：有图、有一句话且不超长、图文件在、SVG 合规（尺寸、只用 vc-* 类、不写死颜色、没有脚本和外链）、
// 出处链到的笔记和小节真的存在、参考里的外链是 https；没写参考只提醒。有问题列出来并以 1 退出；CARDS="<文件名片段>" 只查匹配的卡组。
const fs = require('node:fs'), path = require('node:path');
const VC = require('../l-os-workbench/visual-cards.js');

const VAULT = path.resolve(__dirname, '../..');
const ROOT = path.join(VAULT, VC.ROOT);
const only = process.env.CARDS || '';
const rel = p => path.relative(VAULT, p).split(path.sep).join('/');

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, {withFileTypes: true})) {
    if (e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}

// 出处按 Obsidian 的最短路径规则找：先按完整路径，再按文件名。
const notes = walk(path.join(VAULT, '03 知识库')).filter(p => p.endsWith('.md'));
const byName = new Map();
for (const p of notes) { const n = path.basename(p, '.md'); if (!byName.has(n)) byName.set(n, p); }
function findNote(target) {
  const full = path.join(VAULT, target.endsWith('.md') ? target : target + '.md');
  return fs.existsSync(full) ? full : byName.get(path.basename(target).replace(/\.md$/, ''));
}
const headingsOf = file => new Set(fs.readFileSync(file, 'utf8').split(/\r?\n/).map(l => l.match(/^#{1,6}\s+(.+?)\s*#*\s*$/)?.[1]).filter(Boolean));

function frontmatter(text) {
  const fm = text.match(/^﻿?---\r?\n([\s\S]*?)\r?\n---/)?.[1] || '';
  const out = {};
  for (const line of fm.split(/\r?\n/)) {
    const m = line.match(/^([\w-]+):\s*(.*)$/);
    if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
  return out;
}

function checkSvg(file) {
  const text = fs.readFileSync(file, 'utf8'), issues = [];
  const box = text.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/);
  if (!box) issues.push('没有 viewBox="0 0 宽 高"');
  else {
    const ratio = +box[2] / +box[1];
    if (+box[1] !== 400) issues.push(`宽 ${box[1]}，应为 400`);
    if (ratio < .5 || ratio > .7) issues.push(`高宽比 ${ratio.toFixed(2)}，应在 0.5–0.7（高 200–280）`);
  }
  if (/<script|<foreignObject|<image|<iframe/i.test(text)) issues.push('含脚本、foreignObject 或外部图片');
  if (/\son[a-z]+\s*=/i.test(text)) issues.push('含事件属性');
  if (/(?:xlink:)?href\s*=\s*"(?!#)/i.test(text)) issues.push('含外链');
  const body = text.replace(/<style>[\s\S]*?<\/style>/, '');
  const hard = body.match(/\s(?:fill|stroke)\s*=\s*"(?!none")[^"]+"|style="[^"]*(?:fill|stroke|color)\s*:/g);
  if (hard) issues.push(`写死了颜色（${hard.length} 处，如 ${hard[0].trim()}），改用 vc-* 类`);
  const classes = [...body.matchAll(/class="([^"]+)"/g)].flatMap(m => m[1].split(/\s+/));
  const bad = [...new Set(classes.filter(c => !/^vc-(?:(?:ink|mut|ld|rx|tv|mv|hl|bad)(?:-[faot])?|math)$/.test(c)))];
  if (bad.length) issues.push(`不认识的类：${bad.join(' ')}`);
  return issues;
}

const decks = walk(ROOT).filter(p => VC.isDeckFile({path: rel(p), extension: path.extname(p).slice(1)}) && (!only || p.includes(only)));
let problems = 0, cards = 0;
const noRefs = [];   // 缺参考：7.7.2 起新卡要写，旧卡组只提醒、不算问题
const report = (where, msg) => { problems++; console.log(`  ✗ ${where}：${msg}`); };
for (const file of decks) {
  const text = fs.readFileSync(file, 'utf8'), fm = frontmatter(text), deckPath = rel(file);
  const deck = VC.parseDeck(text, {path: deckPath, frontmatter: fm});
  console.log(`${deckPath}（${deck.cards.length} 张）`);
  if (fm.type !== 'visual-cards') report('属性', 'type 应为 visual-cards');
  if (!deck.date) report('属性', '没有日期（date 或文件名开头的 YYYY-MM-DD）');
  if (!deck.cards.length) report('正文', '没有卡：每张卡是一个「## 标题」');
  const sources = [deck.source && ['卡组 source', deck.source]];
  deck.cards.forEach((card, i) => {
    const where = `${String(i + 1).padStart(2, '0')} ${card.title}`;
    cards++;
    for (const p of card.problems) report(where, p);
    if (card.image) {
      const img = card.image.wiki ? null : path.join(VAULT, VC.imagePath(deckPath, card.image));
      if (card.image.wiki) report(where, '图用相对路径 ![说明](_assets/日期/编号-名.svg)，不用 ![[ ]]');
      else if (!fs.existsSync(img)) report(where, `图不存在：${card.image.ref}`);
      else if (img.endsWith('.svg')) for (const p of checkSvg(img)) report(where, `${path.basename(img)} ${p}`);
      if (!card.image.alt) report(where, '图没有说明文字（![这里](…)）');
    }
    if (!card.source) report(where, card.sourceText ? '出处要写成 [[笔记#小节|显示]]' : '缺出处');
    for (const ref of card.refs) for (const m of ref.matchAll(/\]\((https?:[^)\s]*)\)/g)) if (!/^https:\/\/[^/\s]+\.[^/\s]+/.test(m[1])) report(where, `参考里的链接要用 https：${m[1]}`);
    if (!card.refs.length) noRefs.push(where);
    else sources.push([where, card.source]);
  });
  for (const [where, src] of sources.filter(Boolean)) {
    const [target, heading] = src.target.split('#');
    const note = findNote(target);
    if (!note) { report(where, `出处笔记不存在：${target}`); continue; }
    if (heading && !headingsOf(note).has(heading)) report(where, `出处小节不存在：${target}#${heading}`);
  }
}
if (noRefs.length) console.log(`\n提醒：${noRefs.length} 张卡没写「参考：」（新卡要写借鉴的教材和图号）`);
if (!decks.length) console.log(only ? `没有匹配「${only}」的卡组` : `还没有卡组（${VC.ROOT}）`);
console.log(problems ? `\n${problems} 个问题（${decks.length} 组 ${cards} 张卡）` : `\n通过：${decks.length} 组 ${cards} 张卡`);
process.exitCode = problems ? 1 : 0;
