"use strict";

/**
 * 研读、复习速刷两页的读写（7.10.0 起）：列课堂笔记、读这一篇连同同一门课的前两篇、读写记录。
 *
 * 笔记只读不写，也不存副本：每次打开都从源码切（note-stations.js）。研读记录
 * `03 知识库/研读/记录/<课程文件夹>/<笔记文件名>.json`（复习速刷另记在 `研读/速刷/`）只由插件写——和练习记录同一个做法：
 * 页面攒下动作，停手一会儿再写；写的时候读改写走 vault.process，把动作合并进盘上那一份，
 * 盘上的内容坏了就抛错、不覆盖（parseRecord 抛 JSON 的错）。
 */

const CN = require("./class-notes");
const NS = require("./note-stations");
const SM = require("./study-model");
const SP = require("./study-flow-parser");
const { ensureFile } = require("../shared/vault-utils");

/** 库里的课堂笔记，按课程分组；组内按文件名（日期开头）从早到晚。 */
function notesByCourse(plugin) {
  const groups = new Map();
  for (const file of plugin.app.vault.getMarkdownFiles?.() || []) {
    const info = CN.parseNotePath(file.path);
    if (!info) continue;
    if (!groups.has(info.course.id)) groups.set(info.course.id, { id: info.course.id, title: info.course.title, notes: [] });
    groups.get(info.course.id).notes.push({ path: file.path, key: info.key, file, name: file.basename || file.path.split("/").pop().replace(/\.md$/, "") });
  }
  const cmp = (a, b) => a.name.localeCompare(b.name, "zh-CN", { numeric: true });
  for (const g of groups.values()) g.notes.sort(cmp);
  return [...groups.values()].sort((a, b) => a.id.localeCompare(b.id));
}

/** 打开哪一篇：上次研读的；没有就是最近打开的课堂笔记；再没有就是最新的一篇。 */
function pickNote(plugin, courses, wanted) {
  const all = courses.flatMap((c) => c.notes);
  const has = (path) => all.find((n) => n.path === path);
  return has(wanted) || has(plugin.data.studyNote) || has(plugin.data.lastClassNote?.path)
    || all.slice().sort((a, b) => b.key.localeCompare(a.key) || a.name.localeCompare(b.name))[0] || null;
}

const read = (plugin, file) => (plugin.app.vault.cachedRead ? plugin.app.vault.cachedRead(file) : plugin.app.vault.read(file));

/**
 * 读一篇连同同一门课排在它前面的两篇（接上站从那里抽回忆），切好排成路线。
 * 返回 {note, route, text, previous:[{path, name, title, date}]}。
 */
async function loadNote(plugin, courses, entry, {narrative = false} = {}) {
  const course = courses.find((c) => c.notes.includes(entry));
  const at = course.notes.indexOf(entry);
  const before = course.notes.slice(Math.max(0, at - 2), at).reverse();
  const [text, ...prevTexts] = await Promise.all([read(plugin, entry.file), ...before.map((n) => read(plugin, n.file))]);
  const previous = before.map((n, i) => ({ path: n.path, text: prevTexts[i] }));
  const note = NS.parseNote(text, { path: entry.path, previous });
  const route = SM.buildRoute(note);
  const titles = before.map((n, i) => {
    const meta = NS.parseNote(prevTexts[i], { path: n.path }).meta;
    return { path: n.path, name: n.name, date: meta.date || n.key, title: meta.title || n.name, summary: meta.summary };
  });
  if (!narrative) return { note, route, text, previous: titles };
  const file = plugin.app.vault.getAbstractFileByPath(SP.planPath(entry.path));
  const parsed = SP.compileNarrative(note, route, {text, config: file ? await read(plugin, file) : null});
  return { note, route, text, previous: titles, flow: parsed.flow, diagnostics: parsed.diagnostics, narrative: parsed };
}

/** dir：研读（叙事推演流）用默认的 研读/记录，复习速刷传 SM.REVIEW_DIR（研读/速刷），两份各记各的。 */
async function readRecord(plugin, note, dir = SM.RECORD_DIR) {
  const file = plugin.app.vault.getAbstractFileByPath(SM.recordPath(note.path, dir));
  if (!file) return SM.emptyRecord(note);
  return SM.parseRecord(await plugin.app.vault.read(file), note);
}

/** 把一串动作写进这一篇的记录。返回写完的记录。 */
async function writeOps(plugin, note, ops, dir = SM.RECORD_DIR) {
  if (!ops.length) return null;
  const path = SM.recordPath(note.path, dir);
  const file = await ensureFile(plugin.app, path, SM.serializeRecord(SM.emptyRecord(note)));
  let next = null;
  await plugin.app.vault.process(file, (current) => {
    next = SM.applyOps(SM.parseRecord(current, note), ops);
    return SM.serializeRecord(next);
  });
  return next;
}

/** 刷新闸门用：这一篇（和前两篇）的修改时间。只有它们变了，后台刷新才重画研读页。 */
function revision(plugin, path, {narrative = false} = {}) {
  if (!path) return "";
  const vault = plugin.app.vault, file = vault.getAbstractFileByPath(path);
  if (!file) return `${path}@gone`;
  const folder = path.slice(0, path.lastIndexOf("/") + 1);
  const siblings = (vault.getMarkdownFiles?.() || []).filter((f) => f.path.startsWith(folder) && CN.isClassNote(f.path) && f.path < path)
    .sort((a, b) => b.path.localeCompare(a.path)).slice(0, 2);
  const key = [file, ...siblings].map((f) => `${f.path}@${f.stat?.mtime || 0}`).join("|");
  if (!narrative) return key;
  const plan = SP.planPath(path), config = vault.getAbstractFileByPath(plan);
  return `${key}|${plan}@${config ? config.stat?.mtime || 0 : "gone"}`;
}

module.exports = { notesByCourse, pickNote, loadNote, readRecord, writeOps, revision };
