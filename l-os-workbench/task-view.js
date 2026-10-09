"use strict";
const {Notice, setIcon} = require('obsidian');
const {el, btn: domBtn} = require('../shared/dom');
const TM = require('./task-model');
const TT = require('./timetable-model');
const QA = require('../l-os-capture/core/quick-add');
const {TaskCard, plain} = require('./task-card');
const {dueState} = require('./due');
const {dayKey} = require('./console-model');
const {confirmModal, promptModal} = require('./confirm-modal');

/**
 * 行动页（行动模块重构方案 · 一到三）：左边列表栏、中间按日期分组的任务、右边任务卡。
 *
 * - 列表栏：今天 · 即将 · 全部 · 已完成；有待办的课（课程色圆点）；没完成的项目；底部「空项目」一组。不放数字。
 * - 项目头：选中一个项目时在列表上方，目标、下一步、截止原地改；自编教材登记过的只写一行链接。
 * - 任务行：两行，标题一行、药丸一行；左缘 3px 课程色。整行就是按钮，没有只能悬停才出现的东西。
 * - 快速添加：列表顶上一行，回车直接建，认出课程、日期、优先级（capture/core/quick-add），不弹窗。
 * - 完成：点圆圈打勾，这一行停 1.5 秒再走，其间再点一下撤回。
 * - 键盘：↑/↓ 选择，空格完成，Enter 开卡，T 排到今天或取消，Delete 删除，N 新建，/ 搜索，Esc 关卡。
 *
 * 数据从 view.snapshot.allTasks（capture 的 index.all）算，口径在 task-model.js。
 */

const btn = (parent, label, action, cls = '') =>
  domBtn(parent, label, action, `os-button ${cls}`, error => new Notice(error.message || String(error)));
const keyOf = t => t.id || `${t.path}:${t.index}`;
const md = d => `${Number(d.slice(5, 7))}/${Number(d.slice(8))}`;
const SMART = [['today', '今天'], ['upcoming', '即将'], ['all', '全部'], ['done', '已完成']];
const INBOX = '00 工作台/今日任务.md';
const REGISTRY = '04 创作/自编教材.md';
const WEEK = 7 * 86400000;
const COMPLETE_DELAY = 1500;

/** 优先级画成标题前的 `!` / `!!`：P1 紧急、P2 重要；没写级别的旧任务看表情符号。 */
function flagOf(task) {
  const level = task.priority_level;
  if (/^P[1-4]$/.test(level || '')) return level === 'P1' ? '!!' : level === 'P2' ? '!' : '';
  return task.priority >= 2 ? '!!' : task.priority === 1 ? '!' : '';
}

/**
 * 项目：02 项目/ 下 frontmatter 写 type: project 的笔记。状态「完成」「已完成」的不列（方案文档没有 frontmatter，也不列）。
 * empty：只有模板骨架、建了超过一周的——归进列表栏底部的「空项目」；刚建的空项目照常列。
 * registered：自编教材登记表链到了它——项目头只写一行「进度在自编教材 →」，不再画一遍。
 */
async function loadProjects(view) {
  const app = view.plugin.app, cache = app.metadataCache, vault = app.vault;
  const read = async f => { try { return await vault.cachedRead(f); } catch { return null; } };
  const registry = vault.getAbstractFileByPath?.(REGISTRY);
  const links = registry ? TM.registryLinks(await read(registry)) : new Set();
  const out = [];
  for (const f of view.snapshot?.files || []) {
    if (f.extension !== 'md' || !f.path.startsWith('02 项目/') || f.path === '02 项目/项目导航.md') continue;
    const fm = cache?.getFileCache?.(f)?.frontmatter || {};
    if (fm.type !== 'project' || TM.projectDone(fm.status)) continue;
    const old = (f.stat?.ctime || 0) < Date.now() - WEEK;
    const empty = old && (f.stat?.size || 0) < 2000 && TM.isEmptyProject(await read(f) ?? 'x');
    out.push({file: f, path: f.path, title: f.basename, fm, empty, registered: TM.registered(links, f.path)});
  }
  return out.sort((a, b) => a.title.localeCompare(b.title, 'zh-CN', {numeric: true}));
}

