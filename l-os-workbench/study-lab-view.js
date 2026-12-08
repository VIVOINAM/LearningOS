"use strict";
const {Notice, setIcon} = require('obsidian');
const {el, btn: domBtn} = require('../shared/dom');
const PS = require('./practice-store');
const {mountPage} = require('./practice-view');
const {modes} = require('./study-view');

// 研读实验室（接管原 notestudy 位置，取代课堂笔记叙事推演流）：承载 项目/研读实验室/成品/*.html 的零基础交互实验台。
// 复用练习页的沙盒 iframe、practice-bridge.js（存档持久化进 03 知识库/练习/<key>.json、深浅色同步、Esc 转发）
// 以及 .is-pr-full 铺满外壳，并在顶栏挂上「研读实验室 · 复习速刷」一键互切。
const TAB = 'notestudy';
const btn = (parent, label, action, cls = '') =>
  domBtn(parent, label, action, `os-button ${cls}`, error => new Notice(error.message || String(error)));
const fullNow = p => (p.hasFusedHome?.() ? true : p.data.studyLabFull !== false);

function bindBack(view) {
  if (view.plugin?.hasFusedHome?.()) return {paint() {}, destroy() {}};
  const host = view.containerEl;
  const back = host?.querySelector('.view-header-nav-buttons .clickable-icon');
  if (!back) return {paint() {}, destroy() {}};
  let saved = null;
  const restore = () => {
    if (!saved) return;
    for (const [name, value] of saved) value === null ? back.removeAttribute(name) : back.setAttribute(name, value);
    back.classList.remove('os-pr-back-exit'); saved = null;
  };
  const paint = () => {
    if (!view.contentEl.classList.contains('is-pr-full')) { restore(); return; }
    if (!saved) saved = ['aria-label', 'aria-disabled', 'tabindex'].map(name => [name, back.getAttribute(name)]);
    back.classList.add('os-pr-back-exit');
    back.setAttribute('aria-label', '退出铺满');
    back.setAttribute('aria-disabled', 'false'); back.setAttribute('tabindex', '0');
  };
  const activate = event => {
    if (!back.contains(event.target) || (event.type === 'keydown' && !['Enter', ' '].includes(event.key))) return;
    if (!view.exitStudyLabFull?.()) return;
    event.preventDefault(); event.stopImmediatePropagation();
  };
  host.addEventListener('click', activate, true);
  host.addEventListener('keydown', activate, true);
  return {paint, destroy() { restore(); host.removeEventListener('click', activate, true); host.removeEventListener('keydown', activate, true); }};
}

