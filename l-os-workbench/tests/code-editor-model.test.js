"use strict";
const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('../code-editor-model');
const Runner = require('../code-runner');
const PB = require('../practice-bridge');

const conf = {
  v: 1, id: 't', script: 'Ex', runtime: 'octave', spec: {id: 's', outputs: [{name: 'a', value: 1, tol: {abs: 0}}]},
  segments: [{id: 'x', label: 'X'}, {id: 'y', label: 'Y'}],
  starts: {s0: {x: 'a = 1;\nb = 2;', y: 'c = 3;'}},
  questions: [{id: 'q1', start: 's0', segs: 'switch', tabs: {x: 'lock'}}, {id: 'q2', start: 's0', segs: 'none', tabs: {}}],
};

test('初始文字：起点来自配置，草稿盖上去；段不认识的草稿、不是文字的草稿不收', () => {
  const t = M.initialTexts(conf, {q1: {y: 'c = 9;', evil: 'system("x")', x: 42}});
  assert.deepEqual(t.q1, {x: 'a = 1;\nb = 2;', y: 'c = 9;'});
  assert.deepEqual(t.q2, {[M.WHOLE]: 'a = 1;\nb = 2;\n\nc = 3;'});
});

test('行号：段之间空一行，后面的段跟着前面的段变', () => {
  const segs = conf.segments;
  assert.deepEqual(M.segmentRanges(segs, {x: 'a\nb', y: 'c'}), {x: {from: 1, to: 2}, y: {from: 4, to: 4}});
  assert.deepEqual(M.segmentRanges(segs, {x: 'a\nb\nc\n\n', y: 'd'}), {x: {from: 1, to: 3}, y: {from: 5, to: 5}});
  assert.equal(M.assemble(segs, {x: 'a\n', y: 'b'}), 'a\n\nb');
});

test('矩形：页面是不可信输入，夹在 iframe 内，太小就不盖', () => {
  const slot = {rect: {x: 300, y: 70, w: 660, h: 500}, clip: {x: 0, y: 0, w: 1400, h: 700}, run: {x: 800, y: 40, w: 120, h: 24}};
  const ok = M.placeSlot(slot, 1400, 700);
  assert.equal(ok.hidden, false);
  assert.deepEqual(ok.host, {x: 300, y: 70, w: 660, h: 500});
  assert.deepEqual(ok.inner, {x: 0, y: 0, w: 660, h: 500});
  assert.deepEqual(ok.run, slot.run);
  assert.deepEqual(M.placeSlot({rect: {x: NaN, y: 0, w: 600, h: 400}}, 1400, 700), {hidden: true, why: 'page'});
  assert.deepEqual(M.placeSlot({hidden: true}, 1400, 700), {hidden: true, why: 'page'});
  assert.deepEqual(M.placeSlot({rect: {x: 0, y: 0, w: 100, h: 400}}, 1400, 700), {hidden: true, why: 'narrow'});
  const big = M.placeSlot({rect: {x: -5000, y: -5000, w: 99999, h: 99999}}, 1400, 700);
  assert.deepEqual(big.host, {x: 0, y: 0, w: 1400, h: 700});
  assert.equal(big.run, null);
  assert.deepEqual(M.placeSlot({rect: {x: 100, y: 900, w: 600, h: 400}}, 1400, 700), {hidden: true, why: 'clipped'});
  // 运行键出了 iframe 就不要，放不到工作台细栏上。
  assert.equal(M.placeSlot({...slot, run: {x: 800, y: -30, w: 120, h: 24}}, 1400, 700).run, null);
  const scrolled = M.placeSlot({rect: {x: 300, y: -100, w: 660, h: 500}, clip: {x: 300, y: 36, w: 660, h: 600}}, 1400, 700);
  assert.equal(scrolled.host.y, 36);
  assert.equal(scrolled.inner.y, -136);
});

test('位置变了才算动过：宽高变不算，瞬移算，运行键挪了算', () => {
  const a = M.placeSlot({rect: {x: 300, y: 70, w: 660, h: 500}, run: {x: 800, y: 40, w: 120, h: 24}}, 1400, 700);
  assert.equal(M.moved(a, M.placeSlot({rect: {x: 300, y: 70, w: 600, h: 400}, run: {x: 800, y: 40, w: 120, h: 24}}, 1400, 700)), false);
  assert.equal(M.moved(a, M.placeSlot({rect: {x: 10, y: 70, w: 660, h: 500}, run: {x: 800, y: 40, w: 120, h: 24}}, 1400, 700)), true);
  assert.equal(M.moved(a, M.placeSlot({rect: {x: 300, y: 70, w: 660, h: 500}, run: {x: 500, y: 40, w: 120, h: 24}}, 1400, 700)), true);
  assert.equal(M.moved(null, a), true);
});