/** 课程、颜色、课程归属：今日页和行动页共用。颜色跟课表走，和「今天的课」同一套 is-c1…6。 */
function context(view, projects = []) {
  const p = view.plugin, catalog = p.courseCatalog?.() || [];
  const slots = view.snapshot?.timetable?.slots || [];
  const colors = TT.palette(slots.length ? slots : catalog.map(c => ({course: c})));
  const byId = new Map(catalog.map(c => [c.id, c]));
  const courseOf = t => p.courseIdFor?.(t) || TM.courseOf(t);
  return {
    today: dayKey(), catalog, byId, courseOf,
    colorOf: id => colors.get(id) || 0,
    shortOf: id => { const c = byId.get(id); return c ? QA.shortName(c.title) || c.title : id; },
    projects: projects.map(x => ({path: x.path, title: x.title})),
  };
}

/** 一行任务。onOpen(task) 开卡；onCheck(task, row) 完成 / 撤回。 */
function taskRow(view, parent, task, ctx, {onOpen, onCheck, selected = false} = {}) {
  const course = ctx.courseOf(task), color = course ? ctx.colorOf(course) : 0, key = keyOf(task);
  const row = el(parent, 'div', `os-trow${color ? ` is-c${color} has-course` : ''}${task.done ? ' is-done' : ''}${task.deleted ? ' is-deleted' : ''}${selected ? ' is-selected' : ''}`);
  row.dataset.key = key; row.tabIndex = -1; row.setAttribute('role', 'option'); row.setAttribute('aria-selected', String(selected));
  const title = plain(task.text);
  row.setAttribute('aria-label', title);
  if (view.completing?.has(key)) row.classList.add('is-completing');

  const check = el(row, 'button', 'os-trow-check'); check.type = 'button';
  check.setAttribute('aria-label', `${task.deleted ? '恢复' : task.done ? '重新打开' : '完成'}：${title}`);
  check.addEventListener('click', e => { e.stopPropagation(); onCheck?.(task, row); });

  const main = el(row, 'div', 'os-trow-main');
  const head = el(main, 'div', 'os-trow-title');
  const flag = flagOf(task);
  if (flag) { const f = el(head, 'span', 'os-trow-flag', flag); f.setAttribute('aria-label', flag === '!!' ? '紧急' : '重要'); }
  el(head, 'span', 'os-trow-text', title);

  const pills = el(main, 'div', 'os-trow-pills');
  if (course) el(pills, 'span', 'os-pill is-course', ctx.shortOf(course));
  if (task.due && !task.deleted) {
    const due = dueState(task.due);
    const pill = el(pills, 'span', `os-pill${!task.done && due && due.days <= 0 ? ' is-alert' : ''}`,
      task.done || !due ? `截止 ${md(task.due)}` : due.days === 0 ? '今天截止' : due.days < 0 ? `逾期 ${-due.days} 天` : due.days === 1 ? '明天截止' : `${md(task.due)} 截止`);
    pill.title = task.due + (task.due_at ? ` ${task.due_at.slice(11, 16)}` : '');
  }
  const carried = TM.todayState(task, ctx.today)?.carried;
  if (carried) el(pills, 'span', 'os-pill is-quiet', `顺延自 ${md(carried)}`);
  const project = task.project || (task.path.startsWith('02 项目/') ? task.path : '');
  if (project) el(pills, 'span', 'os-pill is-quiet', project.split('/').pop().replace(/\.md$/, ''));
  // 来源：今日任务是默认落点、课堂笔记已经由课程药丸说明，都不再写一遍；其余画成能点的药丸。
  const info = TM.planInfo(task);
  const pdf = info.path || view.plugin.study?.taskTarget?.(task.raw)?.path || '';
  const showSource = pdf || (task.path !== INBOX && task.path !== project && !(course && /\/课堂笔记\//.test(task.path)));
  if (showSource) {
    const label = pdf ? `${pdf.split('/').pop().replace(/\.pdf$/i, '')}${info.page ? ` · p.${info.page}` : ''}` : task.path.split('/').pop().replace(/\.md$/, '');
    const source = el(pills, 'button', 'os-pill is-source', label); source.type = 'button';
    source.title = `在原处打开：${pdf || task.path}`; source.setAttribute('aria-label', `在原处打开：${label}`);
    source.addEventListener('click', e => { e.stopPropagation(); view.plugin.openTask?.(task)?.catch?.(err => new Notice(err.message)); });
  }
  if (task.done && task.doneDate) el(pills, 'span', 'os-pill is-quiet', `完成于 ${md(task.doneDate)}`);
  if (!pills.childElementCount) pills.remove();

  row.addEventListener('click', () => onOpen?.(task));
  return row;
}

/**
 * 完成：点圆圈打勾，这一行停 1.5 秒再走，其间再点一下就撤回。系统要求减少动效时直接走。
 * 已完成的点一下是重新打开，已删除的是恢复——都不等。
 */
function toggleDone(view, task, row) {
  const capture = view.owner('l-os-capture'), key = keyOf(task);
  view.completing ||= new Map();
  const commit = async action => {
    view.completing.delete(key);
    await view.flushEdits();
    await capture.updateTask(task, action);
    if (view.actionState?.selected === key && action === 'done') view.actionState.selected = '';
    await view.refresh(true);
  };
  if (task.deleted) return commit('restore').catch(e => new Notice(e.message));
  if (task.done) return commit('reopen').catch(e => new Notice(e.message));
  if (view.completing.has(key)) {
    clearTimeout(view.completing.get(key)); view.completing.delete(key);
    for (const r of view.content.querySelectorAll(`.os-trow[data-key="${CSS.escape(key)}"]`)) r.classList.remove('is-completing');
    return;
  }
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
  if (reduce) return commit('done').catch(e => new Notice(e.message));
  row?.classList.add('is-completing');
  view.completing.set(key, setTimeout(() => commit('done').catch(e => new Notice(e.message)), COMPLETE_DELAY));
}

/** 从今日页或别处跳到行动页、打开这张卡。 */
async function openInActions(view, task) {
  const st = view.actionState ||= {list: view.plugin.data.actionList || 'all', selected: '', query: '', search: false, skip: []};
  st.selected = keyOf(task);
  // 这条不在当前列表里（比如在「已完成」里点了今日页的待办）就回到「全部」。
  if (st.list === 'done' || st.list.startsWith('project:') || st.list.startsWith('course:')) st.list = 'all';
  if (view.tab === 'tasks') { await view.refresh(true); return; }
  await view.setTab('tasks');
}

/** 今日页「下一步行动」里的行：和行动页同一种行，点一行跳到行动页、打开那张卡。 */
function renderTodayRows(view, parent, tasks) {
  const ctx = context(view);
  for (const task of tasks) taskRow(view, parent, task, ctx, {
    onOpen: t => openInActions(view, t).catch(e => new Notice(e.message)),
    onCheck: (t, row) => toggleDone(view, t, row),
  });
}

function listLabel(list, ctx, projects) {
  const smart = SMART.find(([id]) => id === list);
  if (smart) return smart[1];
  if (list.startsWith('course:')) return ctx.byId.get(list.slice(7))?.title || list.slice(7);
  if (list.startsWith('project:')) return projects.find(x => x.path === list.slice(8))?.title || '项目';
  return '全部';
}

/**
 * 项目头：目标、下一步、截止原地改（失焦即存，走 capture 的 patchProject，别处改过就不覆盖）；「打开项目笔记 ↗」。
 * 自编教材登记过的项目只写一行「进度在自编教材 →」。改名、新建、归档、删除收在「···」里，确认走玻璃弹窗。
 */
function renderProjectHead(view, parent, project, {choose, tasks}) {
  const p = view.plugin, capture = view.owner('l-os-capture'), app = p.app;
  const head = el(parent, 'section', 'os-project-head');
  const top = el(head, 'div', 'os-project-head-top');
  const status = String(project.fm.status || '').trim();
  if (status && status !== '进行中') el(top, 'span', 'os-pill is-warm', status);
  if (project.empty) el(top, 'span', 'os-pill is-quiet', '只有模板');
  if (project.registered) {
    const line = el(top, 'span', 'os-project-own', '这是一本自编教材的编写项目。');
    btn(line, '进度在自编教材 →', () => view.setTab('ownbooks'), 'os-quiet');
  }
  const actions = el(top, 'div', 'os-project-head-actions');
  btn(actions, '打开项目笔记 ↗', () => p.open(project.path), 'os-quiet');
  const menu = el(head, 'div', 'os-project-menu'); menu.hidden = true;
  const more = btn(actions, '···', () => { menu.hidden = !menu.hidden; more.setAttribute('aria-expanded', String(!menu.hidden)); }, 'os-quiet os-project-more');
  more.setAttribute('aria-label', '项目操作'); more.setAttribute('aria-expanded', 'false');
  // 点了菜单里的任何一项就收起菜单（捕获阶段：btn() 会拦住冒泡）。
  menu.addEventListener('click', () => { menu.hidden = true; more.setAttribute('aria-expanded', 'false'); }, true);
  btn(menu, '改名', async () => {
    const name = await promptModal(app, {title: '项目改名', label: '项目名称', value: project.title, confirm: '改名'});
    if (!name || name === project.title) return;
    const file = await capture.renameProject(project.file, name);
    await choose(`project:${file?.path || project.path}`);
  }, 'os-quiet');
  btn(menu, '新建项目', () => newProject(view, choose), 'os-quiet');
  btn(menu, '归档', async () => {
    if (!await confirmModal(app, {title: `归档「${project.title}」？`, message: '挪到 07 归档/项目/，不进回收站；要用时从那里拿回来。', confirm: '归档'})) return;
    await p.archiveProjects([project.file]); await choose('all');
  }, 'os-quiet');
  btn(menu, '删除项目', async () => {
    const n = tasks.filter(t => !t.deleted && TM.inProject(t, project.path)).length;
    if (!await confirmModal(app, {title: `删除「${project.title}」？`, message: `项目笔记${n ? `和写在里面的 ${n} 条任务` : ''}移进 Obsidian 回收站，可以从那里恢复。`, confirm: '删除', danger: true})) return;
    await capture.deleteProject(project.file); await choose('all');
  }, 'os-quiet os-danger');
  if (project.registered) return;

  const fields = el(head, 'div', 'os-card-block os-project-fields');
  const saved = {goal: String(project.fm.goal ?? ''), next: String(project.fm.next ?? ''), due: String(project.fm.due ?? '')};
  const inputs = {};
  const note = el(head, 'p', 'os-card-status'); note.setAttribute('role', 'status');
  const save = async () => {
    const next = Object.fromEntries(Object.entries(inputs).map(([k, e]) => [k, e.value]));
    if (JSON.stringify(next) === JSON.stringify(saved)) return;
    note.textContent = '保存中…';
    try { await capture.patchProject(project.file, saved, next); Object.assign(saved, next); note.textContent = '已保存'; }
    catch (error) { note.textContent = '未保存：' + error.message; }
  };
  for (const [key, label, type] of [['goal', '目标', 'text'], ['next', '下一步', 'text'], ['due', '截止', 'date']]) {
    const row = el(fields, 'label', 'os-card-row');
    el(row, 'span', 'os-card-label', label);
    const input = el(row, 'input', 'os-input'); input.type = type; input.value = saved[key];
    input.setAttribute('aria-label', `项目${label}`); if (type === 'text') input.placeholder = key === 'goal' ? '这个项目要做成什么' : '下一个能动手的动作';
    input.addEventListener('change', () => save());
    input.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); input.blur(); } });
    inputs[key] = input;
  }
}

