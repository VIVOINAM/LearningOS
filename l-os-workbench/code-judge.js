/*
 * 写码题判题：按变量名、尺寸、容差逐项对账，照 Grader 的路子。2026-11-04 从 060112 内核挪到工作台：
 * 判题由工作台持有，运行中的页面碰不到。Node 和 Obsidian 都能跑，内核的工具直接引这一份。
 * .m 那边只把变量吐回来（code-driver.js），不判，这里是唯一的判题。报告不写期望值，要不要露答案由外壳决定。
 */
(function (root) {
  'use strict';

  const NAME = /^[A-Za-z][A-Za-z0-9_]*$/;
  const flat = v => (Array.isArray(v) ? v : [v]);

  function checkOutput(o, where, problems) {
    if (!o || !NAME.test(o.name || '')) { problems.push(`${where}：name 不是合法变量名`); return; }
    const at = `${where} ${o.name}`;
    if (o.value === undefined) { problems.push(`${at}：没有 value`); return; }
    const vals = flat(o.value);
    if (vals.some(x => typeof x !== 'number' || !Number.isFinite(x))) problems.push(`${at}：value 要是有限数`);
    if (Array.isArray(o.value) && !o.size) problems.push(`${at}：value 是数组时要写 size`);
    if (o.size && o.size[0] * o.size[1] !== vals.length) problems.push(`${at}：size 和 value 个数对不上`);
    const t = o.tol;
    if (!t || (t.abs === undefined && t.rel === undefined)) problems.push(`${at}：要写 tol.abs 或 tol.rel，不用默认容差`);
    else if (t.abs === undefined && vals.some(x => x === 0)) problems.push(`${at}：期望值有 0 时只写 tol.rel 等于要求逐位相等，要写 tol.abs`);
  }

  /** 返回问题清单，空数组表示规格没问题。构建时就查，别等到作答才发现。 */
  function checkSpec(spec) {
    const problems = [];
    if (!spec || !spec.id) problems.push('缺 id');
    const outs = spec.outputs || [], calls = spec.calls || [], seen = new Set();
    if (!outs.length && !calls.length) problems.push('outputs 和 calls 至少要有一个');
    outs.forEach(o => {
      checkOutput(o, 'outputs', problems);
      if (seen.has(o.name)) problems.push(`outputs ${o.name}：重名`);
      seen.add(o.name);
    });
    calls.forEach((c, i) => {
      if (!c.id || !c.call) problems.push(`calls[${i}]：要写 id 和 call`);
      if (!(c.outputs || []).length) problems.push(`calls[${i}]：没有要查的输出`);
      (c.outputs || []).forEach(o => checkOutput(o, `calls ${c.id}`, problems));
    });
    // 下面两项会拼进生成的 .m：given 的值直接写成代码，watch 的名字会被 evalin。不是数、不是变量名就是能执行的代码。
    const number = x => typeof x === 'number' && Number.isFinite(x);
    const numeric = v => number(v) || (Array.isArray(v) && v.every(x => number(x) || (Array.isArray(x) && x.every(number))));
    Object.entries(spec.given || {}).forEach(([k, v]) => {
      if (!NAME.test(k)) problems.push(`given ${k}：不是合法变量名`);
      if (!numeric(v)) problems.push(`given ${k}：只能是数或数组`);
    });
    (spec.watch || []).forEach(n => { if (!NAME.test(n || '')) problems.push(`watch ${n}：不是合法变量名`); });
    return problems;
  }

  function judgeOne(o, a, label, sub) {
    const item = { id: label, label: o.label || label, ok: false };
    if (!a) {
      item.code = sub.error || sub.timedOut ? 'not-reached' : 'missing';
      item.why = item.code === 'not-reached' ? '程序没跑到这里' : '没有这个变量';
      return item;
    }
    if (a.class !== 'number') return { ...item, code: 'type', why: `类型是 ${a.class}，应为数值` };
    const size = a.size || [1, 1];
    if (o.size && (size[0] !== o.size[0] || size[1] !== o.size[1])) {
      return { ...item, code: 'size', got: size, why: `尺寸是 ${size.join('×')}，应为 ${o.size.join('×')}` };
    }
    const want = flat(o.value), got = flat(a.value);
    if (got.length !== want.length) return { ...item, code: 'size', got: size, why: `有 ${got.length} 个数，应为 ${want.length} 个` };
    item.got = got.length === 1 ? got[0] : got;
    const lim = w => Math.max(o.tol.abs || 0, (o.tol.rel || 0) * Math.abs(w));
    const bad = got.findIndex((x, i) => !Number.isFinite(x) || Math.abs(x - want[i]) > lim(want[i]));
    if (bad >= 0) {
      const where = got.length > 1 ? `第 ${bad + 1} 个数` : '数值';
      return { ...item, code: 'value', why: Number.isFinite(got[bad]) ? `${where}不对` : `${where}是 NaN 或 Inf` };
    }
    item.ok = true;
    return item;
  }

  /**
   * sub：{ runtime, answers:{名字:{class,size,value}}, error, timedOut, used:[用到的标识符], callErrors:{调用id:报错} }
   * 调用题的作答键是「调用id.输出名」。程序报错时，变量碰巧都对也不算通过。
   */
  function judge(spec, sub) {
    const items = [], answers = sub.answers || {};
    if (sub.timedOut) items.push({ id: 'run', label: '运行', ok: false, code: 'timeout', why: '超时，已停止：多半是循环停不下来' });
    else if (sub.error) items.push({ id: 'run', label: '运行', ok: false, code: 'error', why: sub.error });
    (spec.outputs || []).forEach(o => items.push(judgeOne(o, answers[o.name], o.name, sub)));
    (spec.calls || []).forEach(c => {
      const err = (sub.callErrors || {})[c.id];
      if (err) items.push({ id: c.id, label: c.label || c.call, ok: false, code: 'error', why: err });
      else c.outputs.forEach(o => items.push(judgeOne(o, answers[`${c.id}.${o.name}`], `${c.id}.${o.name}`, sub)));
    });
    const used = new Set(sub.used || []);
    (spec.require || []).forEach(f => {
      if (!used.has(f)) items.push({ id: `require:${f}`, label: `要用 ${f}`, ok: false, code: 'require', why: `这题要用 ${f}，没找到` });
    });
    (spec.forbid || []).forEach(f => {
      if (used.has(f)) items.push({ id: `forbid:${f}`, label: `不许用 ${f}`, ok: false, code: 'forbid', why: `这题不许用 ${f}` });
    });
    return { spec: spec.id, runtime: sub.runtime || null, ok: items.length > 0 && items.every(i => i.ok), items };
  }

  const api = { checkSpec, judge };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.NWJudge = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
