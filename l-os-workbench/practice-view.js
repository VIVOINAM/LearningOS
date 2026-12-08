"use strict";
const {Notice, setIcon} = require('obsidian');
const {el, btn: domBtn} = require('../shared/dom');
const PM = require('./practice-model');
const PS = require('./practice-store');
const PB = require('./practice-bridge');
const {confirmModal} = require('./confirm-modal');

// 练习页（7.8.0）：接过周五自测的位置和 Alt+9。外壳照图文卡：左栏按课程列练习页，右边一块圆角屏幕装 HTML。
// 页面在受限 iframe 里跑（practice-bridge.js），存档和进度写进 03 知识库/练习/<key>.json（practice-store.js）。
// 页面开着时后台刷新不重画（console-view.refresh 那道 practiceCleanup），否则每存一次档整页重载一次。
//
// 铺满（7.8.1）：开着一个练习页时屏幕盖住整个工作台——左栏、页头、页脚都让出来，顶上只留一条细栏
// （退出铺满、换页、进度、工具）。用户要的：练习页要大、一屏看完不滚。默认铺满，点过「退出铺满」就记住（practiceFull）。
// 细栏第一版放在底下（和 Obsidian 的状态栏挤一条，不另占高度）；用户看过要它在顶上，页面自己的掌握度挪到底下。
// Obsidian 的状态栏浮在窗口右下角，会盖住页面的右下角：量出它压着工作台多高，屏幕底下让出这么高的一条（--pr-foot）。
// Esc（在页面里按也算，桥接转出来）退出。

const btn = (parent, label, action, cls = '') =>
  domBtn(parent, label, action, `os-button ${cls}`, error => new Notice(error.message || String(error)));
const md = ms => { const d = new Date(ms); return `${d.getMonth() + 1}/${d.getDate()}`; };
// 列表并排时屏幕要留够这么宽，才把列表放出来：练习页自己的桌面版式（左栏 + 一屏不滚）要 900px，
// 页面自己的竖滚动条也算在 900 里，再留点余量。量的是屏幕实际能有多宽，不按面板宽度估——
// 7.8.0 第一版按面板 1140 估，用户屏幕上量到 897，页面退成了窄屏版式。自己点过「收起 / 展开」就按点的来（practiceWide）。
const FRAME_MIN = 940;
// 列表那一栏（styles.css 里 minmax(180px,220px)，宽的时候就是 220）加右边那条线。
const LIST_COL = 221;
// 载完多久还没收到桥接的 ready 才报「脚本没运行」：iframe 的 load 可能先于 ready 那条消息到。
const STALL_MS = 3000;
const NO_REPORT = '页面还没报过进度。按插件开发目录 docs/互动练习协议.md 调用 LOS.report() 之后，这里和今日页、课程主页才看得到；练习记录照样存进库里。';
/** 融合单主页模式下默认铺满；独立模式没点过「退出铺满」就是铺满。 */
const fullNow = p => (p.hasFusedHome?.() ? true : p.data.practiceFull !== false);

// Obsidian 标题栏的第一个导航按钮是返回。仅铺满时接手，退出后恢复宿主导航。
function bindPracticeBack(view) {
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
    if (!view.exitPracticeFull?.()) return;
    event.preventDefault(); event.stopImmediatePropagation();
  };
  host.addEventListener('click', activate, true);
  host.addEventListener('keydown', activate, true);
  return {paint, destroy() { restore(); host.removeEventListener('click', activate, true); host.removeEventListener('keydown', activate, true); }};
}

/** 工作台此刻的令牌值，交给页面。 */
function themeNow(root) {
  const cs = getComputedStyle(root);
  const tokens = Object.fromEntries(PB.TOKENS.map(k => [k, cs.getPropertyValue(k).trim()]).filter(([, v]) => v));
  return {tokens, dark: root.ownerDocument.body.classList.contains('theme-dark')};
}

