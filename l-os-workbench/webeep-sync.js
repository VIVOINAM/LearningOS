"use strict";

/**
 * WeBeep 同步（课程文件/.webeep/）在工作台里的入口：页头一个按钮、今日页一行上次同步。
 *
 * 按钮在后台跑 `python sync.py`——它开本机接收端、自己打开 Edge 的 WeBeep；
 * 下载还得在 Edge 里点「WeBeep 同步」书签（用浏览器的登录态），这一步插件替不了。
 * 书签跑完 sync.py 自己退出，这里读它最后那行「完成：{…}」弹提示、刷新今日页。
 * 库里没有 .webeep/sync.py 就不出按钮也不出那一行：别的库装了工作台什么都不多。
 */

const DIR = '课程文件/.webeep';
const SCRIPT = `${DIR}/sync.py`;
const RECORD = '课程文件/WeBeep 同步记录.md';
const README = `${DIR}/README.md`;
const BOOKMARK_HTML = `${DIR}/安装书签.html`;
// 开了 Edge 却一直不点书签：半小时后自己停，别让接收端一直占着端口。
const GIVE_UP_MS = 30 * 60 * 1000;

const state = {child: null, timer: 0, listeners: new Set()};
const changed = () => { for (const fn of state.listeners) fn(running()); };
const running = () => !!state.child;
function onChange(fn) { state.listeners.add(fn); return () => state.listeners.delete(fn); }

async function available(app) {
  return !!app.vault.adapter.getBasePath && await app.vault.adapter.exists(SCRIPT).catch(() => false);
}

/** 同步记录最上面那一节：时间和「新增 5，更新 1」，外加新公告条数。 */
function parseRecord(text) {
  const m = /^## (\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})[^\n]*\n([\s\S]*?)(?=\n## |(?![\s\S]))/m.exec(String(text || ''));
  if (!m) return null;
  const line = m[3].split('\n').find(l => l.startsWith('检查了')) || '';
  const summary = (line.split('：')[1] || '').replace(/。\s*$/, '').trim();
  const ann = m[3].split('**新公告**')[1];
  const announcements = ann ? ann.split('\n\n')[0].split('\n').filter(l => l.startsWith('- ')).length : 0;
  return {key: m[1], time: m[2], summary, announcements};
}

async function readRecord(app) {
  if (!(await app.vault.adapter.exists(RECORD).catch(() => false))) return null;
  return parseRecord(await app.vault.adapter.read(RECORD));
}

async function readReadme(app) {
  if (!(await app?.vault?.adapter?.exists?.(README).catch(() => false))) return '';
  return await app.vault.adapter.read(README);
}

/** 把最近一次同步记录压成首页芯片文字、完整详情与语义色。 */
function formatRecordSummary(record, todayKey = '') {
  if (!record || !record.key) return null;
  const md = `${Number(record.key.slice(5, 7))}/${Number(record.key.slice(8, 10))}`;
  const isToday = !!todayKey && record.key === todayKey;
  const when = `${isToday ? '今天' : md} ${record.time || ''}`.trim();
  const items = String(record.summary || '')
    .split('，')
    .map(s => s.trim())
    .filter(Boolean);
  if (record.announcements) items.push(`公告 ${record.announcements}`);
  const what = items.join(' · ') || '已同步';
  const compactWhen = isToday ? `今天 ${record.time || ''}`.trim() : md;
  let compactWhat;
  if (record.summary === '没有新文件' && !record.announcements) {
    compactWhat = '无新增';
  } else {
    const primary = items.filter(s => !s.startsWith('新增（原名）'));
    const picked = (primary.length ? primary : items).slice(0, 2);
    if (record.announcements && !picked.some(s => s.startsWith('公告 '))) {
      picked[picked.length >= 2 ? 1 : picked.length] = `公告 ${record.announcements}`;
    }
    compactWhat = picked.join(' · ') || '已同步';
  }
  const tone =
    record.announcements > 0 || /待整理|失败/.test(record.summary || '')
      ? 'is-warm'
      : /新增|更新/.test(record.summary || '')
        ? 'is-info'
        : 'is-done';
  return {
    when,
    what,
    compact: `WeBeep ${compactWhen} · ${compactWhat}`,
    detail: `${when} · ${what}`,
    tone,
  };
}

