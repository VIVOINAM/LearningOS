"use strict";
const {Notice} = require('obsidian');
const {el, btn: domBtn} = require('../shared/dom');
const {budget} = require('./budget');
const TM = require('./task-model');

/**
 * 任务卡（行动模块重构方案 · 二）：点一行，右侧出现这张卡，取代「补充详情」「完整编辑」两个弹窗。
 *
 * 保留 ActionEditor 的语义：改动原地自动保存；来源那一行被别处改过就不覆盖，草稿留着，
 * 卡里出一条「这条任务在别处改过」和「载入最新」——载入之后把草稿按新底子再存一次。
 *
 * 只显示有值的字段。重复、提醒、标签、完成标准、预计番茄数、单番茄时长收在「添加…」里，点了才出现。
 * view.flushEdits / refresh 靠 open / flush 两个成员：卡里有焦点或有没存的改动时，后台刷新不重画它。
 */

const btn = (parent, label, action, cls = '') =>
  domBtn(parent, label, action, `os-button ${cls}`, error => new Notice(error.message || String(error)));
const plain = text => String(text || '').replace(/(?:📅\s*|due::\s*)\d{4}-\d{2}-\d{2}/g, '').replace(/[⏫🔼🔺]/g, '').trim();
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const md = d => `${Number(d.slice(5, 7))}/${Number(d.slice(8))}`;
/** 下周一：今天是周一也往后推一周。 */
function nextMonday(today) {
  const [y, m, d] = today.split('-').map(Number), date = new Date(y, m - 1, d, 12);
  return TM.shift(today, ((8 - date.getDay()) % 7) || 7);
}

// 收在「添加…」里的字段：[键, 标签, 类型]。有值的一上来就显示。
const EXTRA = [
  ['priority_level', '优先级', 'priority'],
  ['repeat', '重复', 'select'],
  ['reminder_at', '提醒', 'datetime-local'],
  ['tags', '标签', 'text'],
  ['outcome', '完成标准', 'textarea'],
  ['estimated_pomodoros', '预计番茄数', 'number'],
  ['budget_unit_minutes', '单番茄时长（分钟）', 'number'],
];
const PRIORITY = [['P3', '普通'], ['P2', '! 重要'], ['P1', '!! 紧急'], ['P4', '低']];
const REPEAT = [['once', '不重复'], ['daily', '每天'], ['weekly', '每周'], ['custom', '每隔几天']];

class TaskCard {
  /**
   * ctx：today、catalog、projects（[{path, title}]）、courseOf、colorOf(courseId)。
   * onClose()：关卡；onChanged(task)：存完之后通知列表重画这一行。
   */
  constructor(view, host, task, ctx, {onClose, onChanged} = {}) {
    this.view = view; this.task = task; this.ctx = ctx; this.onClose = onClose; this.onChanged = onChanged;
    this.queue = Promise.resolve(); this.fields = {}; this.shown = new Set(); this.pending = false;
    this.root = el(host, 'section', 'os-task-card');
    this.root.setAttribute('aria-label', '任务卡');
    this.root.dataset.key = task.id || `${task.path}:${task.index}`;
    this.render();
  }

  /** 卡里有焦点，或有没存的改动：后台刷新先别重画。 */
  get open() {
    if (!this.root.isConnected) return false;
    return this.root.contains(document.activeElement) || this.dirty();
  }
  set open(value) { if (!value) this.closed = true; }
  dirty() { return !this.closed && JSON.stringify(this.values()) !== JSON.stringify(this.saved); }

  capture() { return this.view.owner('l-os-capture'); }

