"use strict";
const {el, btn} = require('../shared/dom');
const {Notice, renderMath, finishRenderMath} = require('obsidian');
const VC = require('./visual-cards');

// 图文卡页（7.7.1）：默认随机两张，「换两张」再抽；左栏「全部图文卡」按课程列，一门课一叠，不写日期。
// 正面一张图一句话，点一下翻到背面。
// 7.7.3：两张卡正好铺满右侧；按课程看时一页两张，滚轮 / 方向键一下翻一页（不连续滚动），
// 翻页有滑入、居中页码和顶上的页码条，翻到头整组弹一下。
// 图是 agent 用 tools/visual-cards/svgkit.py 画的 SVG，按 vc-* 类名上色；这里把它读进来内联，
// 颜色跟着工作台的深浅主题走——当 <img> 放就只能是画死的那一套颜色。

const isAsset = file => file.path.startsWith(VC.ROOT) && /\.(svg|png|jpe?g|webp|gif)$/i.test(file.path);

// 只在卡组或它的图变了时重画；计时、任务这些后台刷新不碰翻面状态、抽到的两张和滚动位置。
function cardsRevision(view) {
  const files = (view.plugin.app.vault.getFiles?.() || []).filter(f => VC.isDeckFile(f) || isAsset(f));
  return JSON.stringify(files.map(f => [f.path, f.stat?.mtime, f.stat?.size]).sort((a, b) => a[0].localeCompare(b[0])));
}

/**
 * 把 SVG 文本变成可以内联的节点。卡图是库里的文件，按不可信内容处理：
 * 去掉脚本、事件属性、外链和 <style>（内联后的 <style> 是全局的，会染到整个 Obsidian）。
 */
function inlineSvg(text) {
  const doc = new DOMParser().parseFromString(String(text || ''), 'image/svg+xml');
  const svg = doc.documentElement;
  if (!svg || svg.nodeName.toLowerCase() !== 'svg' || doc.getElementsByTagName('parsererror').length) return null;
  for (const n of [...svg.querySelectorAll('script,style,foreignObject,iframe,image,a,metadata')]) n.remove();
  for (const n of [svg, ...svg.querySelectorAll('*')]) {
    for (const a of [...n.attributes]) {
      if (/^on/i.test(a.name) || (/(^|:)href$/i.test(a.name) && !a.value.startsWith('#'))) n.removeAttribute(a.name);
    }
  }
  svg.removeAttribute('width'); svg.removeAttribute('height');
  svg.setAttribute('role', 'img');
  return document.importNode(svg, true);
}

// 正面那句话和背面段落：**粗体**、$公式$，其余是纯文字。
function inline(root, text) {
  let at = 0, math = false;
  for (const m of String(text).matchAll(/\$([^$\n]+?)\$|\*\*(.+?)\*\*/g)) {
    if (m.index > at) root.append(text.slice(at, m.index));
    if (m[1] != null) {
      let node = null;
      try { node = renderMath?.(m[1], false); } catch { node = null; }
      if (node) { root.append(node); math = true; } else el(root, 'span', 'os-vc-math', m[1]);
    } else el(root, 'strong', '', m[2]);
    at = m.index + m[0].length;
  }
  root.append(String(text).slice(at));
  return math;
}

