const test = require('node:test');
const assert = require('node:assert/strict');
const PM = require('../practice-model');
const PB = require('../practice-bridge');
const M = require('../today-model');
const P = require('../progress-model');

test('文件名去掉版本、日期、样稿，换了版本记录照旧接得上', () => {
  assert.equal(PM.pageKey('数学分析II应试模板-v1.3-2026-10-11.html'), '数学分析II应试模板');
  assert.equal(PM.pageKey('数学分析II应试模板-样稿v0.1.html'), '数学分析II应试模板');
  assert.equal(PM.pageKey('米兰公共交通打卡册-2026.10.html'), '米兰公共交通打卡册');
  assert.equal(PM.pageKey('电路练习.html'), '电路练习');
  assert.equal(PM.pageKey('a/b:c.html'), 'a_b_c');
  assert.equal(PM.versionLabel('数学分析II应试模板-v1.3-2026-10-11.html'), 'v1.3 · 2026-10-11');
  assert.equal(PM.courseOf('052475 数学分析II应试模板'), '052475');
  assert.equal(PM.courseOf('米兰交通打卡册'), '');
});

test('同一个项目新旧版并排时只留最新的；不同项目撞名加项目名', () => {
  const pages = PM.pickPages([
    {project: '052475 数学分析II应试模板', name: '数学分析II应试模板-v1.2-2026-10-11.html', abs: 'a', mtime: 1},
    {project: '052475 数学分析II应试模板', name: '数学分析II应试模板-v1.3-2026-10-11.html', abs: 'b', mtime: 2},
    {project: '086552 电工学', name: '练习-v1.html', abs: 'c', mtime: 3},
    {project: '057274 静力学', name: '练习.html', abs: 'd', mtime: 4},
  ]);
  assert.deepEqual(pages.map(p => [p.key, p.title, p.course, p.abs]), [
    ['数学分析II应试模板', '数学分析II应试模板', '052475', 'b'],
    ['057274 静力学 练习', '练习', '057274', 'd'],
    ['086552 电工学 练习', '练习', '086552', 'c'],
  ]);
  assert.equal(pages[0].version, 'v1.3 · 2026-10-11');
  // 谁新谁旧对调，key 不变
  const flipped = PM.pickPages([{project: '086552 电工学', name: '练习.html', abs: 'c', mtime: 9}, {project: '057274 静力学', name: '练习.html', abs: 'd', mtime: 1}]);
  assert.deepEqual(flipped.map(p => p.key), ['057274 静力学 练习', '086552 电工学 练习']);
});

test('记录文件：坏了就报错，不拿空记录覆盖；存档只收字符串', () => {
  assert.deepEqual(PM.parseRecord('', 'k'), PM.emptyRecord('k'));
  assert.throws(() => PM.parseRecord('{坏', 'k'));
  assert.throws(() => PM.parseRecord('{"store":"x"}', 'k'), /store/);
  const doc = PM.parseRecord('{"key":"k","store":{"a":"1","b":2}}', 'k');
  assert.deepEqual(doc.store, {a: '1'});
  const text = PM.serializeRecord({...doc, report: {units: []}});
  assert.deepEqual(PM.parseRecord(text, 'k'), {...doc, report: {units: []}});
  assert.ok(text.trim().split('\n').at(-2).startsWith('"store":'), '页面存档压在最后一行');
});

