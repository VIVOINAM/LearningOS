const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const VC = require('../visual-cards');

const VAULT = path.resolve(__dirname, '../../..');
const DECK = '03 知识库/图文卡/057274 静力学与结构力学/2026-10-08 内力图与平衡微分方程.md';

test('只认图文卡文件夹下一层的 Markdown，附件和更深的文件夹不算', () => {
  assert.ok(VC.isDeckFile({path: DECK, extension: 'md'}));
  assert.ok(!VC.isDeckFile({path: '03 知识库/图文卡/057274 静力学与结构力学/_assets/说明.md', extension: 'md'}));
  assert.ok(!VC.isDeckFile({path: '03 知识库/图文卡/说明.md', extension: 'md'}));
  assert.ok(!VC.isDeckFile({path: DECK.replace('.md', '.svg'), extension: 'svg'}));
});

test('每个二级标题是一张卡：图、一句话、背面段落、出处', () => {
  const deck = VC.parseDeck([
    '---', 'type: visual-cards', '---', '# 标题', '',
    '## 力偶', '', '![跳变](_assets/a/01-x.svg)', '', '> 力偶：剪力不跳，**弯矩跳**', '',
    '包住 C 的小段，只剩[[笔记#某节|矩平衡]]。', '第二行接着。', '', '另一段。', '',
    '出处：[[2026-10-08 静力学与结构力学#例题 1|例题 1 · 图 3]]', '',
    '## 没图', '', '> ' + '字'.repeat(VC.LINE_MAX + 1),
    '```md', '## 围栏里的不是卡', '```',
  ].join('\n'), {path: '03 知识库/图文卡/057274 静力学与结构力学/2026-10-08 x.md', frontmatter: {}, courses: [{id: '057274', title: '静力学'}]});
  assert.equal(deck.code, '057274');
  assert.equal(deck.course, '静力学');
  assert.equal(deck.date, '2026-10-08');
  assert.equal(deck.topic, '标题');
  assert.equal(deck.cards.length, 2);
  const [a, b] = deck.cards;
  assert.deepEqual(a.image, {ref: '_assets/a/01-x.svg', alt: '跳变', wiki: false});
  assert.equal(a.line, '力偶：剪力不跳，**弯矩跳**');
  assert.deepEqual(a.back, ['包住 C 的小段，只剩矩平衡。 第二行接着。', '另一段。']);
  assert.deepEqual(a.source, {target: '2026-10-08 静力学与结构力学#例题 1', label: '例题 1 · 图 3'});
  assert.deepEqual(a.problems, []);
  assert.deepEqual(b.problems, ['缺图', `一句话超过 ${VC.LINE_MAX} 字`]);
  assert.equal(VC.lineLength('**剪力** $T$ 不跳'), 5);
});

test('参考单独成段：可以几段，wikilink 留显示文字，外链留给视图，不算进背面', () => {
  const card = VC.parseDeck([
    '## 力偶', '![x](_assets/a.svg)', '> 一句', '', '为什么。', '',
    '出处：[[笔记#节|节]]', '',
    '参考：Baker §4.5，[在线](https://engineeringstatics.org/a.html)；[[笔记#节|本库]]；[本地](b.md)；[坏链](javascript:alert(1))', '',
    '**参考**：Hibbeler §4.6', '', '参考：',
  ].join('\n'), {path: 'x/y.md'}).cards[0];
  assert.deepEqual(card.back, ['为什么。']);
  assert.deepEqual(card.refs, ['Baker §4.5，[在线](https://engineeringstatics.org/a.html)；本库；本地；坏链', 'Hibbeler §4.6']);
  assert.deepEqual(VC.parseDeck('## a\n> 一句', {path: 'x/y.md'}).cards[0].refs, []);
});

