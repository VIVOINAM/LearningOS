const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const PM = require('../practice-model');

test('旧记录和重新上报的科目名不会覆盖互动题组名称，进度保留', async () => {
  const module = {exports: {}};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../practice-store.js'), 'utf8'), {
    module, console, require: id => id === './practice-model' ? PM :
      id === '../shared/vault-utils' ? {ensureFile: async () => ({})} : {},
  });
  const store = module.exports;
  const page = {key: '01：质点平衡', project: '057274 静力学互动题组',
    name: '01：质点平衡-v0.4-2026-10-25.html', title: '01：质点平衡', course: '057274'};
  const report = {title: '静力学与结构力学 · 质点平衡', units: [{id: 'q', total: 16, attempted: 1, correct: 1}], days: {}};
  let body = JSON.stringify({...PM.emptyRecord(page.key), title: report.title, report, store: {saved: 'answer'}});
  const plugin = {app: {vault: {
    getAbstractFileByPath: () => ({}), read: async () => body,
    process: async (_, fn) => {body = fn(body);},
  }}};
  store.scanPages = async () => [page];
  const before = body;
  let result = await store.loadPractice(plugin);
  assert.equal(result.pages[0].title, '01：质点平衡');
  assert.equal(result.pages[0].progress.attempted, 1);
  assert.equal(body, before);
  await store.writeRecord(plugin, page, {store: {saved: 'answer'}});
  assert.equal(JSON.parse(body).title, '01：质点平衡');
  assert.deepEqual(JSON.parse(body).report, report);
  assert.deepEqual(JSON.parse(body).store, {saved: 'answer'});
  store.scanPages = async () => [{...page, project: '057274 静力学限时练'}];
  result = await store.loadPractice(plugin);
  assert.equal(result.pages[0].title, report.title);
});