/** 库外的绝对路径 → 库内相对路径；不在库里返回空。 */
function inVault(plugin, abs) {
  const base = plugin.app.vault.adapter.getBasePath?.();
  if (!base) return '';
  const {relative, isAbsolute} = require('node:path');
  const rel = relative(base, abs);
  return !rel || rel.startsWith('..') || isAbsolute(rel) ? '' : rel.split('\\').join('/');
}

/** 页面里点的链接：obsidian:// 和库里的 file:// 在 Obsidian 里开（PDF 带 #page），库外的交给系统，网页交给浏览器。 */
async function openHref(plugin, href, win = window) {
  let u;
  try { u = new URL(href); } catch { return; }
  const ws = plugin.app.workspace;
  if (u.protocol === 'obsidian:') {
    const file = u.searchParams.get('file');
    if (file) await ws.openLinkText(file, '', true);
    return;
  }
  if (u.protocol === 'file:') {
    const abs = decodeURIComponent(u.pathname).replace(/^\/(?=[A-Za-z]:)/, '');
    const page = u.hash.match(/page=(\d+)/)?.[1];
    const rel = inVault(plugin, abs);
    if (rel) { await ws.openLinkText(rel + (page ? `#page=${page}` : ''), '', true); return; }
    const error = await require('electron').shell.openPath(abs);
    if (error) throw Error(`打不开：${error}`);
    return;
  }
  if (u.protocol === 'http:' || u.protocol === 'https:') win.open(u.href);
}

/** 页面里按的切换类的键交给 Obsidian（命令面板、Alt+数字切页……）。消息是页面发的，能编造：只转白名单（PB.forwardableKey）。 */
function forwardKey(m, doc = document) {
  if (!PB.forwardableKey(m)) return;
  const pick =({key, code, ctrlKey, altKey, shiftKey, metaKey}) => ({key: String(key || ''), code: String(code || ''), ctrlKey: !!ctrlKey, altKey: !!altKey, shiftKey: !!shiftKey, metaKey: !!metaKey});
  doc.dispatchEvent(new doc.defaultView.KeyboardEvent('keydown', {...pick(m), bubbles: true, cancelable: true}));
}

/** 读写码题配置并把关。坏了、里面有 system 这类调用：说出来，这一页当普通页（编辑器不盖、运行不给）。 */
async function loadCodeConf(page) {
  let conf;
  try { conf = await PS.readCodeConf?.(page); }
  catch (error) { console.error(error); new Notice(`「${page.title}」的代码配置读不了，这一页不能现跑：${error.message}`); return null; }
  if (!conf) return null;
  const problems = require('./code-runner').checkConf(conf);
  if (!problems.length) return conf;
  console.error(problems);
  new Notice(`「${page.title}」的代码配置不能用，这一页不能现跑：\n${problems.slice(0, 3).join('\n')}`, 12000);
  return null;
}

/**
 * 把一个练习页装进 host。返回 {flush, destroy}。
 * 存档和进度先攒着，0.8 秒没新动静再写盘；换页、关工作台时 destroy 立刻写。
 */
