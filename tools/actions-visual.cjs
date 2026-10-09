"use strict";
/**
 * 行动页的视觉与交互断言（行动模块重构方案 · 分期 2）。由 smoke-visual.cjs 在夹具建好之后调用。
 *
 * 替掉的是悬停动作条那一组：原来断言「动作默认收起、悬停才出现」，而那正是平板上笔点不出来的原因。
 * 现在断言任务卡：选中、原地保存、冲突提示、键盘、触控点击范围；密度闸门（同屏至少 9 行、行距不超过 70px）照留。
 */
const assert = require('node:assert/strict');
const path = require('node:path');
const legibility = require('./legibility.cjs');

module.exports = async function actionsVisual(page, out) {
  const day = await page.evaluate(() => previewModel.dayKey());
  const tomorrow = await page.evaluate(() => { const d = new Date(); d.setDate(d.getDate() + 1); return previewModel.dayKey(d.getTime()); });
  const settle = (ms = 80) => page.waitForTimeout(ms);
  await page.evaluate(() => { document.body.className = ''; v.actionState = null; v.plugin.data.actionList = 'all'; });
  await page.setViewportSize({width: 1600, height: 900});
  await page.evaluate(() => v.setTab('tasks')); await settle(160);

  // 一页三块：列表栏、分组列表；没选中时没有任务卡。旧的分段（行动清单 / 大项目）不再出现。
  assert.equal(await page.locator('.os-action-lists').isVisible(), true, '宽屏应显示列表栏');
  assert.deepEqual(await page.locator('.os-action-lists .os-action-list-label').evaluateAll(e => e.slice(0, 4).map(x => x.textContent)), ['今天', '即将', '全部', '已完成']);
  assert.equal(await page.locator('.os-sections').evaluate(e => e.hidden), true, '行动只剩一页，不画页内分段');
  assert.equal(await page.locator('.os-task-card').count(), 0);
  assert.ok(await page.locator('.os-action-group-head').count() >= 2, '全部列表应按日期分组');
  assert.equal(await page.locator('.os-row-actions, .os-task-row').count(), 0, '悬停动作条已退场');

  // 课程色：挂在课上的任务，左缘是课程色条，行里有课程药丸。
  const coloured = await page.locator('.os-trow.has-course').first().evaluate(r => ({
    edge: getComputedStyle(r).boxShadow, pill: r.querySelector('.os-pill.is-course')?.textContent || ''}));
  assert.match(coloured.edge, /inset/, '课程色条应画在行的左缘');
  assert.ok(coloured.pill, '挂课的任务要有课程药丸');

  // 触控：勾选圈的点击范围至少 32px；整行本身就是按钮，不靠悬停。
  const hit = await page.locator('.os-trow-check').first().evaluate(b => { const r = b.getBoundingClientRect(); return [r.width, r.height]; });
  assert.ok(hit[0] >= 32 && hit[1] >= 32, `勾选圈点击范围 ${hit} 不足 32px`);

  // 密度闸门：同屏至少 9 行，行距不超过 70px（6.1 起）。
  const density = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('.os-trow')];
    if (!rows.length) return {visible: 0, pitch: 0};
    const box = rows[0].closest('[data-scroll]').getBoundingClientRect();
    const visible = rows.filter(r => { const b = r.getBoundingClientRect(); return b.top >= box.top - 0.5 && b.bottom <= box.bottom + 0.5; }).length;
    // 只量同一组里相邻两行：跨组的那一段夹着吸顶的分组头。
    const pitches = rows.slice(1).map((r, i) => r.parentElement === rows[i].parentElement ? Math.round(r.getBoundingClientRect().top - rows[i].getBoundingClientRect().top) : 0).filter(n => n > 0).slice(0, 8);
    return {visible, pitch: Math.max(...pitches)};
  });
  console.log(`行动页密度：同屏 ${density.visible} 条，行距 ${density.pitch}px`);
  assert.ok(density.visible >= 9, `同屏可见任务行 ${density.visible} 条，不应少于 9`);
  assert.ok(density.pitch > 0 && density.pitch <= 70, `行距 ${density.pitch}px，应不超过 70`);
  const width = await page.locator('.os-action-group').first().evaluate(e => e.getBoundingClientRect().width);
  assert.ok(width <= 761, `行宽 ${width} 应不超过 760`);
  await page.screenshot({path: path.join(out, 'actions.png')});

  // 搜索：右端一个图标，点开才是输入框。
  assert.equal(await page.locator('.os-action-search').isVisible(), false);
  await page.getByRole('button', {name: '搜索任务（/）', exact: true}).click();
  await page.locator('.os-action-search').fill('伯努利'); await settle(220);
  assert.ok(await page.locator('.os-trow').count() > 0);
  assert.equal(await page.locator('.os-trow-text').filter({hasText: '多元'}).count(), 0);
  await page.locator('.os-action-search').press('Escape'); await settle(160);
  assert.equal(await page.locator('.os-action-search').isVisible(), false, 'Esc 收起搜索并清掉关键词');

  // 完成：打勾之后停 1.5 秒，其间再点一下撤回；不撤回就真的完成。
  const firstKey = await page.locator('.os-trow').first().getAttribute('data-key');
  const row = () => page.locator(`.os-trow[data-key="${firstKey}"]`);
  await row().locator('.os-trow-check').click(); await settle(100);
  assert.equal(await row().evaluate(r => r.classList.contains('is-completing')), true, '打勾后先停在原处');
  await row().locator('.os-trow-check').click(); await settle(1700);
  assert.equal(await page.evaluate(k => fixtureTasks.find(t => t.id === k).done, firstKey), false, '1.5 秒内再点一下应撤回');
  await row().locator('.os-trow-check').click(); await settle(1800);
  assert.equal(await page.evaluate(k => fixtureTasks.find(t => t.id === k).done, firstKey), true, '不撤回就完成');
  await page.evaluate(k => { fixtureTasks.find(t => t.id === k).done = false; return v.refresh(true); }, firstKey); await settle(120);

  // 任务卡：点一行，右侧出现；标题原地改、计划日、课程，改完即存。
  await row().click(); await settle(120);
  const card = page.locator('.os-task-card');
  assert.equal(await card.isVisible(), true, '点一行应打开任务卡');
  assert.equal(await row().evaluate(r => r.classList.contains('is-selected')), true);
  const columns = await page.locator('.os-actions').evaluate(e => getComputedStyle(e).gridTemplateColumns.split(' ').length);
  assert.equal(columns, 3, '≥1280 三块并排');
  assert.deepEqual(await card.locator('.os-card-block').first().locator('.os-card-choice').evaluateAll(b => b.map(x => x.textContent)), ['今天', '明天', '下周一', '不排']);
  for (const label of ['完整编辑', '重试保存', '载入最新基线']) assert.equal(await card.getByRole('button', {name: label, exact: true}).count(), 0, `「${label}」不再常驻`);
  await card.getByLabel('任务标题', {exact: true}).fill('在任务卡里改的标题');
  await card.getByLabel('任务标题', {exact: true}).press('Enter'); await settle(80);
  assert.equal(await page.evaluate(k => fixtureTasks.find(t => t.id === k).text, firstKey), '在任务卡里改的标题');
  await card.getByRole('button', {name: '明天', exact: true}).click(); await settle(80);
  assert.equal(await page.evaluate(k => fixtureTasks.find(t => t.id === k).scheduled, firstKey), tomorrow);
  await card.getByLabel('课程', {exact: true}).selectOption('057274'); await settle(80);
  assert.equal(await page.evaluate(k => fixtureTasks.find(t => t.id === k).course, firstKey), '057274');
  assert.equal(await row().locator('.os-pill.is-course').textContent(), '静力学', '卡里改了课程，列表那一行跟着重画');
  // 「添加…」里的字段点了才出现。
  assert.equal(await card.getByLabel('完成标准', {exact: true}).count(), 0);
  await card.getByRole('button', {name: '添加…', exact: true}).click();
  await card.getByRole('button', {name: '完成标准', exact: true}).click();
  await card.getByLabel('完成标准', {exact: true}).fill('交到教学平台'); await card.getByLabel('完成标准', {exact: true}).press('Tab'); await settle(80);
  assert.equal(await page.evaluate(k => fixtureTasks.find(t => t.id === k).outcome, firstKey), '交到教学平台');

  // 冲突：来源那一行被别处改过——草稿留着，出一条提示和「载入最新」。
  await page.evaluate(() => { window.conflictPatch = true; });
  await card.getByLabel('备注', {exact: true}).fill('冲突时仍保留的草稿'); await card.getByLabel('备注', {exact: true}).press('Tab'); await settle(80);
  assert.equal(await card.getByLabel('备注', {exact: true}).inputValue(), '冲突时仍保留的草稿');
  assert.match(await card.locator('.os-card-conflict').textContent(), /别处改过/);
  await page.evaluate(() => { window.conflictPatch = false; });
  await card.getByRole('button', {name: '载入最新', exact: true}).click(); await settle(120);
  assert.equal(await page.evaluate(k => fixtureTasks.find(t => t.id === k).details, firstKey), '冲突时仍保留的草稿', '载入最新后按新底子把草稿存进去');
  assert.equal(await card.locator('.os-card-conflict').isVisible(), false);

  // 开始专注：带任务 id；已专注分钟如实写。
  await page.evaluate(k => { v.plugin.data.sessions.push({id: 'card-focus', taskId: k, phase: 'focus', seconds: 1500, completed: true, endedAt: Date.now()}); }, firstKey);
  await card.getByRole('button', {name: '开始专注', exact: true}).click(); await settle(80);
  assert.equal(await page.evaluate(() => window.startedTask), firstKey, '开始专注应带上任务 id');
  assert.equal(await card.locator('.os-card-focus').textContent(), '已专注 25 分钟');
  await page.screenshot({path: path.join(out, 'task-card.png')});

  // 可读性：八种最坏背景、深浅两套，阈值不动。列表和任务卡各一张表。
  for (const [anchors, min, label] of [[legibility.ACTION_ANCHORS, 7, '行动页'], [legibility.ACTION_CARD_ANCHORS, 5, '任务卡']]) {
    const rows = await legibility.measure(page, {anchors, minAnchors: min});
    const {bad, worst} = legibility.report(rows);
    if (bad.length) assert.fail(`可读性闸门（${label}）：${bad.length} 处低于 ${legibility.MIN}\n` + bad.slice(0, 12).map(r => `  ${r.theme} / ${r.backdrop} / ${r.name} = ${r.value.toFixed(2)}（底 ${r.bg} 字 ${r.ink}）`).join('\n'));
    console.log(`可读性（${label}）：${rows.length} 次取样全部达标，最难的一处 ${worst.theme === 'light' ? '浅' : '深'} / ${worst.backdrop} / ${worst.name} = ${worst.value.toFixed(2)}`);
  }
  await page.evaluate(() => { v.plugin.data.timer.status = 'idle'; v.plugin.data.timer.taskId = ''; });

  // 键盘：Esc 关卡、焦点回到那一行；↓ 选下一行；Enter 开卡；T 排到今天；空格完成。
  await card.getByLabel('任务标题', {exact: true}).focus();
  await page.keyboard.press('Escape'); await settle(80);
  assert.equal(await page.locator('.os-task-card').count(), 0, 'Esc 关卡');
  assert.equal(await page.evaluate(() => document.activeElement?.dataset?.key), firstKey, '关卡后焦点回到那一行');
  await page.keyboard.press('ArrowDown');
  const second = await page.evaluate(() => document.activeElement?.dataset?.key);
  assert.notEqual(second, firstKey);
  await page.keyboard.press('Enter'); await settle(80);
  assert.equal(await page.locator('.os-task-card').getAttribute('data-key'), second);
  await page.keyboard.press('Escape'); await settle(60);
  await page.evaluate(k => { fixtureTasks.find(t => t.id === k).scheduled = ''; }, second);
  await page.keyboard.press('t'); await settle(80);
  assert.equal(await page.evaluate(k => fixtureTasks.find(t => t.id === k).scheduled, second), day, 'T 排到今天');

  // 删除（可撤销）：卡的最底下单独一行；删掉的在「已完成」最底下的「最近删除」里，点圆圈恢复。
  await page.locator(`.os-trow[data-key="${second}"]`).click(); await settle(80);
  await page.locator('.os-task-card').getByRole('button', {name: '删除任务', exact: true}).click(); await settle(120);
  assert.equal(await page.evaluate(k => fixtureTasks.find(t => t.id === k).deleted, second), true);
  await page.locator('.os-action-lists').getByRole('button', {name: '已完成', exact: true}).click(); await settle(120);
  assert.equal(await page.locator('.os-action-group-head').last().textContent(), '最近删除');
  await page.locator(`.os-trow[data-key="${second}"] .os-trow-check`).click(); await settle(120);
  assert.equal(await page.evaluate(k => fixtureTasks.find(t => t.id === k).deleted, second), false, '点圆圈恢复');

  // 快速添加：回车直接建，认出课程、日期、优先级；在「今天」里建计划日是今天。
  await page.locator('.os-action-lists').getByRole('button', {name: '今天', exact: true}).click(); await settle(120);
  await page.getByRole('button', {name: '＋ 新任务', exact: true}).click();
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), '添加任务', '行动页上「＋ 新任务」聚焦快速添加');
  await page.keyboard.type('明天交静力学作业 !!'); await settle(60);
  assert.equal(await page.locator('.os-quick-preview .os-pill').count(), 3, '预览三个药丸：课程、日期、优先级');
  await page.keyboard.press('Enter'); await settle(160);
  assert.deepEqual(await page.evaluate(() => { const c = window.createdTask; return [c.title, c.course, c.due, c.priority_level, c.scheduled]; }),
    ['交静力学作业', '057274', tomorrow, 'P1', day]);
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), '添加任务', '建完焦点留在快速添加，接着写下一条');
  // 点掉一个药丸：那段字留在标题里。
  await page.keyboard.type('周五交报告'); await settle(60);
  await page.locator('.os-quick-preview .os-pill').first().click();
  await page.keyboard.press('Enter'); await settle(160);
  assert.deepEqual(await page.evaluate(() => [window.createdTask.title, window.createdTask.due]), ['周五交报告', '']);

  // 空态：「今天」空了写一句话加一个纯文字按钮。
  await page.evaluate(() => { window.hiddenForEmpty = fixtureTasks.filter(t => !t.deleted); for (const t of window.hiddenForEmpty) t.deleted = true; return v.refresh(true); }); await settle(120);
  assert.match(await page.locator('.os-action-empty').textContent(), /今天没有要交的/);
  await page.evaluate(() => { for (const t of window.hiddenForEmpty) t.deleted = false; return v.refresh(true); }); await settle(120);

  // 650–1280：列表栏收成下拉，任务卡从右侧滑出、盖在列表上。
  await page.setViewportSize({width: 1100, height: 720});
  await page.locator('.os-action-picker').selectOption('all'); await settle(120);
  assert.equal(await page.locator('.os-action-lists').isVisible(), false);
  assert.equal(await page.locator('.os-action-picker').isVisible(), true);
  await page.locator('.os-trow').first().click(); await settle(360);
  const overlay = await page.locator('.os-task-card-host').evaluate(e => ({pos: getComputedStyle(e).position, w: e.getBoundingClientRect().width}));
  assert.equal(overlay.pos, 'absolute', '中等宽度下任务卡是浮层');
  assert.ok(overlay.w <= 401, `浮层宽 ${overlay.w}`);
  await page.screenshot({path: path.join(out, 'task-card-overlay.png')});
  // < 650：一栏，任务卡全屏。
  await page.setViewportSize({width: 420, height: 760}); await settle(120);
  const full = await page.locator('.os-task-card-host').evaluate(e => [e.getBoundingClientRect().width, e.closest('.os-actions').getBoundingClientRect().width]);
  assert.ok(Math.abs(full[0] - full[1]) <= 1, `窄屏任务卡应占满：${full}`);
  const overflow = await page.locator('.os-task-card').evaluate(c => [...c.querySelectorAll('input,select,textarea,button')].filter(e => { const a = e.getBoundingClientRect(), b = c.getBoundingClientRect(); return a.width > 0 && (a.left < b.left - 1 || a.right > b.right + 1); }).map(e => e.getAttribute('aria-label') || e.textContent));
  assert.deepEqual(overflow, [], '窄屏任务卡里的控件不许横向溢出');
  await page.screenshot({path: path.join(out, 'task-card-mobile.png')});
  await page.keyboard.press('Escape'); await settle(60);

  // 今日页「还欠什么」里的作业（7.5.5 起，原来是「下一步行动」）：同一种行；点一行跳到行动页、打开那张卡，页头「← 今日」。
  await page.setViewportSize({width: 1600, height: 900});
  await page.evaluate(() => v.setTab('today')); await settle(120);
  const todayRow = page.locator('.os-today-block.is-debts .os-trow:visible').first();
  const todayKey = await todayRow.getAttribute('data-key');
  assert.ok(todayKey, '今日页应画新的任务行');
  await todayRow.click(); await settle(200);
  assert.equal(await page.evaluate(() => v.tab), 'tasks');
  assert.equal(await page.locator('.os-task-card').getAttribute('data-key'), todayKey);
  assert.equal(await page.locator('.os-course-return').textContent(), '← 今日');
  await page.keyboard.press('Escape'); await settle(60);

  // 别的页上「＋ 新任务」弹极简捕获框：一栏标题加解析预览。
  await page.evaluate(() => v.setTab('schedule')); await settle(100);
  await page.getByRole('button', {name: '＋ 新任务', exact: true}).click(); await settle(80);
  const modal = page.locator('.los-task-modal');
  assert.equal(await modal.locator('input,select,textarea').count(), 1, '捕获框只有一栏');
  await modal.getByLabel('任务', {exact: true}).fill('后天复习电工学 !'); await settle(60);
  assert.equal(await modal.locator('.los-quick-chip').count(), 3);
  await page.screenshot({path: path.join(out, 'task-modal.png')});
  await modal.getByRole('button', {name: '添加', exact: true}).click(); await settle(100);
  assert.deepEqual(await page.evaluate(() => { const c = window.createdTask; return [c.title, c.course, c.priority_level, c.scheduled, c.due]; }), ['复习电工学', '086552', 'P2', day, await page.evaluate(() => { const d = new Date(); d.setDate(d.getDate() + 2); return previewModel.dayKey(d.getTime()); })]);
  assert.equal(await page.locator('.los-task-modal').count(), 0);

  // ---- 项目（分期 3）：列表栏里的项目、项目头、自编教材一行链接、空项目归档、玻璃确认 ----
  await page.evaluate(() => {
    window.confirm = () => { throw Error('不该再用 window.confirm'); };
    const files = v.plugin.app.vault.getFiles();
    window.filesBackup = files.slice();
    const tpl = name => ['---', 'type: project', 'status: 进行中', 'next: 写下第一个可执行动作', 'due: ', '---', `# ${name}`, '', '## 目标', '', '## 下一步行动', '', '## 资料与记录', '', '## 回顾', ''].join('\n');
    const plan = files.find(f => f.path === '02 项目/本周学习计划.md');
    Object.assign(plan, {fm: {type: 'project', status: '进行中', goal: '把第三章写完', next: '整理偏导数', due: ''}, content: '# 本周学习计划\n\n## 目标\n把第三章写完\n', stat: {mtime: 1, ctime: 1, size: 600}});
    files.push({path: '02 项目/编写示例教材.md', basename: '编写示例教材', name: '编写示例教材.md', extension: 'md', stat: {mtime: 1, ctime: 1, size: 900}, fm: {type: 'project', status: '进行中', next: '第 2 批'}, content: '# 编写示例教材\n\n## 目标\n写一本书\n'});
    for (const n of ['占位一', '占位二']) files.push({path: `02 项目/${n}.md`, basename: n, name: `${n}.md`, extension: 'md', stat: {mtime: 1, ctime: 1, size: 300}, fm: {type: 'project', status: '进行中'}, content: tpl(n)});
    files.push({path: '02 项目/写完的.md', basename: '写完的', extension: 'md', stat: {mtime: 1, ctime: 1, size: 300}, fm: {type: 'project', status: '完成'}, content: tpl('写完的')});
    files.push({path: '04 创作/自编教材.md', basename: '自编教材', extension: 'md', stat: {mtime: 1}, content: '## 系列\n### 示例\n- 计划：[[02 项目/编写示例教材]]\n'});
    v.plugin.archiveProjects = async list => { window.archived = list.map(f => f.path); for (const f of list) files.splice(files.indexOf(f), 1); };
    v.actionState.list = 'all';
    return v.setTab('tasks');
  });
  await settle(160);
  const groupLabels = title => page.evaluate(t => {
    const nav = document.querySelector('.os-action-lists'), heads = [...nav.querySelectorAll('.os-action-lists-title')];
    const head = heads.find(h => h.textContent === t); if (!head) return null;
    const out = []; for (let n = head.nextElementSibling; n && !n.matches('.os-action-lists-title'); n = n.nextElementSibling) if (n.matches('.os-action-list')) out.push(n.textContent);
    return out;
  }, title);
  assert.deepEqual(await groupLabels('项目'), ['本周学习计划', '编写示例教材'], '列表栏只列没完成、不是空壳的项目');
  assert.deepEqual(await groupLabels('空项目'), ['占位二', '占位一'], '只有模板骨架的项目归到底部「空项目」');
  // 选中一个项目：项目头在列表上方，目标、下一步、截止原地改。
  await page.locator('.os-action-lists').getByRole('button', {name: '本周学习计划', exact: true}).click(); await settle(160);
  assert.equal(await page.getByLabel('项目目标', {exact: true}).inputValue(), '把第三章写完');
  await page.getByLabel('项目下一步', {exact: true}).fill('推导全微分'); await page.getByLabel('项目下一步', {exact: true}).press('Enter'); await settle(80);
  assert.deepEqual(await page.evaluate(() => window.projectPatch), {goal: '把第三章写完', next: '推导全微分', due: ''});
  assert.ok(await page.locator('.os-trow').count() > 0, '项目下列出它的任务');
  await page.locator('.os-quick-input').fill('补一张推导图'); await page.locator('.os-quick-input').press('Enter'); await settle(160);
  assert.equal(await page.evaluate(() => window.createdTask.project), '02 项目/本周学习计划.md', '在项目里建的任务挂上项目');
  await page.screenshot({path: path.join(out, 'actions-project.png')});
  // 自编教材登记过的项目：只写一行链接，不再画字段。
  await page.locator('.os-action-lists').getByRole('button', {name: '编写示例教材', exact: true}).click(); await settle(160);
  assert.match(await page.locator('.os-project-own').textContent(), /进度在自编教材 →/);
  assert.equal(await page.locator('.os-project-fields').count(), 0);
  // 删除走玻璃确认弹窗：取消什么都不做，确认才删。
  await page.getByRole('button', {name: '项目操作', exact: true}).click();
  await page.locator('.os-project-menu').getByRole('button', {name: '删除项目', exact: true}).click(); await settle(60);
  assert.equal(await page.locator('.os-confirm-modal').isVisible(), true, '删除项目弹玻璃确认框');
  assert.equal(await page.locator('.os-confirm-modal h2').textContent(), '删除「编写示例教材」？');
  await page.locator('.os-confirm-modal').getByRole('button', {name: '取消', exact: true}).click(); await settle(80);
  assert.equal(await page.evaluate(() => window.projectDeleted || ''), '', '取消不删');
  await page.getByRole('button', {name: '项目操作', exact: true}).click();
  await page.locator('.os-project-menu').getByRole('button', {name: '删除项目', exact: true}).click(); await settle(60);
  await page.screenshot({path: path.join(out, 'confirm-modal.png')});
  await page.locator('.os-confirm-modal').getByRole('button', {name: '删除', exact: true}).click(); await settle(160);
  assert.equal(await page.evaluate(() => window.projectDeleted), '02 项目/编写示例教材.md');
  assert.equal(await page.evaluate(() => v.actionState.list), 'all', '删掉之后回到「全部」');
  // 空项目一起归档：确认后挪到 07 归档/。
  await page.locator('.os-action-lists').getByRole('button', {name: '归档这 2 篇', exact: true}).click(); await settle(60);
  await page.locator('.os-confirm-modal').getByRole('button', {name: '归档', exact: true}).click(); await settle(160);
  assert.deepEqual(await page.evaluate(() => window.archived), ['02 项目/占位二.md', '02 项目/占位一.md']);
  assert.equal(await groupLabels('空项目'), null, '归档之后「空项目」一组消失');
  await page.evaluate(() => {
    const files = v.plugin.app.vault.getFiles(); files.splice(0, files.length, ...window.filesBackup);
    const plan = files.find(f => f.path === '02 项目/本周学习计划.md'); delete plan.fm; delete plan.content;
  });

  // 旧入口：`projects` 这个 tab id 落到行动页。
  await page.evaluate(() => v.setTab('projects')); await settle(100);
  assert.equal(await page.evaluate(() => v.tab), 'tasks');
  await page.evaluate(() => v.setTab('today')); await settle(60);
  console.log('行动页交互通过：分组 / 课程色 / 完成与撤回 / 任务卡原地保存与冲突 / 开始专注 / 键盘 / 删除与恢复 / 快速添加 / 三种宽度 / 今日页跳转 / 极简捕获框。');
};
