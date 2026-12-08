const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const PS = require('../practice-store');
const PM = require('../practice-model');

function fixture() {
  let body = JSON.stringify(PM.emptyRecord('page')), reads = 0;
  const file = {stat: {mtime: 1, size: body.length}};
  const plugin = {app: {vault: {
    getAbstractFileByPath: () => file,
    read: async () => { reads++; return body; },
    process: async (_, fn) => { body = fn(body); },
  }}};
  return {plugin, file, reads: () => reads, replace(text) { body = text; }};
}

test('多视图同时读练习记录共享 I/O；未变更的记录不再读盘', async () => {
  const f = fixture();
  const records = await Promise.all(Array.from({length: 8}, () => PS.readRecord(f.plugin, 'page')));
  assert.equal(f.reads(), 1);
  assert.ok(records.every(r => r === records[0]));
  await PS.readRecord(f.plugin, 'page');
  assert.equal(f.reads(), 1);
  f.file.stat.mtime++;
  await PS.readRecord(f.plugin, 'page');
  assert.equal(f.reads(), 2);
});

test('存档即使 stat 未更新也失效缓存，记录删除和重建能被发现', async () => {
  const f = fixture();
  await PS.readRecord(f.plugin, 'page');
  await PS.writeRecord(f.plugin, {key: 'page'}, {store: {answer: 'new'}});
  assert.equal((await PS.readRecord(f.plugin, 'page')).store.answer, 'new');
  f.plugin.app.vault.getAbstractFileByPath = () => null;
  assert.deepEqual((await PS.readRecord(f.plugin, 'page')).store, {});
  f.plugin.app.vault.getAbstractFileByPath = () => f.file;
  assert.equal((await PS.readRecord(f.plugin, 'page')).store.answer, 'new');
});

test('损坏记录报错且不留失败缓存；同时间同大小的外部修改可由事件失效', async () => {
  const f = fixture();
  f.replace('{');
  await assert.rejects(PS.readRecord(f.plugin, 'page'));
  f.replace(JSON.stringify(PM.emptyRecord('page')));
  await PS.readRecord(f.plugin, 'page');
  f.replace(JSON.stringify({...PM.emptyRecord('page'), store: {x: 'updated'}}));
  PS.invalidateRecord(f.plugin, 'page');
  assert.equal((await PS.readRecord(f.plugin, 'page')).store.x, 'updated');
});

test('并发扫描只遍历一次，改根路径和强制刷新立即重扫', async () => {
  let scans = 0;
  const module = {exports: {}};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../practice-store.js'), 'utf8'), {
    module, console, Date, require: id => id === 'node:fs' ? {promises: {
      readdir: async () => { scans++; return []; },
    }} : id.startsWith('node:') ? require(id) : require(path.resolve(__dirname, '..', id)),
  });
  const store = module.exports;
  const plugin = {data: {}, app: {vault: {adapter: {getBasePath: () => __dirname}}}};
  await Promise.all(Array.from({length: 8}, () => store.scanPages(plugin)));
  assert.equal(scans, 2);
  await store.scanPages(plugin);
  assert.equal(scans, 2);
  plugin.data.practiceRoots = ['different'];
  await store.scanPages(plugin);
  assert.equal(scans, 3);
  await store.scanPages(plugin, {force: true});
  assert.equal(scans, 4);
});

test('练习扫描读取题组与学习项目，研读实验室保留独立入口', async () => {
  const dirs = {
    groups: [{name: '057274 静力学互动题组', isDirectory: () => true}],
    projects: [
      {name: '052475 数学分析II应试模板', isDirectory: () => true},
      {name: '研读实验室', isDirectory: () => true},
    ],
    practice: [{name: '01：力与力矩-v1.0.0.html', isFile: () => true}],
    exam: [{name: '数学分析II应试模板-v1.0.0.html', isFile: () => true}],
    lab: [{name: '静力学零基础变焦研读实验室-v1.0.0-2026-11-19.html', isFile: () => true}],
  };
  const module = {exports: {}};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../practice-store.js'), 'utf8'), {
    module, console, Date, require: id => id === 'node:fs' ? {promises: {
      readdir: async p => {
        const parts = p.replace(/\\/g, '/');
        if (parts.endsWith('/互动题组')) return dirs.groups;
        if (parts.endsWith('/项目')) return dirs.projects;
        if (parts.endsWith('/互动题组/057274 静力学互动题组/成品')) return dirs.practice;
        if (parts.endsWith('/项目/052475 数学分析II应试模板/成品')) return dirs.exam;
        if (parts.endsWith('/项目/研读实验室/成品')) return dirs.lab;
        return [];
      },
      stat: async () => ({mtimeMs: 100, size: 1024}),
    }} : id.startsWith('node:') ? require(id) : require(path.resolve(__dirname, '..', id)),
  });
  const store = module.exports;
  const plugin = {data: {}, app: {vault: {adapter: {getBasePath: () => __dirname}}}};
  const practicePages = await store.scanPages(plugin, {force: true});
  const labPages = await store.scanStudyLabs(plugin);
  assert.deepEqual(practicePages.map(p => p.project).sort(), ['052475 数学分析II应试模板', '057274 静力学互动题组']);
  assert.deepEqual(labPages.map(p => p.key), ['静力学零基础变焦研读实验室']);
});
