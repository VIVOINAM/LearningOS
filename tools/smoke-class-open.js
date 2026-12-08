"use strict";
// 从工作台进课堂笔记（今日页「今天的课」、回顾页的账本、命令「打开今天的课堂笔记」）。
// 原来一律进编辑模式，而翻页只在阅读模式里有——从工作台进课堂笔记从来不翻页。
// 现在有内容的笔记翻页阅读打开；刚建的、只有模板的空壳进编辑模式，光标停在「课堂核心笔记」下面。
const assert = require('node:assert/strict'), Module = require('node:module');
const original = Module._load;
Module._load = function (name) { if (name === 'obsidian') return {Plugin: class {}, ItemView: class {}, Modal: class {}, Notice: class {}, parseYaml: JSON.parse}; return original.apply(this, arguments); };
const W = require('../l-os-workbench/main'), CN = require('../l-os-workbench/class-notes');

(async () => {
  const course = {id: '089257', title: '流体力学与化工基础'};
  const files = new Map(), folders = new Set(), log = [];
  const vault = {
    getAbstractFileByPath: (path) => files.get(path) || (folders.has(path) ? {path, children: []} : null),
    createFolder: async (path) => { folders.add(path); },
    create: async (path, text) => { const file = {path, extension: 'md', text}; files.set(path, file); return file; },
    cachedRead: async (file) => file.text,
  };
  // 叶子按 Obsidian 的样子记下每一次 setViewState；编辑模式带一个能放光标的 editor。
  const leaves = [];
  const leaf = () => {
    const made = {
      async setViewState(state) {
        log.push(['open', state.state.file, state.state.mode]);
        const file = files.get(state.state.file), mode = state.state.mode;
        made.view = {file, getMode: () => mode, editor: mode === 'source' ? {getValue: () => file.text, setCursor: (at) => { made.cursor = at; }, focus() {}} : null};
      },
    };
    leaves.push(made);
    return made;
  };
  const p = Object.create(W.prototype);
  p.app = {vault, workspace: {
    getLeavesOfType: (type) => type === 'markdown' ? leaves.filter((l) => l.view) : [],
    getLeaf: () => leaf(),
    revealLeaf: async () => {},
  }};
  p.timetable = async () => null;
  p.readingRail = {keepEditing: (l, path) => log.push(['keep', path, leaves.indexOf(l)])};
  const now = new Date('2026-09-28T10:30:00');
  const path = CN.notePath(course, '2026-09-28');

  // 1. 还没有：按模板建，进编辑模式。先跟阅读栏打招呼、再打开——打开要读盘，中间阅读栏随时会同步。
  await p.openClassNote(course, now);
  assert.ok(files.has(path), '按模板建了笔记');
  assert.deepEqual(log, [['keep', path, 0], ['open', path, 'source']]);
  const lines = files.get(path).text.split('\n');
  assert.deepEqual(leaves[0].cursor, {line: lines.indexOf('## 课堂核心笔记') + 1, ch: 0}, '光标停在「课堂核心笔记」下面');

  // 2. 建过、还是空壳：没什么可读，照样进编辑模式；已经开着的那个标签页接着用。
  log.length = 0;
  await p.openClassNote(course, now);
  assert.equal(leaves.length, 1, '已经开着的标签页接着用，不另开');
  assert.deepEqual(log, [['keep', path, 0], ['open', path, 'source']]);

  // 3. 写了内容：翻页阅读打开，不打招呼、不放光标。正开在编辑模式的那个标签页也切过来。
  files.get(path).text += '伯努利方程沿流线成立。\n';
  log.length = 0; leaves[0].cursor = null;
  await p.openClassNote(course, now);
  assert.deepEqual(log, [['open', path, 'preview']], '有内容的课堂笔记进来就是阅读模式（翻页只在阅读模式里有）');
  assert.equal(leaves.length, 1);
  assert.equal(leaves[0].cursor, null);

  // 4. 没开着：新开一个标签页，同样是阅读模式。
  leaves.length = 0; log.length = 0;
  await p.openClassNote(course, now);
  assert.equal(leaves.length, 1);
  assert.deepEqual(log, [['open', path, 'preview']]);
  console.log('从工作台进课堂笔记通过：有内容的翻页阅读打开 / 刚建的和空壳进编辑模式、光标在「课堂核心笔记」下 / 已开着的标签页接着用。');
})().catch((error) => { console.error(error); process.exitCode = 1; });
