"use strict";
/*
 * 练习页的读写（7.8.0）。
 *
 * - 找页面：扫描互动题组和学习项目的直属成品 HTML。HTML 在库外面，只能用 Node 的 fs 读，
 *   所以只在桌面端有；手机上 scan 返回空，练习页显示「这台设备读不到」。
 * - 记录：03 知识库/练习/<key>.json，只由插件写（页面存档 + 页面报的进度），agent 只读。
 *   读到的文件坏了就抛错，不拿空记录覆盖。
 */
const PM = require('./practice-model');
const KStore = require('./knowledge-store');
const Mastery = require('./mastery');
const {ensureFile} = require('../shared/vault-utils');

const ROOTS = ['../互动题组', '../项目'];
const STUDY_LAB_PROJECT = '研读实验室';
const SCAN_MS = 3000;

// 互动题组以发布文件名为准；历史进度上报的科目名不能覆盖统一名称。
function displayTitle(page, record, report) {
  return /互动题组$/.test(page.project || '')
    ? PM.pageKey(page.name)
    : report?.title || record?.title || page.title;
}

function node() {
  try { return {fs: require('node:fs'), path: require('node:path')}; } catch { return null; }
}
/** 要扫的根目录（绝对路径）。设置里可以改（practiceRoots，相对库根目录）。 */
function roots(plugin) {
  const base = plugin.app.vault.adapter.getBasePath?.(), n = node();
  if (!base || !n) return [];
  const list = Array.isArray(plugin.data.practiceRoots) && plugin.data.practiceRoots.length ? plugin.data.practiceRoots : ROOTS;
  return list.map(r => n.path.resolve(base, String(r)));
}

/** 全部练习页（practice-model.pickPages 的结果）。几秒内重复调用直接给缓存：今日页、学习页每次刷新都要。 */
async function scanPages(plugin, {force = false} = {}) {
  const paths = roots(plugin), signature = JSON.stringify(paths);
  const cache = plugin.practiceScan;
  if (!force && cache?.signature === signature && Date.now() - cache.at < SCAN_MS) return cache.pages;
  if (plugin.practiceScanPending?.signature === signature) return plugin.practiceScanPending.promise;
  const pending = {signature};
  pending.promise = scanPaths(paths).then(pages => {
    if (plugin.practiceScanPending === pending) plugin.practiceScan = {at: Date.now(), signature, pages};
    return pages;
  }).finally(() => {
    if (plugin.practiceScanPending === pending) plugin.practiceScanPending = null;
  });
  plugin.practiceScanPending = pending;
  return pending.promise;
}

async function scanPaths(paths) {
  const n = node(), entries = [];
  if (n) {
    const {fs, path} = n;
    for (const root of paths) {
      let projects = [];
      try { projects = await fs.promises.readdir(root, {withFileTypes: true}); } catch { continue; }
      for (const dir of projects.filter(d => d.isDirectory())) {
        if (dir.name === STUDY_LAB_PROJECT) continue;
        const done = path.join(root, dir.name, '成品');
        let names = [];
        try { names = await fs.promises.readdir(done, {withFileTypes: true}); } catch { continue; }
        for (const f of names.filter(f => f.isFile() && /\.html?$/i.test(f.name))) {
          const abs = path.join(done, f.name);
          try { const st = await fs.promises.stat(abs); entries.push({project: dir.name, name: f.name, abs, mtime: st.mtimeMs, size: st.size}); } catch { /* 刚好被挪走 */ }
        }
      }
    }
  }
  return PM.pickPages(entries);
}

/** 扫描研读实验室已发布单文件 HTML（<库>/../项目/研读实验室/成品/*.html）。 */
async function scanStudyLabs(plugin) {
  const n = node(), entries = [];
  if (n) {
    const {fs, path} = n;
    for (const root of roots(plugin)) {
      const done = path.join(root, STUDY_LAB_PROJECT, '成品');
      let names = [];
      try { names = await fs.promises.readdir(done, {withFileTypes: true}); } catch { continue; }
      for (const f of names.filter(f => f.isFile() && /\.html?$/i.test(f.name))) {
        const abs = path.join(done, f.name);
        try { const st = await fs.promises.stat(abs); entries.push({project: STUDY_LAB_PROJECT, name: f.name, abs, mtime: st.mtimeMs, size: st.size}); } catch { /* 刚好被挪走 */ }
      }
    }
  }
  return PM.pickPages(entries);
}

/** 页面全文。按修改时间缓存一份：来回切页不再读 4 MB。 */
async function readHtml(plugin, page) {
  const cache = plugin.practiceHtml ||= new Map(), hit = cache.get(page.abs);
  if (hit && hit.mtime === page.mtime && hit.size === page.size) return hit.text;
  const n = node();
  if (!n) throw Error('这台设备读不到库外的文件');
  const text = await n.fs.promises.readFile(page.abs, 'utf8');
  cache.clear(); cache.set(page.abs, {mtime: page.mtime, size: page.size, text});
  return text;
}