function mountPage(view, host, page, {onRecord, onEscape} = {}) {
  const p = view.plugin;
  // 工作台可能在 Obsidian 的弹出窗口里：消息发到 iframe 所在的那个窗口，不一定是主窗口。
  const win = host.ownerDocument?.defaultView || window;
  let frame = null, closed = false, pending = null, timer = 0, ready = false, editor = null;
  const save = async () => {
    clearTimeout(timer); timer = 0;
    const part = pending; pending = null;
    if (!part) return;
    try { const record = await PS.writeRecord(p, page, part); if (part.report) onRecord?.(record); }
    catch (error) { console.error(error); new Notice(`练习记录没存上：${error.message}`); }
  };
  const queue = part => { pending = {...pending, ...part}; clearTimeout(timer); timer = setTimeout(save, 800); };
  const onMessage = e => {
    if (!frame || e.source !== frame.contentWindow) return;
    const m = e.data;
    if (!m || m.los !== 1) return;
    if (m.type === 'storage' && m.storage && typeof m.storage === 'object') queue({store: m.storage});
    else if (m.type === 'report') { const report = PM.cleanReport(m.summary); if (report) queue({report}); }
    else if (m.type === 'open') openHref(p, String(m.href || ''), win).catch(error => new Notice(error.message));
    else if (m.type === 'download') PS.saveExport(p, m.name, m.text).then(path => new Notice(`已导出到 ${path}`)).catch(error => new Notice(error.message));
    else if (m.type === 'key') { if (m.key === 'Escape') onEscape?.(); else forwardKey(m, win.document); }
    else if (m.type === 'ready') { ready = true; host.querySelector('.os-pr-stalled')?.remove(); }
    else if (editor && /^editor-(slot|open|mark|reveal)$/.test(String(m.type))) editor.message(m);
  };
  win.addEventListener('message', onMessage);
  // 换深浅色：不重载页面，把新令牌发进去（页面里那段 #los-theme 换掉）。
  const themeRef = p.app.workspace.on('css-change', () => {
    if (!frame) return;
    const t = themeNow(view.contentEl);
    frame.style.colorScheme = t.dark ? 'dark' : 'light';
    frame.contentWindow?.postMessage({los: 1, type: 'theme', css: PB.themeCss(t.tokens, t.dark), dark: t.dark}, '*');
  });
  const loading = el(host, 'div', 'os-pr-loading', '正在载入…');
  (async () => {
    const [html, record, conf] = await Promise.all([PS.readHtml(p, page), PS.readRecord(p, page.key), loadCodeConf(page)]);
    if (closed) return;
    const t = themeNow(view.contentEl);
    frame = el(host, 'iframe', 'os-pr-iframe');
    // 不给 allow-same-origin：页面同源就能摸到 Obsidian。也不给 allow-popups / allow-top-navigation：外链一律经桥接交给工作台。
    frame.setAttribute('sandbox', 'allow-scripts allow-modals allow-forms');
    frame.setAttribute('referrerpolicy', 'no-referrer');
    frame.title = page.title;
    frame.style.colorScheme = t.dark ? 'dark' : 'light';
    frame.addEventListener('load', () => {
      host.classList.add('is-ready');
      // 页面载完了桥接却一直没吭声：页面里的脚本没跑起来（被安全策略拦了之类）。说出来，别留一块不会动的页面。
      // 等一会儿再判：load 事件可能比 ready 那条消息先到（7.8.0 第一版当场就判，误报了）。
      win.setTimeout(() => { if (!ready && !closed) view.empty(el(host, 'div', 'os-pr-stalled'), '页面里的脚本没有运行', '练习页能显示，但按钮、翻页和记录都不会动。请把这一页截图告诉 agent。'); }, STALL_MS);
    }, {once: true});
    // 写码题：起点和草稿在这里合成，页面只拿到一份副本（改不回来）。弹出窗口第一版不盖编辑器：Scope 按 activeWindow 压栈，热键没验证过。
    let seed = null;
    if (conf) {
      const Model = require('./code-editor-model');
      const texts = Model.initialTexts(conf, record.code);
      const popout = host.ownerDocument !== document;
      seed = {texts, runtime: conf.runtime, blocked: popout ? 'popout' : ''};
      if (!popout) {
        const {createCodeEditor} = require('./code-editor');
        editor = createCodeEditor({plugin: p, frame, screen: host, conf, texts,
          onDraft: all => queue({code: all}), onFlush: () => save(), onEscape: () => !!onEscape?.()});
      }
    }
    frame.srcdoc = PB.injectHtml(html, PB.injection({storage: record.store, tokens: t.tokens, dark: t.dark, editor: seed}));
  })().catch(error => {
    console.error(error);
    host.classList.add('is-ready');
    loading.remove();
    view.empty(host, '载入失败', error.message);
  });
  return {
    flush: save,
    destroy() {
      if (closed) return;
      closed = true;
      win.removeEventListener('message', onMessage);
      p.app.workspace.offref(themeRef);
      if (timer) save();
      editor?.destroy(); editor = null;
      frame?.remove(); frame = null;
    },
  };
}