/** 在系统资源管理器或默认程序里打开库内的 .webeep 目录或配套文件。 */
async function openInSystem(app, relativePath) {
  const {resolve, relative, isAbsolute} = require('node:path');
  const {shell} = require('electron');
  const base = app?.vault?.adapter?.getBasePath?.();
  if (!base) throw Error('当前设备无法打开本地路径');
  const root = resolve(base), target = resolve(root, relativePath);
  const inside = relative(root, target);
  if (!inside || inside.startsWith('..') || isAbsolute(inside)) throw Error('目标路径超出当前库范围');
  if (!(await app.vault.adapter.exists(relativePath).catch(() => false))) throw Error(`找不到 ${relativePath}`);
  const error = await shell.openPath(target);
  if (error) throw Error(`无法打开：${error}`);
}

/** sync.py 退出时打印的「完成： {"新增": 2, …}」→「新增 2，公告 1」。 */
function summaryOf(stdout) {
  const m = /完成：\s*(\{.*\})/.exec(stdout);
  if (!m) return null;
  let s; try { s = JSON.parse(m[1]); } catch { return null; }
  const parts = ['新增', '新增（原名）', '更新', '待整理'].filter(k => s[k]).map(k => `${k} ${s[k]}`);
  if (s.links) parts.push(`外链 ${s.links}`);
  if (s.announcements) parts.push(`公告 ${s.announcements}`);
  if (s.failed) parts.push(`失败 ${s.failed}`);
  return parts.join('，') || '没有新文件';
}

function stop() {
  clearTimeout(state.timer);
  const child = state.child;
  state.child = null;
  if (child && child.exitCode === null) child.kill();
  changed();
}

/** 点一下开始，同步中再点一下停止。onDone(summary) 在 sync.py 正常收尾后调。 */
function toggle(plugin, {notice, onDone}) {
  if (state.child) { stop(); notice('已停止 WeBeep 同步。'); return; }
  const {spawn} = require('node:child_process');
  const {join} = require('node:path');
  const base = plugin.app.vault.adapter.getBasePath?.();
  if (!base) throw Error('当前设备不能运行同步脚本');
  const child = spawn('python', ['sync.py'], {
    cwd: join(base, DIR), windowsHide: true,
    env: {...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUNBUFFERED: '1'},
  });
  state.child = child;
  let out = '';
  child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
  child.stdout.on('data', t => { out += t; });
  child.stderr.on('data', t => { out += t; });
  child.once('error', e => {
    if (state.child !== child) return;
    state.child = null; clearTimeout(state.timer); changed();
    notice(e.code === 'ENOENT' ? '找不到 python：装好 Python 并加入 PATH 后再试。' : `WeBeep 同步没能启动：${e.message}`);
  });
  child.once('close', code => {
    if (state.child !== child) return;   // 手动停的，提示已经给过
    state.child = null; clearTimeout(state.timer); changed();
    if (/端口 \d+ 被占用/.test(out)) return notice('已经有一个 WeBeep 同步在跑（端口被占用）：去 Edge 点书签，或关掉那个黑色窗口。');
    const summary = summaryOf(out);
    if (summary) { notice(`WeBeep 同步完成：${summary}。`); onDone?.(summary); }
    else notice(`WeBeep 同步中途退出（${code}）：${out.trim().split('\n').pop() || '没有输出'}`);
  });
  state.timer = setTimeout(() => { if (state.child === child) { stop(); notice('半小时没等到书签，WeBeep 同步已停止。'); } }, GIVE_UP_MS);
  changed();
  notice('已打开 Edge：登录 WeBeep 后点收藏夹栏的「WeBeep 同步」书签。再点一次按钮可停止。', 10000);
}

module.exports = {
  DIR, SCRIPT, RECORD, README, BOOKMARK_HTML,
  available, parseRecord, readRecord, readReadme, formatRecordSummary, summaryOf,
  toggle, stop, running, onChange, openInSystem,
};
