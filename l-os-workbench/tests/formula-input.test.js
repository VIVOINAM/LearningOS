const test = require('node:test');
const assert = require('node:assert/strict');
const F = require('../../shared/formula-input');
const B = require('../practice-bridge');

test('通用公式输入独立求值：精确写法、隐式乘法、科学计数和函数', () => {
  for (const [s, v] of [['5*PI/6', 5*Math.PI/6], ['2π', 2*Math.PI], ['sqrt(3)', Math.sqrt(3)], ['cbrt(-8)', -2], ['2e', 2*Math.E], ['2e-3', .002], ['2^3^2', 512], ['-2^2', -4], ['(-2)^2', 4], ['ln(e)', 1], ['log10(100)', 2], ['sin(pi/2)', 1]]) assert.ok(Math.abs(F.calculate(s) - v) < 1e-12, s);
});
test('非法、未完成或非有限数不填回数字框；没有 JS 求值入口', () => {
  for (const s of ['', 'sqrt()', '1/0', 'sqrt(-1)', 'x+1', 'globalThis', '1;alert(1)', 'constructor.constructor(1)', '2**3', '('.repeat(60)+'1'+')'.repeat(60), '-'.repeat(60)+'1']) assert.throws(() => F.calculate(s), s);
});
test('LaTeX 输出能写变量、分数、根式及科学计数；输出不含可执行 HTML', () => {
  assert.equal(F.toLatex('sqrt(x)/(1+x^2)'), '\\frac{\\sqrt{x}}{1+{x}^{2}}');
  assert.equal(F.toLatex('1e-3'), '1\\times 10^{-3}');
  assert.throws(() => F.preview('<img src=x onerror=alert(1)>'));
});
test('工作台桥接从同一个组件工厂注入自动接入；脚本可解析，仍保持一个上报桥接', () => {
  const injection = B.injection({storage: {draft: '</script>'}});
  assert.ok(injection.includes('createFormulaInput') && injection.includes('install({auto:true})'));
  assert.equal((injection.match(/<script>/g)||[]).length, 1);
  const js = injection.slice(8, injection.indexOf('</script>'));
  assert.doesNotThrow(() => new Function(js));
  assert.ok(js.includes('\\u003c/script>'));
});

test('Taylor 小 o 保留符号余项：支持全角括号、幂次及完整展开，不能按数值或大 O 处理', () => {
  assert.equal(F.toLatex('o（x）'), 'o\\left(x\\right)');
  assert.equal(F.toLatex('o(x^3)'), 'o\\left({x}^{3}\\right)');
  assert.equal(F.toLatex('o(x^n)'), 'o\\left({x}^{n}\\right)');
  assert.equal(F.toLatex('x-x^3/6+o(x^3)'), 'x-\\frac{{x}^{3}}{6}+o\\left({x}^{3}\\right)');
  assert.match(F.preview('x+o(x)'), /o\(.*x/);
  assert.throws(() => F.calculate('o(x)'), /小 o/);
  assert.throws(() => F.calculate('o(1)'), /小 o/);
  assert.throws(() => F.toLatex('O(x)'), /大 O/);
  assert.throws(() => F.toLatex('o()'));
});
