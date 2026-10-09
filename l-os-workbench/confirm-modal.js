"use strict";
const {Modal} = require('obsidian');
const {el} = require('../shared/dom');

/**
 * 玻璃确认 / 输入弹窗（行动模块重构方案 · 二「项目」）。原来删项目用浏览器原生的 window.confirm，
 * 和别的弹窗不是一套；皮肤在 shared/components.css，按 .os-confirm-modal 认。
 *
 *   await confirmModal(app, {title, message, confirm: '删除', danger: true})  → true / false
 *   await promptModal(app, {title, label, value, confirm: '改名'})            → 字符串 / null
 *
 * 关掉、按取消都是 false / null；Enter 确认。
 */
function open(app, {title, message = '', confirm = '确定', danger = false, input = null}) {
  return new Promise(resolve => {
    let settled = false;
    const done = value => { if (settled) return; settled = true; resolve(value); modal.close(); };
    const modal = new Modal(app);
    modal.onOpen = () => {
      const root = modal.contentEl; root.replaceChildren?.(); root.classList.add('os-confirm-modal');
      el(root, 'h2', '', title);
      if (message) for (const line of String(message).split('\n')) el(root, 'p', 'os-confirm-message', line);
      let field = null;
      if (input) {
        field = el(root, 'input', 'os-confirm-input'); field.type = 'text'; field.value = input.value || '';
        field.setAttribute('aria-label', input.label || title);
        field.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); ok.click(); } });
      }
      const actions = el(root, 'div', 'os-confirm-actions');
      const cancel = el(actions, 'button', '', '取消'); cancel.type = 'button'; cancel.onclick = () => done(input ? null : false);
      const ok = el(actions, 'button', `mod-cta${danger ? ' mod-warning' : ''}`, confirm); ok.type = 'button';
      ok.onclick = () => done(input ? String(field.value || '').trim() || null : true);
      (field || ok).focus();
    };
    modal.onClose = () => { if (!settled) { settled = true; resolve(input ? null : false); } modal.contentEl.replaceChildren?.(); };
    modal.open();
  });
}
const confirmModal = (app, options) => open(app, options);
const promptModal = (app, {label, value, ...options}) => open(app, {...options, input: {label, value}});
module.exports = {confirmModal, promptModal};