async function renderStudyLab(view) {
  const p = view.plugin, generation = view.generation;
  const state = view.studyLabState ||= {key: p.data.studyLabKey || ''};
  const alive = () => !view.closed && view.generation === generation;
  const root = view.contentEl;
  const doc = root.ownerDocument || globalThis.document;
  root.classList.toggle('is-pr-full', fullNow(p) && !!state.key);
  const panel = view.panel(view.content, '研读实验室', '', 'os-fill os-pr-panel');
  panel.head.hidden = true;
  const body = panel.body; body.classList.add('os-pr-body', 'os-sl-body', 'has-selection'); delete body.dataset.scroll;
  const detail = el(body, 'article', 'os-pr-detail');
  el(detail, 'p', 'os-muted', '正在载入研读实验室…');

  let mount = null, watching = null, stopLayout = null;
  const backNavigation = bindBack(view);
  view.studyLabCleanup = () => {
    backNavigation.destroy();
    stopLayout?.(); stopLayout = null;
    watching?.disconnect(); mount?.destroy(); mount = null;
    view.exitStudyLabFull = view.toggleStudyLabFull = null;
    if (view.tab !== TAB) root.classList.remove('is-pr-full');
  };

  let pages = [];
  try { pages = await PS.scanStudyLabs(p, {force: true}); }
  catch (error) {
    if (alive()) { root.classList.remove('is-pr-full'); detail.replaceChildren(); view.empty(detail, '读不出研读实验室', error.message); }
    return;
  }
  if (!alive()) return;
  view.pageStatusEl.textContent = pages.length ? `${pages.length} 个交互实验台` : '暂无实验台';
  if (state.key && !pages.some(x => x.key === state.key)) state.key = '';
  if (!state.key && pages.length) state.key = pages[0].key;
  detail.replaceChildren();

  const page = pages.find(x => x.key === state.key);
  if (!page) {
    root.classList.remove('is-pr-full');
    const bar = el(detail, 'header', 'os-pr-head');
    modes(bar, TAB, async tab => { await view.setTab?.(tab); });
    view.empty(detail, '还没有已发布的研读实验室', '将单文件 HTML 定稿放进「项目/研读实验室/成品/」，这里就会自动出现。');
    return;
  }

  const head = el(detail, 'header', 'os-pr-head');
  const fused = !!p.hasFusedHome?.();
  const exit = btn(head, '', () => (fused ? view.goFusedHome() : setFull(false)), 'os-quiet os-pr-exit');
  exit.title = fused ? '返回首页仪表盘（Esc）' : '退出铺满（Esc）';
  exit.setAttribute('aria-label', fused ? '返回首页仪表盘' : '退出铺满');
  setIcon?.(el(exit, 'span', 'os-icon'), fused ? 'arrow-left' : 'minimize-2');
  el(exit, 'span', 'os-pr-exit-label', fused ? '首页' : '退出铺满');

  const modeBar = modes(head, TAB, async tab => { await mount?.flush(); await view.setTab?.(tab); });
  modeBar.style.order = '-2';
  modeBar.style.flex = 'none';

  const titles = el(head, 'div', 'os-pr-titles');
  el(titles, 'p', 'os-pr-overline', page.version || '零基础交互实验台');
  el(titles, 'h2', '', page.title);
  const pick = el(titles, 'select', 'os-pr-switch');
  pick.setAttribute('aria-label', '切换研读实验室'); pick.title = '切换研读实验室';
  for (const x of pages) el(pick, 'option', '', x.title).value = x.key;
  pick.value = page.key;
  pick.addEventListener('change', async () => {
    state.key = pick.value; p.data.studyLabKey = pick.value;
    await Promise.resolve(p.save()).catch(e => new Notice(e.message));
    await view.refresh(true);
  });

  const tools = el(head, 'div', 'os-pr-tools');
  const tool = (icon, label, fn) => {
    const b = btn(tools, '', fn, 'os-quiet os-pr-tool');
    b.title = label; b.setAttribute('aria-label', label);
    setIcon?.(el(b, 'span', 'os-icon'), icon);
    return b;
  };
  const fill = tool('maximize-2', '铺满', () => setFull(true)); fill.classList.add('is-fill');
  tool('rotate-ccw', '重新载入页面', async () => { await mount?.flush(); remount(); });
  tool('folder-open', '在文件夹中显示', () => require('electron').shell.showItemInFolder(page.abs));

  const screen = el(detail, 'div', 'os-pr-frame');
  const remount = () => {
    mount?.destroy(); screen.replaceChildren(); screen.classList.remove('is-ready');
    mount = mountPage(view, screen, page, {onEscape: () => view.exitStudyLabFull?.()});
  };
  let mountedDoc = screen.ownerDocument;
  const layoutRef = p.app.workspace?.on?.('layout-change', () => {
    if (screen.isConnected && screen.ownerDocument !== mountedDoc) { mountedDoc = screen.ownerDocument; remount(); }
  });
  stopLayout = () => layoutRef && p.app.workspace?.offref?.(layoutRef);

  const clearStatus = () => {
    const bar = doc?.querySelector?.('.status-bar');
    const b = bar?.getBoundingClientRect(), r = root.getBoundingClientRect();
    let h = 0;
    if (b?.height && b.left < r.right && b.right > r.left && b.top < r.bottom && b.bottom > r.top) h = r.bottom - b.top;
    detail.style.setProperty('--pr-foot', `${Math.round(Math.max(0, h))}px`);
  };
  const paintFull = () => {
    const on = fullNow(p);
    root.classList.toggle('is-pr-full', on);
    backNavigation.paint();
    fill.setAttribute('aria-pressed', String(on));
    clearStatus();
  };
  async function setFull(on) {
    const fromExit = doc?.activeElement === exit;
    p.data.studyLabFull = on;
    paintFull();
    if (!on && fromExit) fill.focus();
    await p.save();
  }
  view.exitStudyLabFull = () => {
    if (p.hasFusedHome?.()) { Promise.resolve(view.goFusedHome()).catch(e => new Notice(e.message)); return true; }
    if (!root.classList.contains('is-pr-full')) return false;
    setFull(false).catch(e => new Notice(e.message));
    return true;
  };
  view.toggleStudyLabFull = () => (p.hasFusedHome?.() ? view.goFusedHome() : setFull(!fullNow(p)));

  const RO = doc?.defaultView?.ResizeObserver;
  if (RO) {
    watching = new RO(clearStatus);
    watching.observe(root);
    const bar = doc?.querySelector?.('.status-bar');
    if (bar) watching.observe(bar);
  }
  paintFull();
  remount();
}

module.exports = {renderStudyLab};
