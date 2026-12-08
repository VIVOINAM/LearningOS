"use strict";
const {Modal, Notice, Component, MarkdownRenderer, setIcon} = require('obsidian');
const {el, btn: domBtn} = require('../shared/dom');
const WB = require('./webeep-sync');
const {day} = require('../shared/date');

const FALLBACK_GUIDE = [
  '## 用法',
  '',
  '1. 点击上方「同步 WeBeep」（或双击 `课程文件/.webeep/WeBeep同步.cmd`）启动本机接收端并打开 Edge 的 WeBeep。',
  '2. 登录后点击收藏夹栏的「WeBeep 同步」书签。首次使用请打开「安装书签」页（或 `http://127.0.0.1:8765/`），把按钮拖到收藏夹栏。',
  '3. Edge 询问是否允许访问此设备上的其他应用和服务时，点「允许」。',
  '4. 同步完成后会弹出汇总提示，并写入 `课程文件/WeBeep 同步记录.md`。',
].join('\n');

const btn = (parent, label, action, cls = '') =>
  domBtn(parent, label, action, `os-button ${cls}`, error => new Notice(error.message || String(error)));

/**
 * WeBeep 同步说明与快捷入口弹窗。
 * `课程文件/.webeep/` 是点开头的隐藏目录，Obsidian 文件列表看不到，也无法用普通双链打开；
 * 这里直接通过 adapter 读取其中的 README.md 渲染，并整合一键同步、打开同步记录、打开目录与安装书签。
 */
class WeBeepGuideModal extends Modal {
  constructor(plugin) {
    super(plugin.app);
    this.plugin = plugin;
    this.unsub = null;
    this.renderComp = null;
  }

  async onOpen() {
    const plugin = this.plugin;
    const app = plugin.app;
    const root = this.contentEl;
    root.empty();
    root.classList.add('os-webeep-modal');

    const head = el(root, 'div', 'os-webeep-modal-head');
    el(head, 'h2', '', 'WeBeep 课程文件同步');
    const statusEl = el(head, 'p', 'os-webeep-modal-status', '读取同步状态…');

    const actions = el(root, 'div', 'os-webeep-modal-actions');
    const syncBtn = btn(actions, '', () => plugin.toggleWeBeep(), 'os-primary os-webeep-modal-sync');
    const syncIcon = el(syncBtn, 'span', 'os-icon');
    setIcon?.(syncIcon, 'refresh-cw');
    const syncText = el(syncBtn, 'span', '', '同步 WeBeep');

    const recordBtn = btn(actions, '打开同步记录', async () => {
      await plugin.openWeBeepRecord();
      this.close();
    });
    const folderBtn = btn(actions, '打开 .webeep 目录', () => WB.openInSystem(app, WB.DIR));
    const bookmarkBtn = btn(actions, '安装书签页', () => WB.openInSystem(app, WB.BOOKMARK_HTML));
    bookmarkBtn.hidden = true;

    const body = el(root, 'div', 'os-webeep-modal-body markdown-rendered');
    body.setAttribute('tabindex', '0');

    let lastFormatted = null;
    const paintState = running => {
      syncText.textContent = running ? '停止同步' : '同步 WeBeep';
      syncBtn.classList.toggle('is-running', running);
      if (running) {
        statusEl.textContent = '同步中：已启动本机接收端并打开 Edge，登录后点击收藏夹栏「WeBeep 同步」书签。';
      } else if (lastFormatted) {
        statusEl.textContent = `上次同步：${lastFormatted.detail}`;
      } else {
        statusEl.textContent = '尚未检测到同步记录（课程文件/WeBeep 同步记录.md）。';
      }
    };

    this.unsub = WB.onChange(paintState);
    paintState(WB.running());

    const [available, record, readme, hasRecord, hasBookmark] = await Promise.all([
      WB.available(app).catch(() => false),
      WB.readRecord(app).catch(() => null),
      WB.readReadme(app).catch(() => ''),
      app.vault.adapter.exists(WB.RECORD).catch(() => false),
      app.vault.adapter.exists(WB.BOOKMARK_HTML).catch(() => false),
    ]);
    if (!root.isConnected) return;

    syncBtn.disabled = !available;
    if (!available) syncBtn.title = '当前库中找不到 课程文件/.webeep/sync.py';
    recordBtn.disabled = !hasRecord;
    folderBtn.disabled = !available;
    bookmarkBtn.hidden = !hasBookmark;

    lastFormatted = WB.formatRecordSummary(record, day());
    paintState(WB.running());

    const md = (readme || FALLBACK_GUIDE).replace(/^\s*#\s+WeBeep\s*同步\s*\r?\n+/, '').trim();
    this.renderComp = new Component();
    this.renderComp.load();
    await MarkdownRenderer.render(app, md, body, WB.RECORD, this.renderComp);
  }

  onClose() {
    this.unsub?.();
    this.unsub = null;
    this.renderComp?.unload?.();
    this.renderComp = null;
    this.contentEl.empty();
  }
}

module.exports = {WeBeepGuideModal};