  render() {
    const task = this.task, root = this.root, ctx = this.ctx;
    root.replaceChildren(); this.fields = {};
    const course = ctx.courseOf(task);
    root.className = `os-task-card${course && ctx.colorOf(course) ? ` is-c${ctx.colorOf(course)}` : ''}`;

    const head = el(root, 'header', 'os-card-head');
    const where = el(head, 'p', 'os-card-where', task.deleted ? '已删除' : task.done ? `已完成${task.doneDate ? ` · ${md(task.doneDate)}` : ''}` : '任务');
    where.setAttribute('aria-hidden', 'true');
    const close = btn(head, '×', () => this.onClose?.(), 'os-quiet os-card-close');
    close.setAttribute('aria-label', '关闭任务卡'); close.title = '关闭（Esc）';

    const title = this.field('title', el(root, 'textarea', 'os-card-title'), plain(task.text));
    title.rows = 1; title.setAttribute('aria-label', '任务标题'); title.maxLength = 500;
    const grow = () => { title.style.height = 'auto'; title.style.height = `${title.scrollHeight}px`; };
    title.addEventListener('input', grow); globalThis.requestAnimationFrame?.(grow);
    title.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); title.blur(); } });

    this.status = el(root, 'p', 'os-card-status'); this.status.setAttribute('role', 'status');
    this.conflict = el(root, 'div', 'os-card-conflict'); this.conflict.hidden = true;

    // 时间：计划日（今天 / 明天 / 下周一 / 选日期 / 不排）、截止日（可带时刻）。
    const time = el(root, 'div', 'os-card-block');
    const planRow = el(time, 'div', 'os-card-row');
    el(planRow, 'span', 'os-card-label', '计划');
    const plan = el(planRow, 'div', 'os-card-choices');
    const scheduled = this.field('scheduled', el(plan, 'input', 'os-card-hidden'), DAY.test(task.scheduled || '') ? task.scheduled : 'backlog');
    scheduled.type = 'hidden';
    const choices = [['今天', ctx.today], ['明天', TM.shift(ctx.today, 1)], ['下周一', nextMonday(ctx.today)], ['不排', 'backlog']];
    const pick = el(plan, 'input', 'os-input os-card-date'); pick.type = 'date'; pick.setAttribute('aria-label', '选计划日期');
    const paintPlan = () => {
      const value = scheduled.value;
      for (const b of plan.querySelectorAll('.os-card-choice')) b.classList.toggle('is-active', b.dataset.value === value);
      pick.value = DAY.test(value) && !choices.some(([, v]) => v === value) ? value : '';
      pick.classList.toggle('is-active', !!pick.value);
    };
    for (const [label, value] of choices) {
      const b = btn(plan, label, () => { scheduled.value = value; paintPlan(); return this.flush(); }, 'os-card-choice');
      b.dataset.value = value; b.setAttribute('aria-pressed', 'false');
    }
    plan.append(pick);
    pick.addEventListener('change', () => { if (pick.value) { scheduled.value = pick.value; paintPlan(); this.flush().catch(() => {}); } });
    paintPlan();
    const carried = TM.todayState(task, ctx.today)?.carried;
    if (carried) el(time, 'p', 'os-card-note', `顺延自 ${md(carried)}：原来排在那天，还没做完。`);

    const dueRow = el(time, 'label', 'os-card-row');
    el(dueRow, 'span', 'os-card-label', '截止');
    const dueWrap = el(dueRow, 'span', 'os-card-inline');
    const due = this.field('due', el(dueWrap, 'input', 'os-input'), task.due || '');
    due.type = 'date'; due.setAttribute('aria-label', '截止日期');
    const at = /T(\d{2}:\d{2})/.exec(task.due_at || '')?.[1] || '';
    const clock = this.field('due_time', el(dueWrap, 'input', 'os-input os-card-time'), at);
    clock.type = 'time'; clock.setAttribute('aria-label', '截止时刻（可不填）');

    // 归属：课程（课表里的课）、项目。
    const own = el(root, 'div', 'os-card-block');
    const courseRow = el(own, 'label', 'os-card-row');
    el(courseRow, 'span', 'os-card-label', '课程');
    const courseSel = this.field('course', el(courseRow, 'select', 'os-input'), '');
    el(courseSel, 'option', '', '不属于哪门课').value = '';
    for (const c of ctx.catalog) el(courseSel, 'option', '', `${c.title}`).value = c.id;
    // 课程是推出来的（笔记路径、plan 注释……）就显示推出来的那门；只有改了才写成显式字段。
    courseSel.value = course || '';
    this.inferredCourse = course && !task.course ? course : '';
    courseSel.setAttribute('aria-label', '课程');
    const projectRow = el(own, 'label', 'os-card-row');
    el(projectRow, 'span', 'os-card-label', '项目');
    const projectSel = this.field('project', el(projectRow, 'select', 'os-input'), '');
    el(projectSel, 'option', '', '不属于哪个项目').value = '';
    const projects = [...ctx.projects];
    if (task.project && !projects.some(x => x.path === task.project)) projects.push({path: task.project, title: task.project.split('/').pop().replace(/\.md$/, '')});
    for (const x of projects) el(projectSel, 'option', '', x.title).value = x.path;
    projectSel.value = task.project || '';
    projectSel.setAttribute('aria-label', '项目');

    // 备注、子步骤。
    const notes = this.field('details', el(root, 'textarea', 'os-input os-card-notes'), task.details || '');
    notes.rows = 2; notes.placeholder = '备注'; notes.setAttribute('aria-label', '备注');
    this.renderChecklist(el(root, 'div', 'os-card-steps'));

    // 收起的字段：有值的直接显示，其余在「添加…」里。
    this.extras = el(root, 'div', 'os-card-block os-card-extras');
    for (const [key] of EXTRA) if (this.hasValue(key)) this.showExtra(key);
    this.addRow = el(root, 'div', 'os-card-add');
    this.paintAdd();

    // 来源、专注。
    const actions = el(root, 'div', 'os-card-actions');
    // 不走共用的 btn()：它在 finally 里把按钮重新点亮，会盖掉 paintFocus 的「专注中、按不动」。
    const start = el(actions, 'button', 'os-button os-primary os-card-start', '开始专注'); start.type = 'button';
    start.addEventListener('click', async event => {
      event.stopPropagation?.();
      if (start.disabled) return;
      start.disabled = true;
      try { await this.flush(); await this.view.plugin.startTaskFocus?.(this.task); }
      catch (error) { new Notice(error.message || String(error)); }
      finally { this.paintFocus(); }
    });
    this.startButton = start;
    const info = TM.planInfo(task), pdf = info.path || this.view.plugin.study?.taskTarget?.(task.raw)?.path || '';
    const source = btn(actions, '在原处打开', () => this.view.plugin.openTask?.(task), 'os-quiet os-card-source');
    source.title = pdf ? `${pdf}${info.page ? ` · 第 ${info.page} 页` : ''}` : task.path;
    el(actions, 'span', 'os-card-source-path', pdf ? pdf.split('/').pop() + (info.page ? ` · p.${info.page}` : '') : task.path.split('/').pop().replace(/\.md$/, ''));
    this.focusLine = el(root, 'p', 'os-card-focus');
    this.paintFocus();

    // 最底下单独一行：删除（可撤销）。
    const danger = el(root, 'div', 'os-card-danger');
    if (task.deleted) btn(danger, '恢复这条任务', async () => { await this.capture().updateTask(task, 'restore'); await this.view.refresh(true); }, 'os-quiet');
    else btn(danger, '删除任务', async () => {
      await this.flush().catch(() => {});
      this.closed = true;
      await this.capture().deleteTask(task);
      this.onClose?.();
    }, 'os-quiet os-danger os-card-delete');

    this.saved = this.values();
    this.setStatus('');
    if (task.deleted) for (const e of root.querySelectorAll('input,select,textarea')) e.disabled = true;
  }

  field(key, element, value) {
    element.value = value ?? '';
    this.fields[key] = element;
    element.dataset.field = key;
    element.addEventListener('input', () => this.setStatus('待保存'));
    element.addEventListener('change', () => this.flush().catch(() => {}));
    return element;
  }

  hasValue(key) {
    const v = this.task[key];
    if (key === 'repeat') return !!v && v !== 'once';
    if (key === 'priority_level') return !!v && v !== 'P3';
    if (key === 'budget_unit_minutes') return !!v && Number(v) !== 25;
    return v !== undefined && v !== null && v !== '' && v !== 0;
  }

  showExtra(key) {
    if (this.shown.has(key)) return this.fields[key];
    const [, label, type] = EXTRA.find(([k]) => k === key);
    this.shown.add(key);
    const row = el(this.extras, 'label', 'os-card-row');
    el(row, 'span', 'os-card-label', label);
    let input;
    if (type === 'priority') {
      input = this.field(key, el(row, 'select', 'os-input'), '');
      for (const [v, text] of PRIORITY) el(input, 'option', '', text).value = v;
      input.value = /^P[1-4]$/.test(this.task.priority_level || '') ? this.task.priority_level : 'P3';
    } else if (type === 'select') {
      input = this.field(key, el(row, 'select', 'os-input'), '');
      for (const [v, text] of REPEAT) el(input, 'option', '', text).value = v;
      input.value = this.task.repeat || 'once';
      const interval = this.field('repeat_interval', el(row, 'input', 'os-input os-card-number'), this.task.repeat_interval || 1);
      interval.type = 'number'; interval.min = '1'; interval.max = '365'; interval.setAttribute('aria-label', '间隔天数');
      const sync = () => { interval.hidden = input.value !== 'custom'; };
      input.addEventListener('change', sync); sync();
    } else if (type === 'textarea') {
      input = this.field(key, el(row, 'textarea', 'os-input'), this.task[key] || ''); input.rows = 2;
    } else {
      input = this.field(key, el(row, 'input', 'os-input'), key === 'reminder_at' ? String(this.task[key] || '').slice(0, 16) : this.task[key] ?? '');
      input.type = type;
      if (type === 'number') { input.min = '1'; input.max = key === 'estimated_pomodoros' ? '99' : '180'; input.classList.add('os-card-number'); }
      if (key === 'budget_unit_minutes' && !input.value) input.value = '25';
    }
    input.setAttribute('aria-label', label);
    return input;
  }

  paintAdd() {
    const missing = EXTRA.filter(([k]) => !this.shown.has(k));
    this.addRow.replaceChildren();
    this.addRow.hidden = !missing.length || this.task.deleted;
    if (!missing.length) return;
    const toggle = btn(this.addRow, '添加…', () => { list.hidden = !list.hidden; toggle.setAttribute('aria-expanded', String(!list.hidden)); }, 'os-quiet os-card-more');
    toggle.setAttribute('aria-expanded', 'false');
    const list = el(this.addRow, 'div', 'os-card-more-list'); list.hidden = true;
    for (const [key, label] of missing) btn(list, label, () => {
      const saved = this.values();
      const input = this.showExtra(key);
      // 刚加出来的空框不算改动：saved 跟着补上这一格，免得一点开就「待保存」。
      this.saved = {...this.saved, ...Object.fromEntries(Object.keys(this.values()).filter(k => !(k in saved)).map(k => [k, this.values()[k]]))};
      this.paintAdd(); input.focus();
    }, 'os-card-chip');
  }

  renderChecklist(host) {
    const task = this.task;
    host.replaceChildren();
    const items = task.checklist || [];
    const save = async next => {
      try { Object.assign(task, await this.capture().patchTask(task, {checklist: next})); this.setStatus('已保存'); this.onChanged?.(task); }
      catch (e) { this.fail(e); }
      this.renderChecklist(host);
    };
    for (const [i, item] of items.entries()) {
      const row = el(host, 'label', 'os-card-step');
      const check = el(row, 'input'); check.type = 'checkbox'; check.checked = !!item.done;
      check.setAttribute('aria-label', `子步骤完成：${item.text}`);
      el(row, 'span', '', item.text);
      check.onchange = () => save(items.map((x, j) => j === i ? {...x, done: check.checked} : x));
      const remove = btn(row, '×', () => save(items.filter((_, j) => j !== i)), 'os-quiet os-card-step-remove');
      remove.setAttribute('aria-label', `移除子步骤：${item.text}`);
    }
    if (task.deleted) return;
    const add = el(host, 'input', 'os-input os-card-step-new');
    add.placeholder = '＋ 子步骤'; add.setAttribute('aria-label', '添加子步骤');
    add.addEventListener('keydown', e => {
      if (e.key !== 'Enter' || e.isComposing || !add.value.trim()) return;
      e.preventDefault(); save([...items, {text: add.value.trim(), done: false}]).then(() => host.querySelector('.os-card-step-new')?.focus());
    });
  }

  values() { return Object.fromEntries(Object.entries(this.fields).map(([k, e]) => [k, e.value])); }

  /** 把改过的字段变成 patchTask 的 patch。 */
  patch(values) {
    const patch = {}, changed = k => values[k] !== this.saved[k];
    if (changed('title')) patch.title = values.title;
    if (changed('scheduled')) patch.scheduled = values.scheduled;
    if (changed('due') || changed('due_time')) {
      patch.due = values.due;
      patch.due_at = values.due && values.due_time ? `${values.due}T${values.due_time}` : '';
    }
    if (changed('course')) patch.course = values.course;
    if (changed('project')) patch.project = values.project;
    if (changed('details')) patch.details = values.details;
    if (changed('repeat') || changed('repeat_interval')) { patch.repeat = values.repeat; patch.repeat_interval = Math.max(1, Number(values.repeat_interval) || 1); }
    if (changed('reminder_at')) { patch.reminder_at = values.reminder_at; patch.reminder_sent = ''; }
    for (const k of ['tags', 'outcome', 'priority_level']) if (changed(k)) patch[k] = values[k];
    if (changed('estimated_pomodoros')) patch.estimated_pomodoros = values.estimated_pomodoros === '' ? null : Number(values.estimated_pomodoros);
    if (changed('budget_unit_minutes')) patch.budget_unit_minutes = Number(values.budget_unit_minutes) || 25;
    return patch;
  }

  flush() {
    const run = this.queue.then(async () => {
      if (this.closed && !this.dirty()) return;
      const values = this.values(), patch = this.patch(values);
      if (!Object.keys(patch).length) return;
      if (Object.hasOwn(patch, 'title') && !String(patch.title).trim()) { this.fields.title.value = this.saved.title; this.setStatus('标题不能为空'); return; }
      this.pending = true; this.setStatus('保存中…');
      try {
        Object.assign(this.task, await this.capture().patchTask(this.task, patch));
        this.saved = values; this.conflict.hidden = true;
        this.setStatus(JSON.stringify(this.values()) === JSON.stringify(values) ? '已保存' : '待保存');
        this.onChanged?.(this.task);
      } catch (e) { this.fail(e); throw e; } finally { this.pending = false; }
    });
    this.queue = run.catch(() => {});
    return run;
  }

  fail(error) {
    const message = error?.message || String(error);
    if (/其他视图修改|已移动、删除|重复 ID|请刷新/.test(message)) {
      this.setStatus('未保存');
      this.conflict.hidden = false; this.conflict.replaceChildren();
      el(this.conflict, 'span', '', '这条任务在别处改过，你的改动还留着。');
      btn(this.conflict, '载入最新', () => this.reload(), 'os-quiet');
    } else this.setStatus('未保存：' + message);
  }

  /** 读回来源那一行的最新版本，草稿不动，再按新底子存一次。 */
  async reload() {
    const all = await this.capture().index.all();
    const task = this.task;
    const current = all.find(t => task.id ? t.id === task.id : t.path === task.path && t.text === task.text);
    if (!current || current.deleted) { this.setStatus('这条任务已被删除或移走'); return; }
    Object.assign(this.task, current);
    this.conflict.hidden = true;
    await this.flush();
    if (!this.dirty()) this.setStatus('已载入最新版本');
  }

  setStatus(text) { if (this.status && this.status.textContent !== text) this.status.textContent = text; }

  /** 开始专注的按钮和「已专注 N 分钟」。每秒那一拍不碰它，只在开卡、开始之后画。 */
  paintFocus() {
    const p = this.view.plugin, task = this.task, timer = p.data?.timer || {};
    const running = !!task.id && timer.taskId === task.id && timer.status !== 'idle' && timer.phase === 'focus';
    const b = budget(task, p.data?.sessions || [], timer, p.timerCore || {});
    const minutes = Math.round(b.seconds / 60);
    this.focusLine.textContent = minutes > 0 ? `已专注 ${minutes} 分钟` : '';
    this.focusLine.hidden = !minutes;
    this.startButton.textContent = running ? (timer.status === 'paused' ? '专注已暂停' : '专注中') : '开始专注';
    this.startButton.disabled = running || !!task.deleted || !!task.done || !p.startTaskFocus;
  }
}

module.exports = {TaskCard, nextMonday, plain};