/** 选一个 .json 文件读成文字。取消返回 null。 */
function pickJson() {
  return new Promise(resolve => {
    const input = document.createElement('input');
    input.type = 'file'; input.accept = '.json,application/json';
    input.addEventListener('change', () => { const f = input.files?.[0]; if (!f) return resolve(null); f.text().then(text => resolve({name: f.name, text}), () => resolve(null)); }, {once: true});
    input.click();
  });
}

/**
 * 导入浏览器里导出的记录：替换页面存档里唯一的那一份（页面一般只存一个键）。替换前现在的那份先备份进 导出/。
 * 页面还没存过东西时不知道键名，让人先在页面里点一下。
 */
async function importRecord(view, page, mount) {
  const p = view.plugin;
  await mount?.flush();
  const picked = await pickJson();
  if (!picked) return false;
  let data;
  try { data = JSON.parse(picked.text); } catch (error) { throw Error(`「${picked.name}」不是 JSON：${error.message}`); }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error(`「${picked.name}」里不是一份记录`);
  const record = await PS.readRecord(p, page.key), keys = Object.keys(record.store);
  if (!keys.length) throw Error('页面还没存过东西，分不出该导入到哪：先在页面里点一下（比如切换一次语言），再导入。');
  if (keys.length > 1) throw Error(`页面存了 ${keys.length} 份数据（${keys.join('、')}），分不出该导入到哪一份。`);
  const ok = await confirmModal(p.app, {title: '导入练习记录', confirm: '导入',
    message: `用「${picked.name}」替换「${page.title}」现在的练习记录？\n现在的记录先备份到 ${PM.EXPORT_DIR}/。`});
  if (!ok) return false;
  const backup = await PS.saveExport(p, `${page.key}-导入前备份.json`, record.store[keys[0]]);
  const {exported, ...rest} = data;
  await PS.writeRecord(p, page, {store: {[keys[0]]: JSON.stringify(rest)}});
  new Notice(`已导入。原来的记录在 ${backup}`);
  return true;
}