async function renderVisualCards(view) {
  const p = view.plugin, app = p.app, generation = view.generation;
  // course 为空是「随机两张」。draw 是这一轮抽到的两张卡的 key，不存盘：每次打开工作台换一组。
  // pages：每门课看到第几页（从 0 起），只在这次打开工作台里记着。
  const state = view.cardState ||= {course: p.data.cardCourse || '', draw: [], flipped: new Set(), mobileDetail: false, pages: {}};
  state.pages ||= {};
  const alive = () => !view.closed && view.generation === generation;
  const svgCache = p.cardSvgCache ||= new Map();
  const panel = view.panel(view.content, '图文卡', '', 'os-fill os-vc-panel');
  panel.head.hidden = true;
  panel.body.classList.add('os-vc-body');
  const list = el(panel.body, 'nav', 'os-vc-list'); list.dataset.scroll = 'vc-list'; list.setAttribute('aria-label', '图文卡');
  const detail = el(panel.body, 'article', 'os-vc-detail os-vc'); detail.dataset.scroll = 'vc-detail'; detail.tabIndex = 0;
  el(list, 'p', 'os-muted', '正在读取图文卡…');
  const action = (root, label, fn, cls = '') => btn(root, label, fn, `os-button ${cls}`, e => new Notice(e.message));
  // 7.7.0 的 cardDeck（上次看的那组）没用了，顺手清掉。
  const remember = () => { p.data.cardCourse = state.course; delete p.data.cardDeck; Promise.resolve(p.save()).catch(e => new Notice(e.message)); };

  async function figure(host, deck, card) {
    const image = card.image;
    const file = image.wiki ? app.metadataCache.getFirstLinkpathDest?.(image.ref, deck.path)
      : app.vault.getAbstractFileByPath(VC.imagePath(deck.path, image));
    if (!file || !file.extension) { el(host, 'p', 'os-vc-missing', `找不到图：${image.ref}`); return; }
    if (file.extension.toLowerCase() !== 'svg') {
      const img = el(host, 'img'); img.src = app.vault.getResourcePath(file); img.alt = image.alt || card.title; return;
    }
    const stamp = `${file.stat?.mtime}:${file.stat?.size}`;
    let hit = svgCache.get(file.path);
    if (!hit || hit.stamp !== stamp) { hit = {stamp, text: await app.vault.cachedRead(file)}; svgCache.set(file.path, hit); }
    const node = inlineSvg(hit.text);
    if (!node) { el(host, 'p', 'os-vc-missing', `图读不了：${file.name}`); return; }
    node.setAttribute('aria-label', image.alt || card.line || card.title);
    host.append(node);
  }

  async function openSource(deck, link) {
    const [target, heading] = link.target.split('#');
    const file = app.metadataCache.getFirstLinkpathDest?.(target, deck.path);
    if (!file) throw Error(`找不到出处：${link.target}`);
    await p.open(file.path);
    if (heading) await app.workspace.openLinkText(`${file.path}#${heading}`, '', false);
  }

  const link = (root, label, fn, cls = 'os-vc-src-link') => {
    const a = el(root, 'a', cls, label); a.href = '#';
    a.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); Promise.resolve(fn()).catch(err => new Notice(err.message)); });
    return a;
  };

  /** 参考一行：「参考：」+ 文字；[文字](https://…) 做成外链，在浏览器里打开。 */
  function refLine(root, text) {
    el(root, 'span', 'os-vc-ref-label', '参考：');
    let at = 0, math = false;
    for (const m of text.matchAll(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g)) {
      if (m.index > at) math = inline(root, text.slice(at, m.index)) || math;
      const a = el(root, 'a', 'os-vc-src-link external-link', m[1]);
      a.href = m[2]; a.target = '_blank'; a.rel = 'noopener';
      a.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); window.open(m[2], '_blank'); });
      at = m.index + m[0].length;
    }
    return inline(root, text.slice(at)) || math;
  }

  /** meta：卡角上的小字。随机两张写课程名，按课程看时写编号。 */
  function renderCard(grid, card, meta) {
    const deck = card.deck, flipped = state.flipped.has(card.key);
    const node = el(grid, 'article', `os-vc-card${flipped ? ' is-flipped' : ''}`);
    node.tabIndex = 0; node.dataset.key = card.key;
    const label = on => node.setAttribute('aria-label', `${card.title}，${on ? '背面' : '正面'}。回车翻面`);
    label(flipped);
    const flip = () => {
      const on = !state.flipped.has(card.key);
      if (on) state.flipped.add(card.key); else state.flipped.delete(card.key);
      node.classList.toggle('is-flipped', on); label(on);
    };
    node.addEventListener('click', e => { if (!e.target.closest('button,a')) flip(); });
    node.addEventListener('keydown', e => { if (e.target === node && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); flip(); } });
    const tag = () => {
      const t = el(null, 'div', 'os-vc-tag');
      if (meta.no) el(t, 'span', 'os-vc-no', meta.no);
      el(t, 'span', 'os-vc-title', card.title);
      if (meta.course) el(t, 'span', 'os-vc-course-tag', meta.course);
      if (card.problems.length) { const w = el(t, 'span', 'os-vc-warn', '待补'); w.title = card.problems.join('、'); }
      return t;
    };
    let math = false;
    const front = el(node, 'div', 'os-vc-front'); front.append(tag());
    const fig = el(front, 'div', 'os-vc-fig');
    if (card.image) figure(fig, deck, card).catch(e => el(fig, 'p', 'os-vc-missing', e.message));
    else el(fig, 'p', 'os-vc-missing', '这张卡还没有图');
    math = inline(el(front, 'p', 'os-vc-line'), card.line || '（还没写一句话）') || math;
    const back = el(node, 'div', 'os-vc-back'); back.append(tag());
    math = inline(el(back, 'p', 'os-vc-line is-small'), card.line) || math;
    for (const para of card.back) math = inline(el(back, 'p', 'os-vc-why'), para) || math;
    for (const ref of card.refs || []) math = refLine(el(back, 'p', 'os-vc-ref'), ref) || math;
    const foot = el(back, 'p', 'os-vc-src');
    if (card.source) { foot.append('出处：'); link(foot, card.source.label, () => openSource(deck, card.source)); }
    else if (card.sourceText) foot.append(`出处：${card.sourceText}`);
    link(foot, '编辑', () => app.workspace.openLinkText(deck.path, '', 'tab'), 'os-vc-src-link os-vc-edit');
    return math;
  }

  // 一页两张。paging 是当前这门课的翻页状态，draw() 里填，滚轮和按键读它。
  const PAGE = 2;
  let paging = null;

  /** 居中闪一下的页码（或「已是最后一页」），提示这一下确实翻过去了。 */
  function hud(text) {
    for (const old of detail.querySelectorAll('.os-vc-hud')) old.remove();
    const h = el(detail, 'div', 'os-vc-hud', text); h.setAttribute('aria-live', 'polite');
    h.addEventListener('animationend', () => h.remove());
  }

  function turnTo(index, dir) {
    if (!paging) return;
    if (index < 0 || index >= paging.pages) {
      const grid = detail.querySelector('.os-vc-grid');
      if (grid) { grid.classList.remove('is-edge-top', 'is-edge-bottom'); void grid.offsetWidth; grid.classList.add(dir < 0 ? 'is-edge-top' : 'is-edge-bottom'); }
      hud(dir < 0 ? '已是第一页' : '已是最后一页');
      return;
    }
    if (index === paging.page) return;
    state.pages[paging.code] = index;
    state.enter = dir > 0 ? 'next' : 'prev';
    draw();
    hud(`${index + 1} / ${paging.pages}`);
  }
  const turn = dir => paging && turnTo(paging.page + dir, dir);

  // 滚轮：攒够一格才翻，翻完到滚轮停下来之前不再翻——触控板的惯性滚动不会一口气翻好几页。
  // 背面字多时在卡里自己滚，滚到头再翻页。
  let wheelAcc = 0, wheelCool = false, wheelTimer = 0;
  const coolDown = ms => { clearTimeout(wheelTimer); wheelTimer = setTimeout(() => { wheelCool = false; wheelAcc = 0; }, ms); };
  detail.addEventListener('wheel', e => {
    if (!paging || e.ctrlKey) return;
    const dy = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
    const inner = e.target.closest?.('.os-vc-back');
    if (inner && inner.scrollHeight > inner.clientHeight + 1) {
      const top = inner.scrollTop <= 0, bottom = inner.scrollTop + inner.clientHeight >= inner.scrollHeight - 1;
      if ((dy < 0 && !top) || (dy > 0 && !bottom)) return;
    }
    e.preventDefault();
    if (wheelCool) { coolDown(180); return; }
    wheelAcc += e.deltaMode === 1 ? dy * 40 : dy;
    if (Math.abs(wheelAcc) < 40) return;
    const dir = wheelAcc > 0 ? 1 : -1;
    wheelAcc = 0; wheelCool = true; coolDown(420);
    turn(dir);
  }, {passive: false});
  detail.addEventListener('keydown', e => {
    if (!paging || e.altKey || e.ctrlKey || e.metaKey) return;
    const dir = {PageDown: 1, ArrowDown: 1, ArrowRight: 1, PageUp: -1, ArrowUp: -1, ArrowLeft: -1}[e.key];
    if (dir) { e.preventDefault(); turn(dir); }
    else if (e.key === 'Home') { e.preventDefault(); turnTo(0, -1); }
    else if (e.key === 'End') { e.preventDefault(); turnTo(paging.pages - 1, 1); }
  });

  let courses = [];
  function draw() {
    if (!alive()) return;
    const all = courses.flatMap(c => c.cards);
    if (state.course && !courses.some(c => c.code === state.course)) state.course = '';
    const course = courses.find(c => c.code === state.course);
    // 这一轮抽到的卡都还在就不换（后台刷新、改了某张卡都不该换掉正在看的两张）；少了才重抽。
    const keys = new Set(all.map(c => c.key));
    if (state.draw.length < Math.min(2, all.length) || !state.draw.every(k => keys.has(k))) state.draw = VC.drawCards(all, 2, state.draw).map(c => c.key);
    view.pageStatusEl.textContent = all.length ? `${courses.length} 门课程 · ${all.length} 张卡` : '还没有图文卡';
    panel.body.classList.toggle('has-selection', state.mobileDetail);

    list.replaceChildren();
    const entry = (label, meta, active, fn, cls = '') => {
      const row = action(list, '', fn, `os-vc-entry ${cls}`);
      row.classList.toggle('is-active', active); row.setAttribute('aria-pressed', String(active));
      el(row, 'strong', '', label); el(row, 'span', 'os-vc-entry-meta', meta);
      return row;
    };
    const go = code => () => { state.course = code; state.mobileDetail = true; remember(); detail.scrollTop = 0; draw(); };
    entry('随机两张', all.length ? `从 ${all.length} 张里抽` : '还没有卡', !course, go(''), 'is-random');
    el(list, 'h3', 'os-vc-group', '全部图文卡');
    for (const c of courses) entry(c.title, `${c.cards.length} 张`, c === course, go(c.code));
    if (!courses.length) view.empty(list, '还没有图文卡', `卡组写在「${VC.ROOT}<代码 课名>/」下，写法见插件开发目录的 docs/图文卡规范.md。`);

    detail.replaceChildren();
    detail.classList.toggle('is-random', !course);
    paging = null;
    if (!all.length) { view.empty(detail, '还没有图文卡', '让 agent 从课堂笔记里提炼几张：一张图、一句话。'); return; }
    action(detail, '← 全部图文卡', () => { state.mobileDetail = false; panel.body.classList.remove('has-selection'); }, 'os-quiet os-vc-backlink');
    const head = el(detail, 'header', 'os-vc-head');
    const titles = el(head, 'div');
    if (course) {
      const pages = Math.max(1, Math.ceil(course.cards.length / PAGE));
      const page = Math.min(Math.max(0, state.pages[course.code] || 0), pages - 1);
      state.pages[course.code] = page;
      paging = {code: course.code, page, pages};
    }
    el(titles, 'p', 'os-vc-overline', course ? `全部图文卡 · ${course.cards.length} 张` : `从 ${all.length} 张里随机抽`);
    el(titles, 'h2', '', course ? course.title : '随机两张');
    const tools = el(head, 'div', 'os-vc-tools');
    if (!course) action(tools, '换两张', () => {
      for (const k of state.draw) state.flipped.delete(k);
      state.draw = VC.drawCards(all, 2, state.draw).map(c => c.key);
      draw();
    }, 'os-primary os-vc-shuffle');
    const quiz = !!p.data.cardQuiz;
    const qb = action(tools, quiz ? '显示文字' : '遮住文字自测', () => {
      p.data.cardQuiz = !p.data.cardQuiz; Promise.resolve(p.save()).catch(e => new Notice(e.message));
      detail.classList.toggle('is-quiz', p.data.cardQuiz); qb.textContent = p.data.cardQuiz ? '显示文字' : '遮住文字自测';
      qb.setAttribute('aria-pressed', String(!!p.data.cardQuiz));
    }, 'os-quiet');
    qb.setAttribute('aria-pressed', String(quiz)); qb.title = '只看图回想那句话；把鼠标移到字上可以偷看';
    if (paging) {
      const pager = el(tools, 'div', 'os-vc-pager');
      const prev = action(pager, '‹', () => turn(-1), 'os-quiet os-vc-prev'); prev.setAttribute('aria-label', '上一页'); prev.title = '上一页（滚轮向上、↑、PageUp）';
      el(pager, 'span', 'os-vc-pageno', `${paging.page + 1} / ${paging.pages}`);
      const next = action(pager, '›', () => turn(1), 'os-quiet os-vc-next'); next.setAttribute('aria-label', '下一页'); next.title = '下一页（滚轮向下、↓、PageDown）';
      prev.disabled = paging.page === 0; next.disabled = paging.page === paging.pages - 1;
    }
    if (course) action(tools, '全部翻回', () => {
      for (const c of course.cards) state.flipped.delete(c.key);
      for (const n of detail.querySelectorAll('.os-vc-card.is-flipped')) n.classList.remove('is-flipped');
    }, 'os-quiet');
    detail.classList.toggle('is-quiz', quiz);
    if (paging && paging.pages > 1) {
      const bar = el(detail, 'div', 'os-vc-pages'); bar.setAttribute('role', 'tablist'); bar.setAttribute('aria-label', '页码');
      for (let i = 0; i < paging.pages; i++) {
        const dot = el(bar, 'button', `os-vc-page-dot${i === paging.page ? ' is-active' : ''}`);
        dot.type = 'button'; dot.setAttribute('role', 'tab'); dot.setAttribute('aria-label', `第 ${i + 1} 页`); dot.setAttribute('aria-selected', String(i === paging.page));
        dot.addEventListener('click', () => turnTo(i, i > paging.page ? 1 : -1));
      }
    }
    const grid = el(detail, 'div', `os-vc-grid${state.enter ? ` is-enter-${state.enter}` : ''}`);
    state.enter = '';
    let math = false;
    if (course) {
      const from = paging.page * PAGE;
      course.cards.slice(from, from + PAGE).forEach((c, i) => { math = renderCard(grid, c, {no: String(from + i + 1).padStart(2, '0')}) || math; });
    }
    else for (const k of state.draw) { const c = all.find(x => x.key === k); math = renderCard(grid, c, {course: c.deck.course}) || math; }
    if (math) Promise.resolve(finishRenderMath?.()).catch(() => {});
  }

  try {
    const files = view.snapshot.files.filter(VC.isDeckFile);
    const decks = await Promise.all(files.map(async file => VC.parseDeck(await app.vault.cachedRead(file), {
      path: file.path, frontmatter: app.metadataCache?.getFileCache?.(file)?.frontmatter || {}, courses: p.courseCatalog?.() || [],
    })));
    if (!alive()) return;
    courses = VC.cardsByCourse(decks).filter(c => c.cards.length);
    draw();
  } catch (error) { if (alive()) { list.replaceChildren(); view.empty(list, '加载失败', error.message); } }
}

module.exports = {renderVisualCards, cardsRevision, inlineSvg};
