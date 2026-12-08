"use strict";
/*
 * 覆盖编辑器的纯逻辑，不碰 DOM 和 CodeMirror，Node 里能测。
 * assemble、segmentRanges 和 060112 内核 kit/desk-core.js 的同名函数口径必须一样（行号是一套），desk.test.cjs 里对过账。
 */
const MIN_W = 240, MIN_H = 120;
/** 矩形刚动过这么久之内，点运行不算：页面能把运行键瞬移到鼠标底下抢这一下点击。 */
const GUARD_MS = 400;
const GAP = 1, WHOLE = '__all';

const trimEnd = text => String(text == null ? '' : text).replace(/\n+$/, '');
const countLines = text => (text === '' ? 1 : text.split('\n').length);

function assemble(segments, texts) {
  return segments.map(s => trimEnd(texts[s.id])).join('\n'.repeat(GAP + 1));
}
function segmentRanges(segments, texts) {
  const out = {};
  let at = 1;
  segments.forEach(s => {
    const n = countLines(trimEnd(texts[s.id]));
    out[s.id] = {from: at, to: at + n - 1};
    at += n + GAP;
  });
  return out;
}

/** 这一问有哪些段。segs: 'none' 是整份一个输入框。 */
function segsOf(conf, q) {
  return q.segs === 'none' ? [{id: WHOLE, label: '整份'}] : conf.segments;
}

/**
 * 每一问的文字：起点来自磁盘上的配置，草稿来自插件写的记录。页面发不进来。
 * 草稿只收这一问认识的段、只收字符串，配置改了段表也不会带进脏东西。
 */
function initialTexts(conf, drafts = {}) {
  const out = {};
  for (const q of conf.questions) {
    const start = conf.starts[q.start] || {};
    const base = q.segs === 'none' ? {[WHOLE]: assemble(conf.segments, start).replace(/\n+$/, '')} : Object.fromEntries(conf.segments.map(s => [s.id, String(start[s.id] ?? '')]));
    const draft = drafts && typeof drafts[q.id] === 'object' ? drafts[q.id] : {};
    for (const id of Object.keys(base)) if (typeof draft?.[id] === 'string') base[id] = draft[id];
    out[q.id] = base;
  }
  return out;
}

const finite = r => !!r && [r.x, r.y, r.w, r.h].every(Number.isFinite);

/**
 * 页面报的矩形 → 怎么摆。页面是不可信输入：矩形夹在 iframe 内，太小就不盖。
 * 外层 host 是看得见的部分（槽 ∩ 裁剪框 ∩ iframe），内层 inner 保持整槽大小，页面内滚动时看上去就是跟着滚。
 * 返回 {hidden, why} 或 {hidden:false, host, inner, run}。why：page 页面让开，narrow 太窄，clipped 滚出去了。
 */
function placeSlot(m, frameW, frameH) {
  if (m.hidden) return {hidden: true, why: 'page'};
  const r = m.rect;
  if (!finite(r)) return {hidden: true, why: 'page'};
  if (r.w < MIN_W || r.h < MIN_H) return {hidden: true, why: 'narrow'};
  const c = finite(m.clip) ? m.clip : {x: 0, y: 0, w: frameW, h: frameH};
  const x0 = Math.max(r.x, c.x, 0), y0 = Math.max(r.y, c.y, 0), x1 = Math.min(r.x + r.w, c.x + c.w, frameW), y1 = Math.min(r.y + r.h, c.y + c.h, frameH);
  if (x1 <= x0 || y1 <= y0) return {hidden: true, why: 'clipped'};
  const run = finite(m.run) && m.run.w > 0 && m.run.h > 0 && m.run.x >= 0 && m.run.y >= 0 && m.run.x + m.run.w <= frameW && m.run.y + m.run.h <= frameH
    ? {x: m.run.x, y: m.run.y, w: Math.min(m.run.w, 240), h: Math.min(m.run.h, 48)} : null;
  return {hidden: false, host: {x: x0, y: y0, w: x1 - x0, h: y1 - y0}, inner: {x: r.x - x0, y: r.y - y0, w: r.w, h: r.h}, run};
}

/** 两次摆放是不是动了位置（只比左上角和运行键，宽高变化不算抢点击）。 */
function moved(a, b) {
  if (!a || !b || a.hidden || b.hidden) return true;
  const same = (p, q) => (!p && !q) || (p && q && Math.abs(p.x - q.x) < 1 && Math.abs(p.y - q.y) < 1);
  const at = s => ({x: s.host.x + s.inner.x, y: s.host.y + s.inner.y});
  return !same(at(a), at(b)) || !same(a.run, b.run);
}

/** 编辑器聚焦时，这些键交回 Obsidian；别的都留给编辑器（Ctrl+D、Ctrl+B 这些 Obsidian 热键写代码时只会捣乱）。 */
function scopePasses(evt) {
  if (evt.altKey && /^\d$/.test(evt.key)) return true;
  if ((evt.ctrlKey || evt.metaKey) && /^(p|w|o|,|Tab|PageUp|PageDown)$/i.test(evt.key)) return true;
  return /^F\d+$/.test(evt.key);
}

/** 折行的悬挂缩进（字符数）：续行比这条语句的缩进再进 4 格，不和下一条语句混。 */
function hangOf(line, tabSize = 4) {
  let n = 0;
  for (const ch of String(line)) {
    if (ch === ' ') n += 1;
    else if (ch === '\t') n += tabSize;
    else break;
  }
  return n + 4;
}

module.exports = {MIN_W, MIN_H, GUARD_MS, WHOLE, assemble, segmentRanges, segsOf, initialTexts, placeSlot, moved, scopePasses, hangOf};
