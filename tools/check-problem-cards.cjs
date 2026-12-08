"use strict";
/**
 * 本题卡检查：课堂笔记里的每一道题，阅读栏能不能取到它的题面和图。
 *
 *   node tools/check-problem-cards.cjs              # 全部课堂笔记
 *   NOTE_SHOTS="09-24 电工" node tools/check-problem-cards.cjs   # 文件名含这一段的
 *
 * 使用阅读栏的对照关联规则，检查题面及题内的图或代码。
 * - 取不到题面（错）：标题下紧跟一段，或写「**题目**：」「已知」「来源」开头的段落；解答写在它后面。
 * - 没有图（提示）：本题（含小节）没有图或代码；纯计算题没有图是正常的。
 */
const fs = require("node:fs"), path = require("node:path");
const M = require("../l-os-workbench/reading-rail-model");

const vault = path.resolve(__dirname, "../..");
const root = path.join(vault, "03 知识库/我的课程");
const filter = (process.env.NOTE_SHOTS || "").normalize("NFC");

function notes(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) { if (!/^(_assets|assets|附件)$/.test(entry.name)) out.push(...notes(full)); }
    else if (entry.name.endsWith(".md") && full.includes(`${path.sep}课堂笔记${path.sep}`)) out.push(full);
  }
  return out;
}

let errors = 0, invalidMarkers = 0, problems = 0, bare = 0, references = 0, unresolved = 0;
for (const file of notes(root).sort()) {
  const name = path.relative(vault, file).replace(/\\/g, "/");
  if (filter && !name.normalize("NFC").includes(filter)) continue;
  const doc = M.scan(fs.readFileSync(file, "utf8"));
  const lines = [];
  doc.headings.forEach((h, i) => {
    if (!M.isProblem(doc, i)) return;
    problems++;
    const card = M.contrastCard(doc, i);
    const text = card?.items.some((item) => item.kind === "text"), figure = card?.items.some((item) => item.kind !== "text");
    if (card?.referenceError) { invalidMarkers++; lines.push(`  ✖ 第 ${h.line + 1} 行「${h.heading}」${card.referenceError}`); }
    if (!text) { errors++; lines.push(`  ✖ 第 ${h.line + 1} 行「${h.heading}」取不到题面`); }
    if (!figure) { bare++; lines.push(`  · 第 ${h.line + 1} 行「${h.heading}」没有图或代码`); }
  });
  for (const block of doc.blocks) {
    if (!["para", "list"].includes(block.type) || /^\s*[*_]?\s*图\s*\d+\s*[｜|:：]/.test(block.text)) continue;
    for (const match of block.text.matchAll(/图\s*(\d+)(?![\d.])/g)) {
      references++;
      if (!M.figureByNumber(doc, match[1])) { unresolved++; lines.push(`  · 第 ${block.start + 1} 行「图 ${match[1]}」没有唯一图注，点击时需先核对`); }
    }
  }
  if (lines.length) console.log(`${name}\n${lines.join("\n")}`);
}
console.log(`本题卡：${problems} 道题，${errors} 道取不到题面，${bare} 道没有图或代码。`);
console.log(`主图标记：${invalidMarkers} 处无效。`);
console.log(`图号引用：${references} 处，${unresolved} 处未能唯一对应本篇图注（提示，不自动借图）。`);
if (errors || invalidMarkers) process.exitCode = 1;