/**
 * 写码题的配置：和页面同名的 .code.json（规格、起点、解释器）。没有就是普通练习页。
 * 只从磁盘读，页面的消息碰不到它：规格里的 calls 本身就是代码，期望值也不进页面。读得到但坏了就抛错。
 */
async function readCodeConf(page) {
  const n = node();
  if (!n) return null;
  const file = page.abs.replace(/\.html?$/i, '.code.json');
  let text;
  try { text = await n.fs.promises.readFile(file, 'utf8'); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  return JSON.parse(text);
}

async function readRecord(plugin, key) {
  const cache = plugin.practiceRecords ||= new Map();
  const file = plugin.app.vault.getAbstractFileByPath(PM.recordPath(key));
  if (!file) { cache.delete(key); return PM.parseRecord(null, key); }
  // 没有可靠 stat 的设备/夹具每次重读；有 stat 时，共享解析结果和正在进行的读取。
  const version = file.stat?.mtime ? `${file.stat.mtime}:${file.stat.size}` : null;
  const hit = cache.get(key);
  if (version && hit?.file === file && hit.version === version) return hit.promise;
  const entry = {file, version};
  entry.promise = plugin.app.vault.read(file).then(text => PM.parseRecord(text, key)).catch(error => {
    if (cache.get(key) === entry) cache.delete(key);
    throw error;
  });
  if (version) cache.set(key, entry);
  return entry.promise;
}

function invalidateRecord(plugin, key) { plugin.practiceRecords?.delete(key); }

/**
 * 写记录：页面存档、进度、写码题草稿（code），给哪个写哪个。原子读改写；进度里自评变了、又标了概念的题型，追加掌握度记录。
 * 返回写完的记录。
 */
async function writeRecord(plugin, page, {store, report, code} = {}) {
  const file = await ensureFile(plugin.app, PM.recordPath(page.key), PM.serializeRecord(PM.emptyRecord(page.key)));
  let prev = null, next = null;
  invalidateRecord(plugin, page.key);
  try { await plugin.app.vault.process(file, current => {
    const doc = PM.parseRecord(current, page.key);
    prev = doc.report;
    next = {...doc, key: page.key, title: displayTitle(page, doc, report), course: report?.course || page.course || doc.course,
      source: `${page.project}/成品/${page.name}`, updated: new Date().toISOString(),
      ...(store ? {store: PM.cleanStore(store)} : {}), ...(report ? {report} : {}), ...(code ? {code} : {})};
    return PM.serializeRecord(next);
  }); } finally { invalidateRecord(plugin, page.key); }
  if (report && next.course) {
    const changes = PM.masteryChanges(prev, report, {key: page.key, course: next.course, known: await knownConcepts(plugin, next.course)});
    if (changes.length) await KStore.appendMastery(plugin, changes.map(Mastery.masteryRecord));
  }
  return next;
}
/** 这门课图谱里还在用的概念。没有图谱就是空集：页面标了概念也不写掌握度。 */
async function knownConcepts(plugin, course) {
  const {graphs} = await KStore.loadGraphs(plugin, plugin.app.vault.getFiles?.() || []);
  return new Set((graphs.get(course)?.concepts || []).filter(c => !c.retired).map(c => c.id));
}

/** 页面要下载的文件存进 03 知识库/练习/导出/，同名加时间。返回库内路径。 */
async function saveExport(plugin, name, text) {
  const clean = String(name || 'export.json').replace(/[\\/:*?"<>|#^[\]]/g, '_').slice(0, 120) || 'export.json';
  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
  let path = `${PM.EXPORT_DIR}/${clean}`;
  if (plugin.app.vault.getAbstractFileByPath(path)) path = `${PM.EXPORT_DIR}/${clean.replace(/(\.\w+)?$/, `-${stamp}$1`)}`;
  const file = await ensureFile(plugin.app, path, '');
  await plugin.app.vault.modify(file, String(text ?? ''));
  return path;
}

/**
 * 今日页、学习页、学习进展要的：每个练习页带上它的进度。
 * 返回 {pages:[{...page, title, course, report, progress}], days:{YYYY-MM-DD: 题数}}。记录读不出来的页面照样列、进度为空。
 */
async function loadPractice(plugin) {
  // 经 module.exports 调：视觉夹具换掉 scanPages 就能喂假的练习页，不用伪造整套 fs。
  const pages = await module.exports.scanPages(plugin);
  const keys = new Set(pages.map(page => page.key));
  for (const key of plugin.practiceRecords?.keys() || []) if (!keys.has(key)) invalidateRecord(plugin, key);
  const out = await Promise.all(pages.map(async page => {
    let record = null;
    try { record = await readRecord(plugin, page.key); } catch (error) { console.error(error); }
    const report = record?.report || null;
    return {...page, title: displayTitle(page, record, report), course: report?.course || page.course || record?.course || '',
      report, progress: PM.pageProgress(report)};
  }));
  return {pages: out, days: PM.mergeDays(out.map(p => p.report))};
}

module.exports = {ROOTS, STUDY_LAB_PROJECT, roots, scanPages, scanStudyLabs, readHtml, readCodeConf, readRecord, invalidateRecord, writeRecord, saveExport, loadPractice};