test('页面报的进度逐字段清洗：数字夹住、重复和多余的丢掉', () => {
  const r = PM.cleanReport({title: 'T', course: '052475', units: [
    {id: 'T1', title: '一阶 ODE', total: 10, attempted: 12, correct: 11, wrong: 5, level: 'ok', last: 1760000000000, concepts: ['c-a', 'x', 'c-a']},
    {id: 'T1', total: 3},
    {id: '', total: 3},
    {id: 'T2', total: '4', attempted: -1, level: 'expert'},
  ], days: {'2026-10-11': 3, 'bad': 2, '2026-10-12': 0}, extra: 1}, 'now');
  assert.deepEqual(r, {at: 'now', title: 'T', course: '052475', days: {'2026-10-11': 3}, units: [
    {id: 'T1', title: '一阶 ODE', total: 10, attempted: 10, correct: 10, wrong: 0, level: 'ok', last: 1760000000000, concepts: ['c-a']},
    {id: 'T2', title: 'T2', total: 4, attempted: 0, correct: 0, wrong: 0, level: null, last: null},
  ]});
  assert.equal(PM.cleanReport({units: []}), null);
  assert.equal(PM.cleanReport('x'), null);
});

const report = units => PM.cleanReport({units}, 'now');
const page = (key, units, course = '052475') => ({key, title: key, course, report: report(units), progress: PM.pageProgress(report(units))});

test('进度：错题多的题型先练，其次待练，再其次没碰过的', () => {
  const pr = PM.pageProgress(report([
    {id: 'A', total: 5, attempted: 5, correct: 5, level: 'solid', last: 3},
    {id: 'B', total: 5, attempted: 2, correct: 1, wrong: 1, level: 'ok', last: 9},
    {id: 'C', total: 5, level: 'learn'},
    {id: 'D', total: 5},
  ]));
  assert.deepEqual({...pr, next: pr.next.id}, {total: 20, attempted: 7, correct: 6, wrong: 1, units: 4,
    levels: {learn: 1, ok: 1, solid: 1, none: 1}, todo: 2, last: 9, next: 'B'});
  assert.equal(PM.progressText(pr), '练过 7/20 · 错题 1 · 待练 2 个题型');
  assert.equal(PM.progressText(pr, {short: true}), '练过 7/20 · 错题 1');
  assert.equal(PM.pageProgress(null), null);
});

test('还欠什么：快考试的在前，其次错题多的；都练熟了不欠', () => {
  const rows = PM.practiceDebts([
    page('a', [{id: 'x', total: 2, attempted: 2, correct: 1, wrong: 1, level: 'ok'}], '1'),
    page('b', [{id: 'x', total: 2, level: 'learn'}], '2'),
    page('c', [{id: 'x', total: 2, attempted: 2, correct: 2, level: 'solid'}], '3'),
    {key: 'd', title: 'd', course: '4', report: null, progress: null},
  ], {'2': 5});
  assert.deepEqual(rows.map(r => [r.page.key, r.exam, r.urgent]), [['b', 5, true], ['a', null, true]]);
  const later = PM.practiceDebts([page('b', [{id: 'x', total: 2}], '2')], {'2': 40});
  assert.equal(later[0].urgent, false, '只是没自评、考试还远：留在还欠什么，不占此刻');
});

test('自评变了才写掌握度，只写图谱里有的概念', () => {
  const prev = report([{id: 'T1', total: 3, level: 'learn', concepts: ['c-a', 'c-b']}]);
  const next = report([{id: 'T1', title: '一阶', total: 3, attempted: 2, correct: 1, wrong: 1, level: 'solid', concepts: ['c-a', 'c-b']}, {id: 'T2', total: 1, level: 'ok'}]);
  const out = PM.masteryChanges(prev, next, {key: 'k', course: '052475', known: new Set(['c-a']), at: 't'});
  assert.deepEqual(out, [{concept: 'c-a', course: '052475', level: 'applied', source: 'practice', at: 't', basis: {page: 'k', unit: 'T1', title: '一阶', attempted: 2, correct: 1}}]);
  assert.deepEqual(PM.masteryChanges(next, next, {key: 'k', course: '052475', known: new Set(['c-a'])}), [], '没变不重复写');
  assert.deepEqual(PM.masteryChanges(null, next, {key: 'k', course: '', known: new Set(['c-a'])}), [], '不知道是哪门课不写');
});