test('Scope 白名单：切换类交回 Obsidian，写代码的键留给编辑器', () => {
  for (const e of [{altKey: true, key: '1'}, {ctrlKey: true, key: 'p'}, {ctrlKey: true, key: 'w'}, {ctrlKey: true, key: 'Tab'}, {key: 'F1'}]) assert.equal(M.scopePasses(e), true, JSON.stringify(e));
  for (const e of [{ctrlKey: true, key: 'd'}, {ctrlKey: true, key: 'b'}, {ctrlKey: true, key: 'Enter'}, {ctrlKey: true, key: 's'}, {key: 'Enter'}, {key: 'a'}, {altKey: true, key: 'Enter'}]) assert.equal(M.scopePasses(e), false, JSON.stringify(e));
});

test('悬挂缩进：续行比语句多进 4 格', () => {
  assert.equal(M.hangOf('x = 1;'), 4);
  assert.equal(M.hangOf('    x = 1;'), 8);
  assert.equal(M.hangOf('\tx = 1;'), 8);
});

test('key 桥接：页面编造的回车、方向键不转，切换类才转', () => {
  for (const m of [{key: 'Enter'}, {key: 'ArrowDown'}, {key: 'Enter', ctrlKey: true}, {key: 's', ctrlKey: true}, {key: 'Delete'}, {key: 'Enter', altKey: true}, {key: 'd', ctrlKey: true}, {}, null]) assert.equal(PB.forwardableKey(m), false, JSON.stringify(m));
  for (const m of [{key: 'p', ctrlKey: true}, {key: '1', altKey: true}, {key: 'w', metaKey: true}]) assert.equal(PB.forwardableKey(m), true, JSON.stringify(m));
});

test('配置把关：system 这类调用、拼代码的字段都拒绝', () => {
  assert.deepEqual(Runner.checkConf(conf), []);
  const bad = c => Runner.checkConf({...conf, ...c}).join('\n');
  assert.match(bad({runtime: 'python'}), /runtime/);
  assert.match(bad({runtime: undefined}), /runtime/);
  assert.match(bad({starts: {s0: {x: 'system("calc")', y: ''}}}), /system/);
  assert.match(bad({starts: {s0: {x: '[a,b] = dos("x");', y: ''}}}), /dos/);
  assert.match(bad({spec: {...conf.spec, calls: [{id: 'c', call: 'n = unix("x")', outputs: [{name: 'n', value: 1, tol: {abs: 0}}]}]}}), /unix/);
  assert.match(bad({spec: {...conf.spec, given: {x: 'system("calc")'}}}), /given x/);
  assert.match(bad({spec: {...conf.spec, watch: ['a;system("calc")']}}), /watch/);
  assert.match(bad({questions: [{id: 'q', start: 'nope'}]}), /起点/);
  // 注释、字符串里提到不算；同名字段也不算。
  assert.deepEqual(Runner.checkConf({...conf, starts: {s0: {x: '% system("x")\ns = "system";\nr.system = 1;', y: ''}}}), []);
});

test('报错整理：MATLAB 的原话留着，驱动那几层去掉，脚本和函数改回学生看到的名字', () => {
  const text = [
    '输入参量数目不足。', '',
    '出错 temperatureODE (第 112 行)', '    dTdt = (ambientTemp - T) * 2;', '                  ^',
    '出错 los_student (第 38 行)', '[t, T] = ode45(temperatureODE, s, T0);', '              ^^^^^^^^^^^^^^',
    '出错 run (第 91 行)', 'evalin(\'caller\', x);', '^^^^^',
    '出错 los_run_script (第 4 行)', 'run(\'los_student.m\');',
  ].join('\n');
  const out = Runner.formatError({error: '输入参量数目不足。', errorText: text, frames: []}, {script: 'Exercise_2', functions: ['temperatureODE']});
  assert.match(out, /^输入参量数目不足。/);
  assert.match(out, /出错 Exercise_2>temperatureODE \(第 112 行\)/);
  assert.match(out, /出错 Exercise_2 \(第 38 行\)/);
  assert.match(out, /ode45\(temperatureODE/);
  assert.doesNotMatch(out, /los_|出错 run|evalin/);
});

test('报错整理：Octave 没有 getReport，按 stack 排成同样的格式；语法错没有堆栈就从话里取行号', () => {
  const oct = Runner.formatError({error: "'T' undefined", errorText: '', frames: [{name: 'f', line: 7}, {name: 'los_student', line: 3}, {name: 'run', line: 9}, {name: 'los_run_script', line: 4}]}, {script: 'Ex', functions: ['f']});
  assert.match(oct, /^'T' undefined/);
  assert.match(oct, /Error in Ex>f \(line 7\)/);
  assert.match(oct, /Error in Ex \(line 3\)/);
  assert.doesNotMatch(oct, /run|los_/);
  const syn = Runner.formatError({error: 'parse error near line 3 of file C:\\t\\los_student.m\n\n  syntax error', errorText: '', frames: []}, {script: 'Ex'});
  assert.match(syn, /Error in Ex \(line 3\)/);
  assert.equal(Runner.formatError({error: ''}, {script: 'Ex'}), '');
});