async function renderPractice(view) {
  const p = view.plugin, generation = view.generation;
  const state = view.practiceState ||= {key: p.data.practiceKey || '', mobileDetail: false};
  const alive = () => !view.closed && view.generation === generation;
  // 先按上次停的那一页铺满，读盘回来再定：换页、刷新时工作台的左栏和页头不会闪出来一下。
  const root = view.contentEl;
  root.classList.toggle('is-pr-full', fullNow(p) && !!state.key);
  view._practiceActive = !!state.key;
  if (view._practiceActive) p.syncPracticeStatusBar?.(root.ownerDocument);
  const panel = view.panel(view.content, '练习', '', 'os-fill os-pr-panel');
  panel.head.hidden = true;
  const body = panel.body; body.classList.add('os-pr-body'); delete body.dataset.scroll;
  const list = el(body, 'nav', 'os-pr-list'); list.dataset.scroll = 'pr-list'; list.setAttribute('aria-label', '练习页');
  const detail = el(body, 'article', 'os-pr-detail');
  el(list, 'p', 'os-muted', '正在找练习页…');
  // 列表收不收：点过就按点的，没点过看列表放出来后屏幕还剩多宽。
  const frameWithList = () => {
    const cs = getComputedStyle(detail), pad = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight) || 0;
    return body.clientWidth - LIST_COL - pad;
  };
  const wideNow = () => p.data.practiceWide ?? frameWithList() < FRAME_MIN;
  let paintWide = () => body.classList.toggle('is-wide', wideNow());
  paintWide();
  const RO = body.ownerDocument?.defaultView?.ResizeObserver;
  const resize = RO ? new RO(() => { if (p.data.practiceWide == null) paintWide(); }) : null;
  resize?.observe(body);
  // 读盘之前就挂上：console-view 见到它就不在后台刷新里重画这一页（和自测当年的 quizCleanup 一样）。
  let mount = null, watching = null, stopLayout = null;
  const backNavigation = bindPracticeBack(view);
  // 换到别的页才收起铺满；在练习页里重画（换页、刷新）不收，免得闪。
  view.practiceCleanup = () => {
    backNavigation.destroy();
    stopLayout?.(); stopLayout = null;
    resize?.disconnect(); watching?.disconnect(); mount?.destroy(); mount = null;
    view.exitPracticeFull = view.togglePracticeFull = view.syncPracticeFoot = null;
    if (view.tab !== 'practice' || view.closed) {
      view._practiceActive = false;
      root.classList.remove('is-pr-full');
      p.syncPracticeStatusBar?.(root.ownerDocument);
    }
  };

  let data;
  try { data = await PS.loadPractice(p); }
  catch (error) { if (alive()) { view._practiceActive = false; root.classList.remove('is-pr-full'); p.syncPracticeStatusBar?.(root.ownerDocument); list.replaceChildren(); view.empty(list, '读不出练习页', error.message); } return; }
  if (!alive()) return;
  const {pages} = data;
  const courses = p.courseCatalog?.() || [];
  const groups = PM.practiceGroups(pages, courses);
  const catalog = new Map([...PM.PRACTICE_COURSES, ...courses].map(c => [c.id, c]));
  const courseTitle = page => catalog.get(page.course)?.title || page.project.replace(/^\d{6}\s*/, '') || '未归课';
  const week = (() => { const d = new Date(), day = (d.getDay() + 6) % 7, from = new Date(d.getFullYear(), d.getMonth(), d.getDate() - day); const k = x => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; return PM.daysBetween(data.days, k(from), k(d)); })();
  view.pageStatusEl.textContent = pages.length ? [`${pages.length} 个练习页`, week ? `本周答 ${week} 题` : ''].filter(Boolean).join(' · ') : '还没有练习页';
  if (state.key && !pages.some(x => x.key === state.key)) state.key = '';
  if (!state.key && pages.length) state.key = pages[0].key;
  body.classList.toggle('has-selection', state.mobileDetail);
  // 全部待添加时让课程占位保持可见，包括上次手动收起过列表的情况。
  if (!pages.length) {
    state.mobileDetail = false; body.classList.remove('has-selection');
    paintWide = () => body.classList.remove('is-wide'); paintWide();
  }

  // ---- 左栏：按课程分组，默认折叠；本次打开过的课程在换题组时保持展开 ----
  list.replaceChildren();
  const metas = new Map();
  if (!PS.roots(p).length) view.empty(list, '这台设备读不到练习页', '练习页放在库外的「项目/」文件夹，只能在桌面端打开。');
  const expanded = state.expandedCourses ||= new Set();
  for (const group of groups) {
    const {id} = group;
    const section = el(list, 'details', 'os-pr-course');
    section.dataset.course = id;
    section.open = expanded.has(id);
    section.classList.toggle('is-active', group.pages.some(page => page.key === state.key));
    const summary = el(section, 'summary', 'os-pr-group');
    el(summary, 'span', 'os-pr-group-arrow').setAttribute('aria-hidden', 'true');
    el(summary, 'span', 'os-pr-group-title', group.title);
    const count = el(summary, 'span', 'os-pr-group-count', group.pages.length ? String(group.pages.length) : '待添加');
    count.setAttribute('aria-label', group.pages.length ? `${group.pages.length} 个练习页` : '暂无练习');
    if (!group.pages.length) el(section, 'p', 'os-pr-placeholder', '暂无练习，题组发布后会显示在这里。');
    section.addEventListener('toggle', () => {
      if (!section.isConnected) return;
      if (section.open) expanded.add(id); else expanded.delete(id);
    });
    for (const page of group.pages) {
      const row = btn(section, '', () => choose(page.key), 'os-pr-entry');
      row.classList.toggle('is-active', page.key === state.key); row.setAttribute('aria-pressed', String(page.key === state.key));
      el(row, 'strong', '', page.title);
      metas.set(page.key, el(row, 'span', 'os-pr-entry-meta', PM.progressText(page.progress, {short: true}) || (page.report ? '' : '还没有进度')));
    }
  }

  async function choose(key) {
    if (key === state.key && !state.mobileDetail) { state.mobileDetail = true; body.classList.add('has-selection'); return; }
    state.key = key; state.mobileDetail = true; p.data.practiceKey = key;
    await Promise.resolve(p.save()).catch(e => new Notice(e.message));
    await view.refresh(true);
  }

  // ---- 右边：页头一行 + 屏幕（铺满时页头变成顶上那条细栏） ----
  const page = pages.find(x => x.key === state.key);
  if (!page) {
    view._practiceActive = false;
    root.classList.remove('is-pr-full');
    p.syncPracticeStatusBar?.(root.ownerDocument);
    view.empty(detail, '练习题组待添加', '课程入口已就绪，发布后的练习会自动归入对应课程。');
    return;
  }
  btn(detail, '← 全部练习', () => { state.mobileDetail = false; body.classList.remove('has-selection'); }, 'os-quiet os-pr-backlink');
  const head = el(detail, 'header', 'os-pr-head');
  const fused = !!p.hasFusedHome?.();
  // 融合单主页模式：左侧直接提供「← 首页」直返首页仪表盘；独立模式保留右侧「退出铺满」。
  const exit = btn(head, '', () => (fused ? view.goFusedHome() : setFull(false)), 'os-quiet os-pr-exit');
  exit.title = fused ? '返回首页仪表盘（Esc）' : '退出铺满（Esc）';
  exit.setAttribute('aria-label', fused ? '返回首页仪表盘' : '退出铺满');
  setIcon?.(el(exit, 'span', 'os-icon'), fused ? 'arrow-left' : 'minimize-2');
  el(exit, 'span', 'os-pr-exit-label', fused ? '首页' : '退出铺满');
  const titles = el(head, 'div', 'os-pr-titles');
  el(titles, 'p', 'os-pr-overline', [courseTitle(page), page.version].filter(Boolean).join(' · '));
  el(titles, 'h2', '', page.title);
  // 铺满时左栏不在：换页用这个下拉，按课程分组。
  const pick = el(titles, 'select', 'os-pr-switch'); pick.setAttribute('aria-label', '换一个练习页'); pick.title = '换一个练习页';
  for (const group of groups) {
    if (!group.pages.length) continue;
    const optgroup = el(pick, 'optgroup'); optgroup.label = group.title;
    for (const x of group.pages) el(optgroup, 'option', '', x.title).value = x.key;
  }
  pick.value = page.key;
  pick.addEventListener('change', () => { choose(pick.value).catch(error => new Notice(error.message)); });
  const stats = el(head, 'div', 'os-pr-stats');
  const paintStats = (report) => {
    stats.replaceChildren();
    const pr = PM.pageProgress(report);
    if (!pr) { const s = el(stats, 'span', 'os-pill is-quiet', '还没有进度'); s.title = NO_REPORT; return; }
    el(stats, 'span', 'os-pill is-quiet', `练过 ${pr.attempted}/${pr.total}`);
    if (pr.wrong) el(stats, 'span', 'os-pill is-warm', `错题 ${pr.wrong}`);
    const rated = ['solid', 'ok', 'learn'].filter(k => pr.levels[k]).map(k => `${PM.LEVEL_LABEL[k]} ${pr.levels[k]}`);
    if (rated.length) el(stats, 'span', 'os-pill is-quiet', rated.join(' · '));
    if (pr.last) el(stats, 'span', 'os-pr-last', `上次 ${md(pr.last)}`);
  };
  paintStats(page.report);
  const tools = el(head, 'div', 'os-pr-tools');
  const tool = (icon, label, fn) => { const b = btn(tools, '', fn, 'os-quiet os-pr-tool'); b.title = label; b.setAttribute('aria-label', label); const mark = el(b, 'span', 'os-icon'); setIcon?.(mark, icon); return b; };
  const fill = tool('maximize-2', '铺满', () => setFull(true)); fill.classList.add('is-fill');
  const wide = tool('panel-left-close', '收起列表', async () => { p.data.practiceWide = !wideNow(); paintWide(); await p.save(); }); wide.classList.add('is-wide');
  paintWide = () => {
    const on = wideNow();
    body.classList.toggle('is-wide', on);
    wide.title = on ? '展开列表' : '收起列表'; wide.setAttribute('aria-label', wide.title);
    const icon = wide.querySelector('.os-icon'); icon.replaceChildren(); setIcon?.(icon, on ? 'panel-left-open' : 'panel-left-close');
  };
  paintWide();
  tool('upload', '导入浏览器里导出的记录', async () => { if (await importRecord(view, page, mount)) remount(); });
  tool('rotate-ccw', '重新载入页面', async () => { await mount?.flush(); remount(); });
  tool('folder-open', '在文件夹中显示', () => require('electron').shell.showItemInFolder(page.abs));

  const screen = el(detail, 'div', 'os-pr-frame');
  const onRecord = record => {
    paintStats(record.report);
    const meta = metas.get(page.key);
    if (meta) meta.textContent = PM.progressText(PM.pageProgress(record.report), {short: true});
  };
  const remount = () => { mount?.destroy(); screen.replaceChildren(); screen.classList.remove('is-ready'); mount = mountPage(view, screen, page, {onRecord, onEscape: () => view.exitPracticeFull?.()}); };
  // 工作台被拖进弹出窗口：iframe 跟过去会重新载入，消息改发到新窗口，原来那个监听收不到了。换了窗口就重新装一遍。
  let mountedDoc = screen.ownerDocument;
  const layoutRef = p.app.workspace.on('layout-change', () => {
    if (screen.isConnected && screen.ownerDocument !== mountedDoc) { mountedDoc = screen.ownerDocument; remount(); }
  });
  stopLayout = () => p.app.workspace.offref(layoutRef);

  // ---- 铺满：只换样式，iframe 不动（页面里猜到一半、翻到哪都还在） ----
  // Obsidian 的状态栏浮在窗口右下角：量它压着工作台多高，屏幕底下让出这么高（同 reading-rail 的 clearFooter）。
  // 工作台不在窗口右下角（比如分屏在左边）时压不着，就不让。
  const clearStatus = () => {
    const bar = root.ownerDocument.querySelector('.status-bar');
    const b = bar?.getBoundingClientRect(), r = root.getBoundingClientRect();
    let h = 0;
    if (b?.height && b.left < r.right && b.right > r.left && b.top < r.bottom && b.bottom > r.top) h = r.bottom - b.top;
    detail.style.setProperty('--pr-foot', `${Math.round(Math.max(0, h))}px`);
  };
  view.syncPracticeFoot = clearStatus;
  view._practiceActive = true;
  const paintFull = () => {
    const on = fullNow(p);
    root.classList.toggle('is-pr-full', on);
    backNavigation.paint();
    fill.setAttribute('aria-pressed', String(on));
    p.syncPracticeStatusBar?.(root.ownerDocument);
    clearStatus();
  };
  async function setFull(on) {
    const fromExit = root.ownerDocument.activeElement === exit;
    p.data.practiceFull = on;
    paintFull();
    // 从细栏的按钮退出时焦点交给「铺满」按钮，键盘用户不会落在藏起来的按钮上。
    if (!on && fromExit) fill.focus();
    await p.save();
  }
  view.exitPracticeFull = () => {
    if (p.hasFusedHome?.()) { Promise.resolve(view.goFusedHome()).catch(error => new Notice(error.message)); return true; }
    if (!root.classList.contains('is-pr-full')) return false;
    setFull(false).catch(error => new Notice(error.message));
    return true;
  };
  view.togglePracticeFull = () => (p.hasFusedHome?.() ? view.goFusedHome() : setFull(!fullNow(p)));
  // 窗口变了、状态栏变宽了（专注计时开始走字）都重量一次。
  const RO2 = root.ownerDocument?.defaultView?.ResizeObserver;
  if (RO2) {
    watching = new RO2(clearStatus);
    watching.observe(root);
    const bar = root.ownerDocument.querySelector('.status-bar');
    if (bar) watching.observe(bar);
  }
  paintFull();
  remount();
}

module.exports = {renderPractice, mountPage, openHref, inVault};