test('桥接：插在 <head> 后面，先于页面脚本；JSON 里的 </script> 逃不出去', () => {
  const part = PB.injection({storage: {k: '</script><script>alert(1)</script>'}, tokens: {'--os-bg': '#fff'}, dark: true});
  assert.equal((part.match(/<\/script>/g) || []).length, 1, '整段只有自己那一个 </script>');
  assert.ok(part.includes('<style id="los-theme">:root:root:root{--os-bg:#fff;color-scheme:dark}</style>'));
  const html = PB.injectHtml('<!doctype html><html><head><title>x</title><script>page()</script></head></html>', '<i>');
  assert.equal(html, '<!doctype html><html><head><i><title>x</title><script>page()</script></head></html>');
  assert.equal(PB.injectHtml('<!doctype html><p>x', '<i>'), '<!doctype html><i><p>x');
  assert.equal(PB.injectHtml('<p>x', '<i>'), '<i><p>x');
});

test('主题样式：能逃出声明的值丢掉，正文字体接到 --os-text', () => {
  const css = PB.themeCss({'--os-ink': '#111', '--os-bad': 'red;}body{display:none', '--os-text': '"Segoe UI", sans-serif', 'color': 'red'}, false);
  assert.equal(css, ':root:root:root{--os-ink:#111;--os-text:"Segoe UI", sans-serif;--sans:var(--os-text);color-scheme:light}');
});

test('今日页：有错题的练习占此刻那张卡，只是没自评的只进还欠什么', () => {
  const at = s => new Date(s);
  const course = {id: '052475', title: '数学分析 II'};
  const urgent = PM.practiceDebts([page('A', [{id: 'x', total: 4, attempted: 2, correct: 1, wrong: 1, level: 'ok'}])]).map(r => ({...r, course}));
  const card = M.nowCard({now: at('2026-10-10T10:00'), today: '2026-10-10', practice: urgent});
  assert.equal(card.kind, 'practice');
  assert.deepEqual(card.action, {id: 'practice', label: '重做错题', key: 'A'});
  assert.equal(card.meta, '数学分析 II · 练过 2/4 · 错题 1');
  const calm = PM.practiceDebts([page('B', [{id: 'x', total: 4}])]).map(r => ({...r, course}));
  assert.notEqual(M.nowCard({now: at('2026-10-10T10:00'), today: '2026-10-10', practice: calm}).kind, 'practice');
  const rows = M.debts({now: at('2026-10-07T10:00'), today: '2026-10-07', practice: [...urgent, ...calm]});
  assert.deepEqual(rows.map(r => [r.kind, r.text, r.pill]), [['practice', 'A', ['错题 1', 'warm']], ['practice', 'B', ['待练 1 个题型', '']]]);
  assert.deepEqual(rows[0].go, {id: 'practice', key: 'A'});
});

test('学习进展：错题先重做，其次自评成待练的题型；练习题数算进本周答题', () => {
  const pages = [page('A', [{id: 'x', title: '级数', total: 4, level: 'learn'}]), page('B', [{id: 'y', total: 4, attempted: 3, correct: 1, wrong: 2}])];
  assert.deepEqual(P.practiceSummary(pages), {pages: 2, attempted: 3, total: 8, wrong: 2, wrongKey: 'B', learn: {key: 'A', title: '级数'}});
  assert.deepEqual(P.nextStep({practice: P.practiceSummary(pages)}), {kind: 'practice', label: '重做错题 2', key: 'B'});
  assert.deepEqual(P.nextStep({practice: P.practiceSummary(pages.slice(0, 1))}), {kind: 'practice', label: '练：级数', key: 'A'});
  assert.equal(P.practiceSummary([{key: 'C', progress: null}]), null);
  assert.equal(P.activity({practiceDays: {'2026-10-06': 4, '2026-10-20': 9}}, '2026-10-05', '2026-10-11').answered, 4);
});