test('图片路径相对卡组笔记解析；wikilink 交给 Obsidian', () => {
  assert.equal(VC.imagePath('a/b/c.md', {ref: '_assets/x.svg'}), 'a/b/_assets/x.svg');
  assert.equal(VC.imagePath('a/b/c.md', {ref: '../y/x.svg'}), 'a/y/x.svg');
  assert.equal(VC.imagePath('a/b/c.md', {ref: 'x.svg', wiki: true}), '');
  assert.equal(VC.imagePath('a/b/c.md', {ref: 'https://e.com/x.svg'}), '');
  assert.deepEqual(VC.parseDeck('## a\n![[01 图.svg|说明]]\n> 一句', {path: 'x/y.md'}).cards[0].image, {ref: '01 图.svg', alt: '说明', wiki: true});
});

test('分组：课程按名字排，一门课里新的卡组在前', () => {
  const d = (code, course, date) => ({code, course, date, path: `${code}/${date}.md`, cards: []});
  const groups = VC.groupDecks([d('2', '电工学', '2026-10-01'), d('1', '静力学', '2026-10-01'), d('2', '电工学', '2026-10-08')]);
  assert.deepEqual(groups.map(g => g.title), ['电工学', '静力学']);
  assert.deepEqual(groups[0].decks.map(x => x.date), ['2026-10-08', '2026-10-01']);
});

test('按课程摊平：课内按学的顺序（卡组日期从早到晚、组内原顺序），每张卡带着卡组', () => {
  const deck = (code, course, date, n) => ({code, course, date, path: `${code}/${date}.md`, cards: Array.from({length: n}, (_, i) => ({key: `${date}#${i + 1}`}))});
  const courses = VC.cardsByCourse([deck('1', '静力学', '2026-10-08', 2), deck('2', '电工学', '2026-10-01', 1), deck('1', '静力学', '2026-10-01', 1)]);
  assert.deepEqual(courses.map(c => c.title), ['电工学', '静力学']);
  assert.deepEqual(courses[1].cards.map(c => c.key), ['2026-10-01#1', '2026-10-08#1', '2026-10-08#2']);
  assert.equal(courses[1].cards[0].deck.date, '2026-10-01');
});

test('随机两张：不重复，先抽上一轮没出现过的，卡不够时有几张给几张', () => {
  const cards = ['a', 'b', 'c', 'd'].map(key => ({key}));
  const seq = vals => { let i = 0; return () => vals[i++ % vals.length]; };
  assert.deepEqual(VC.drawCards(cards, 2, [], seq([0, 0])).map(c => c.key), ['a', 'b']);
  assert.deepEqual(VC.drawCards(cards, 2, ['a', 'b'], seq([0, 0])).map(c => c.key), ['c', 'd']);
  // 只剩一张新的：先给新的，再从上一轮里补一张。
  assert.deepEqual(VC.drawCards(cards.slice(0, 3), 2, ['a', 'b'], seq([0, 0.99])).map(c => c.key), ['c', 'b']);
  assert.deepEqual(VC.drawCards(cards.slice(0, 1), 2).map(c => c.key), ['a']);
  assert.deepEqual(VC.drawCards([], 2), []);
  for (let i = 0; i < 50; i++) { const d = VC.drawCards(cards, 2); assert.notEqual(d[0].key, d[1].key); }
});

test('库里真卡组：六张卡都有图、有一句话，图文件都在', t => {
  const file = path.join(VAULT, DECK);
  if (!fs.existsSync(file)) return t.skip('需要本地学习库图文卡');
  const text = fs.readFileSync(file, 'utf8');
  const source = text.match(/^source:\s*"(.+)"\s*$/m)?.[1];
  const deck = VC.parseDeck(text, {path: DECK, frontmatter: {course: '057274', date: '2026-10-08', source}});
  assert.equal(deck.cards.length, 6);
  assert.deepEqual(deck.source, {target: '2026-10-08 静力学与结构力学', label: '2026-10-08 静力学与结构力学'});
  for (const card of deck.cards) {
    assert.deepEqual(card.problems, [], card.title);
    assert.ok(card.source, card.title);
    assert.ok(fs.existsSync(path.join(VAULT, VC.imagePath(DECK, card.image))), card.image.ref);
  }
});