async function newProject(view, choose) {
  const name = await promptModal(view.plugin.app, {title: '新建项目', label: '项目名称', value: '', confirm: '新建'});
  if (!name) return;
  const file = await view.owner('l-os-capture').createProject(name);
  await choose(`project:${file.path}`);
}

/** 行动页。 */
async function renderActions(view) {
  const p = view.plugin, capture = view.owner('l-os-capture'), generation = view.generation;
  const st = view.actionState ||= {list: p.data.actionList || 'all', selected: '', query: '', search: false, skip: []};
  const tasks = view.snapshot.allTasks || [];
  const projects = await loadProjects(view);
  if (view.generation !== generation || view.closed) return;
  const ctx = context(view, projects);
  const live = projects.filter(x => !x.empty), empties = projects.filter(x => x.empty);
  // 旧的 tab id `projects` 落到列表栏里的第一个项目。
  if (view.pendingProjects) { view.pendingProjects = false; st.list = live[0] ? `project:${live[0].path}` : 'all'; }
  if (st.list.startsWith('project:') && !projects.some(x => x.path === st.list.slice(8))) st.list = 'all';
  if (!SMART.some(([id]) => id === st.list) && !/^(course|project):/.test(st.list)) st.list = 'all';
  const courses = TM.courseLists(tasks, ctx.catalog, ctx.courseOf);

  const panel = view.panel(view.content, '行动', '', 'os-fill os-actions-panel');
  panel.head.hidden = true;
  const body = panel.body; body.classList.add('os-actions'); delete body.dataset.scroll; body.tabIndex = -1;

  const choose = async list => {
    await view.flushEdits();
    st.list = list; st.selected = ''; p.data.actionList = list;
    await p.save?.(); await view.refresh(true);
  };

  // ---- 列表栏 ----
  const nav = el(body, 'nav', 'os-action-lists'); nav.setAttribute('aria-label', '任务列表');
  const item = (parent, list, label, cls = '') => {
    const b = btn(parent, '', () => choose(list), `os-action-list${st.list === list ? ' is-active' : ''} ${cls}`);
    b.setAttribute('aria-current', st.list === list ? 'true' : 'false');
    if (cls.includes('is-c')) el(b, 'span', 'os-dot');
    el(b, 'span', 'os-action-list-label', label);
    return b;
  };
  for (const [id, label] of SMART) item(nav, id, label);
  if (courses.length) {
    el(nav, 'h3', 'os-action-lists-title', '课程');
    for (const c of courses) item(nav, `course:${c.id}`, c.title, `is-c${ctx.colorOf(c.id) || 1}`);
  }
  el(nav, 'h3', 'os-action-lists-title', '项目');
  for (const x of live) item(nav, `project:${x.path}`, x.title, 'is-project');
  btn(nav, '＋ 新建项目', () => newProject(view, choose), 'os-quiet os-action-new-project');
  // 只有模板骨架、放了一周以上的项目：底部一组，一个「归档」把它们一起挪走。
  if (empties.length) {
    el(nav, 'h3', 'os-action-lists-title', '空项目');
    for (const x of empties) item(nav, `project:${x.path}`, x.title, 'is-project is-empty');
    btn(nav, `归档这 ${empties.length} 篇`, async () => {
      if (!await confirmModal(p.app, {title: `归档 ${empties.length} 个空项目？`, message: `${empties.map(x => x.title).join('、')}\n只有模板骨架。挪到 07 归档/项目/，不进回收站；要用时从那里拿回来。`, confirm: '归档'})) return;
      await p.archiveProjects(empties.map(x => x.file));
      if (empties.some(x => st.list === `project:${x.path}`)) st.list = 'all';
      await view.refresh(true);
    }, 'os-quiet os-action-archive');
  }

  // ---- 任务列表 ----
  const main = el(body, 'section', 'os-action-main');
  const bar = el(main, 'header', 'os-action-bar');
  const heading = el(bar, 'h2', 'os-action-title');
  if (st.list.startsWith('course:')) { heading.classList.add(`is-c${ctx.colorOf(st.list.slice(7)) || 1}`); el(heading, 'span', 'os-dot'); }
  el(heading, 'span', '', listLabel(st.list, ctx, projects));
  // 窄窗口里列表栏收起，换成这一个下拉。
  const picker = el(bar, 'select', 'os-input os-action-picker'); picker.setAttribute('aria-label', '切换任务列表');
  for (const [id, label] of SMART) el(picker, 'option', '', label).value = id;
  for (const [title, list] of [['课程', courses.map(c => [`course:${c.id}`, c.title])], ['项目', live.map(x => [`project:${x.path}`, x.title])], ['空项目', empties.map(x => [`project:${x.path}`, x.title])]]) {
    if (!list.length) continue;
    const group = el(picker, 'optgroup'); group.label = title;
    for (const [value, label] of list) el(group, 'option', '', label).value = value;
  }
  picker.value = st.list;
  picker.addEventListener('change', () => choose(picker.value).catch(e => new Notice(e.message)));
  const tools = el(bar, 'div', 'os-action-tools');
  const searchBox = el(tools, 'input', 'os-input os-action-search'); searchBox.type = 'search';
  searchBox.placeholder = '搜索任务'; searchBox.setAttribute('aria-label', '搜索任务'); searchBox.value = st.query;
  searchBox.hidden = !st.search && !st.query;
  const searchToggle = btn(tools, '', () => {
    st.search = searchBox.hidden; searchBox.hidden = !st.search;
    if (st.search) searchBox.focus(); else if (st.query) { st.query = ''; searchBox.value = ''; draw(); }
  }, 'os-quiet os-action-search-toggle');
  searchToggle.setAttribute('aria-label', '搜索任务（/）'); searchToggle.title = '搜索（/）';
  setIcon?.(el(searchToggle, 'span', 'os-icon'), 'search');
  let searchTimer;
  searchBox.addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(() => { st.query = searchBox.value; draw(); }, 100); });
  searchBox.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); st.query = ''; st.search = false; searchBox.value = ''; searchBox.hidden = true; draw(); body.focus(); } });

  const project = st.list.startsWith('project:') ? projects.find(x => x.path === st.list.slice(8)) : null;
  if (project) renderProjectHead(view, main, project, {choose, tasks});

  // ---- 快速添加 ----
  const quick = el(main, 'form', 'os-quick-add');
  const quickInput = el(quick, 'input', 'os-input os-quick-input'); quickInput.type = 'text';
  quickInput.placeholder = '＋ 添加任务'; quickInput.setAttribute('aria-label', '添加任务');
  quickInput.value = st.draft || '';
  const preview = el(quick, 'div', 'os-quick-preview'); preview.setAttribute('aria-live', 'polite');
  const parse = () => QA.parse(quickInput.value, {courses: ctx.catalog, today: ctx.today, skip: st.skip});
  const paintPreview = () => {
    preview.replaceChildren();
    const parsed = parse();
    for (const part of parsed.parts) {
      const label = part.kind === 'course' ? ctx.shortOf(part.value) : part.kind === 'due' ? `截止 ${md(part.value)}` : part.label;
      const chip = btn(preview, `${label} ×`, () => { st.skip = [...new Set([...st.skip, part.kind])]; paintPreview(); quickInput.focus(); },
        `os-pill ${part.kind === 'course' ? `is-course is-c${ctx.colorOf(part.value) || 1}` : part.kind === 'priority' ? 'is-warm' : ''}`);
      chip.setAttribute('aria-label', `不要把「${part.text}」识别成${part.kind === 'course' ? '课程' : part.kind === 'due' ? '截止日' : '优先级'}`);
    }
    preview.hidden = !parsed.parts.length;
  };
  quickInput.addEventListener('input', () => { if (!quickInput.value.trim()) st.skip = []; st.draft = quickInput.value; paintPreview(); });
  quick.addEventListener('submit', async e => {
    e.preventDefault();
    if (quickInput.disabled || !quickInput.value.trim()) return;
    const parsed = parse();
    if (!parsed.title) { new Notice('只认出了日期或课程，还差任务本身'); return; }
    // 在哪个列表里添加就带上那个列表。
    const value = {title: parsed.title, due: parsed.due, priority_level: parsed.priority_level || 'P3', course: parsed.course, scheduled: 'backlog'};
    if (st.list === 'today') value.scheduled = ctx.today;
    if (st.list.startsWith('course:') && !value.course) value.course = st.list.slice(7);
    if (st.list.startsWith('project:')) value.project = st.list.slice(8);
    quickInput.disabled = true;
    try {
      await view.flushEdits();
      await capture.createTask(value);
      st.draft = ''; st.skip = [];
      view.refocusQuick = true;
      await view.refresh(true);
    } catch (error) { new Notice(error.message); }
    finally { quickInput.disabled = false; }
  });
  paintPreview();

  const listEl = el(main, 'div', 'os-action-groups'); listEl.dataset.scroll = 'actions-list';
  listEl.setAttribute('role', 'listbox'); listEl.setAttribute('aria-label', '任务');

  // ---- 任务卡 ----
  const cardHost = el(body, 'aside', 'os-task-card-host');
  let card = null;
  const closeCard = async () => {
    if (card) { await card.flush().catch(() => {}); card.open = false; view.editors.delete(card); }
    card = null; st.selected = ''; cardHost.replaceChildren(); body.classList.remove('has-card');
    for (const r of listEl.querySelectorAll('.os-trow.is-selected')) { r.classList.remove('is-selected'); r.setAttribute('aria-selected', 'false'); }
  };
  const openCard = async (task, {focus = false} = {}) => {
    if (card) { await card.flush().catch(() => {}); card.open = false; view.editors.delete(card); }
    cardHost.replaceChildren();
    st.selected = keyOf(task);
    for (const r of listEl.querySelectorAll('.os-trow')) {
      const on = r.dataset.key === st.selected; r.classList.toggle('is-selected', on); r.setAttribute('aria-selected', String(on));
    }
    card = new TaskCard(view, cardHost, task, ctx, {
      onClose: () => view.closeTaskCard(),
      // 卡里存完一项：只重画这一行（标题、课程色、药丸），不刷新整页，卡里的焦点不丢。
      onChanged: t => {
        const old = listEl.querySelector(`.os-trow[data-key="${CSS.escape(keyOf(t))}"]`);
        if (!old) return;
        const fresh = taskRow(view, document.createElement('div'), t, ctx, rowOptions(t));
        fresh.tabIndex = old.tabIndex; old.replaceWith(fresh);
      },
    });
    view.editors.add(card);
    body.classList.add('has-card');
    if (focus) card.root.querySelector('.os-card-title')?.focus();
  };
  const focusRow = key => {
    const r = key && listEl.querySelector(`.os-trow[data-key="${CSS.escape(key)}"]`);
    if (!r) return;
    for (const x of listEl.querySelectorAll('.os-trow')) x.tabIndex = x === r ? 0 : -1;
    r.focus();
  };
  view.closeTaskCard = () => {
    if (!card) return false;
    const key = st.selected;
    st.focusKey = key; closeCard().then(() => focusRow(key)).catch(console.error);
    return true;
  };

  function rowOptions(task) {
    return {
      selected: keyOf(task) === st.selected,
      onOpen: t => openCard(t).catch(e => new Notice(e.message)),
      onCheck: (t, row) => toggleDone(view, t, row),
    };
  }
  function draw() {
    listEl.replaceChildren();
    const groups = TM.listGroups(tasks, st.list, {today: ctx.today, query: st.query, courseOf: ctx.courseOf});
    if (!groups.length) {
      const empty = el(listEl, 'div', 'os-action-empty');
      if (st.query) { el(empty, 'p', '', `没有和「${st.query}」对得上的任务`); btn(empty, '清除搜索', () => { st.query = ''; searchBox.value = ''; draw(); }, 'os-quiet'); }
      else if (st.list === 'today') { el(empty, 'p', '', '今天没有要交的'); el(empty, 'p', 'os-action-empty-hint', '作业从课堂笔记来：「作业」一节里的勾选框会自动进来。'); btn(empty, '看全部 →', () => choose('all'), 'os-quiet'); }
      else if (st.list === 'done') el(empty, 'p', '', '还没有完成的任务');
      else { el(empty, 'p', '', '这里没有待办'); el(empty, 'p', 'os-action-empty-hint', '在上面那一行写一句，回车就建好。'); }
      return;
    }
    for (const group of groups) {
      const section = el(listEl, 'section', `os-action-group is-${group.id === 'overdue' ? 'overdue' : 'plain'}`);
      const head = el(section, 'h3', 'os-action-group-head');
      if (group.weekday) {
        el(head, 'span', 'os-action-group-day', String(group.date));
        el(head, 'span', '', `${group.label === '今天' || group.label === '明天' ? group.label + ' · ' : ''}${group.weekday}`);
      } else el(head, 'span', '', group.label);
      for (const task of group.tasks) taskRow(view, section, task, ctx, rowOptions(task));
    }
    const rows = [...listEl.querySelectorAll('.os-trow')];
    const entry = rows.find(r => r.dataset.key === st.selected) || rows[0];
    if (entry) entry.tabIndex = 0;
  }
  draw();

  if (st.selected) {
    const task = tasks.find(t => keyOf(t) === st.selected);
    if (task) openCard(task).catch(console.error); else st.selected = '';
  }

  // ---- 键盘 ----
  // Esc 另外挂在 Obsidian 的按键作用域上（main.js）：它的全局按键处理比插件注册得早，
  // 挂在 document 上的监听收不到。这里的 Esc 是没有 app.scope 时的后备。
  body.addEventListener('keydown', e => {
    if (e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
    const target = e.target, typing = /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName);
    if (e.key === 'Escape') {
      // 卡里的字段、快速添加里按 Esc 也是关卡（改动先存下）；搜索框自己处理 Esc。
      if (card) { e.preventDefault(); view.closeTaskCard(); }
      return;
    }
    if (typing || target.closest('.os-task-card')) return;
    const rows = [...listEl.querySelectorAll('.os-trow')];
    const row = target.closest?.('.os-trow');
    const task = row && tasks.find(t => keyOf(t) === row.dataset.key);
    const move = step => {
      if (!rows.length) return;
      const at = row ? rows.indexOf(row) : -1;
      const next = rows[Math.max(0, Math.min(rows.length - 1, at < 0 ? 0 : at + step))];
      for (const r of rows) r.tabIndex = r === next ? 0 : -1;
      next.focus(); next.scrollIntoView?.({block: 'nearest'});
    };
    const run = fn => { e.preventDefault(); Promise.resolve(fn()).catch(err => new Notice(err.message)); };
    if (e.key === 'ArrowDown') return run(() => move(1));
    if (e.key === 'ArrowUp') return run(() => move(-1));
    if (e.key === 'n' || e.key === 'N') return run(() => quickInput.focus());
    if (e.key === '/') return run(() => { st.search = true; searchBox.hidden = false; searchBox.focus(); });
    if (!task) return;
    if (e.key === 'Enter') return run(() => openCard(task, {focus: true}));
    if (e.key === ' ') return run(() => toggleDone(view, task, row));
    if (e.key === 't' || e.key === 'T') return run(async () => {
      if (task.done || task.deleted) return;
      await capture.updateTask(task, task.scheduled === ctx.today ? 'unschedule' : 'today'); await view.refresh(true);
    });
    if (e.key === 'Delete' || e.key === 'Backspace') return run(async () => {
      if (task.deleted) return;
      if (keyOf(task) === st.selected) await closeCard();
      await capture.deleteTask(task); await view.refresh(true);
    });
  });

  // 键盘在列表里走的时候，保存触发的刷新会重画整页，焦点掉回 body：接回原来那一行。
  listEl.addEventListener('focusin', e => { const r = e.target.closest?.('.os-trow'); if (r) st.focusKey = r.dataset.key; });
  if (view.refocusQuick) { view.refocusQuick = false; quickInput.focus(); }
  else if (st.focusKey && !st.selected && (!document.activeElement || document.activeElement === document.body)) focusRow(st.focusKey);
  view.focusQuickAdd = () => quickInput.focus();
}

module.exports = {renderActions, renderTodayRows, taskRow, toggleDone, openInActions, context, loadProjects, flagOf, keyOf};
