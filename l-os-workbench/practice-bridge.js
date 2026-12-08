"use strict";
const {createFormulaInput} = require('../shared/formula-input');
/*
 * 练习页的桥接（7.8.0）：拼进 HTML 最前面的一段脚本和一段样式，在受限的 iframe 里先于页面自己的脚本运行。
 *
 * iframe 只给 allow-scripts / allow-modals / allow-forms，不给 allow-same-origin：页面是 agent 写的文件，
 * 同源的话它能顺着 window.parent 拿到 Obsidian 的 require，等于整台电脑的文件权限。代价是 localStorage 一碰就抛错，
 * 所以这里换成一个内存版，初值来自库里的记录，改动打包发回工作台存盘。
 *
 * 发回工作台的消息都带 los:1，工作台只认这个 iframe 自己发的：
 *   storage  页面存档（整份）        report   LOS.report() 报的进度
 *   open     点了外链 / file / obsidian 链接   download  页面要下载的文件（导出记录）
 *   key      带 Ctrl/Alt/⌘ 的按键，转给 Obsidian 的快捷键；还有页面自己没用掉的 Esc（练习页铺满时退出）
 *   ready    页面的 DOM 建好了（桥接脚本跑起来的证据：没收到它，说明页面里的脚本被拦了）
 *   editor-slot / editor-open / editor-mark / editor-reveal  写码题的矩形、开哪几段、标哪几行（只有带 .code.json 的页面有，见 code-editor.js）
 * 工作台发进来的：theme（换深浅色时替换 #los-theme 那段样式）；写码题的 editor-change、editor-state、editor-run。
 */

/** 在 iframe 里跑的部分。会被 toString() 拼进页面，不能引用这个文件里的任何东西。 */
function losBridge(seed) {
  'use strict';
  var host = window.parent;
  var post = function (msg) { msg.los = 1; try { host.postMessage(msg, '*'); } catch (e) { /* 工作台已经关了 */ } };
  var data = Object.create(null), timer = 0;
  Object.keys(seed.storage || {}).forEach(function (k) { data[k] = String(seed.storage[k]); });
  var flush = function () { clearTimeout(timer); timer = 0; post({type: 'storage', storage: Object.assign({}, data)}); };
  var dirty = function () { clearTimeout(timer); timer = setTimeout(flush, 30); };
  var makeStorage = function (bag, persist) {
    return {
      getItem: function (k) { k = String(k); return k in bag.d ? bag.d[k] : null; },
      setItem: function (k, v) { bag.d[String(k)] = String(v); if (persist) dirty(); },
      removeItem: function (k) { delete bag.d[String(k)]; if (persist) dirty(); },
      clear: function () { Object.keys(bag.d).forEach(function (k) { delete bag.d[k]; }); if (persist) dirty(); },
      key: function (i) { var keys = Object.keys(bag.d); return i >= 0 && i < keys.length ? keys[i] : null; },
      get length() { return Object.keys(bag.d).length; },
    };
  };
  var local = makeStorage({d: data}, true), session = makeStorage({d: Object.create(null)}, false);
  try { Object.defineProperty(window, 'localStorage', {configurable: true, get: function () { return local; }}); } catch (e) { /* 改不了就让页面自己的 try 兜住 */ }
  try { Object.defineProperty(window, 'sessionStorage', {configurable: true, get: function () { return session; }}); } catch (e) { /* 同上 */ }
  window.addEventListener('pagehide', flush);
  document.addEventListener('DOMContentLoaded', function () { post({type: 'ready'}); });

  // 写码题（只有带 .code.json 的页面才有）：编辑器和运行键都在工作台那边，这里只报矩形、收结果。
  // 矩形由桥接量：[data-editor-slot="script"] 是代码区，[data-editor-run] 是运行键的位置；找不到就是这一屏不要编辑器（读码题、全文）。
  var editor = null, listeners = {change: [], state: [], run: []};
  if (seed.editor) {
    var edTexts = seed.editor.texts || {}, watcher = null;
    var rectOf = function (n) { var r = n.getBoundingClientRect(); return {x: r.left, y: r.top, w: r.width, h: r.height}; };
    var clipOf = function (n) {
      var x0 = 0, y0 = 0, x1 = window.innerWidth, y1 = window.innerHeight;
      for (var p = n.parentElement; p && p !== document.documentElement; p = p.parentElement) {
        var s = getComputedStyle(p);
        if (s.overflowX === 'visible' && s.overflowY === 'visible') continue;
        var r = p.getBoundingClientRect();
        x0 = Math.max(x0, r.left); y0 = Math.max(y0, r.top); x1 = Math.min(x1, r.right); y1 = Math.min(y1, r.bottom);
      }
      return {x: x0, y: y0, w: Math.max(0, x1 - x0), h: Math.max(0, y1 - y0)};
    };
    var slotEl = function () { return document.querySelector('[data-editor-slot="script"]'); };
    var runEl = function () { return document.querySelector('[data-editor-run]'); };
    var measure = function () {
      var slot = slotEl(), run = runEl();
      if (!slot) { post({type: 'editor-slot', hidden: true}); return; }
      var msg = {type: 'editor-slot', rect: rectOf(slot), clip: clipOf(slot)};
      if (run) msg.run = rectOf(run);
      post(msg);
    };
    var place = function () {
      if (window.ResizeObserver) {
        if (watcher) watcher.disconnect();
        watcher = new ResizeObserver(measure);
        watcher.observe(document.documentElement);
        [slotEl(), runEl()].forEach(function (n) { if (n) watcher.observe(n); });
      }
      measure();
    };
    window.addEventListener('scroll', measure, {capture: true, passive: true});
    window.addEventListener('resize', measure);
    editor = Object.freeze({
      runtime: String(seed.editor.runtime || ''), blocked: String(seed.editor.blocked || ''),
      texts: function (q) { return edTexts[q] || null; },
      place: place,
      open: function (q, segs) { post({type: 'editor-open', q: String(q), open: (segs || []).map(String)}); },
      mark: function (marks) { post({type: 'editor-mark', marks: JSON.parse(JSON.stringify(marks || []))}); },
      reveal: function (line) { post({type: 'editor-reveal', line: Number(line) || 0}); },
      onChange: function (fn) { listeners.change.push(fn); },
      onState: function (fn) { listeners.state.push(fn); },
      onRun: function (fn) { listeners.run.push(fn); },
    });
  }

  var dark = !!seed.dark;
  window.LOS = Object.freeze({
    version: 1, embedded: true, host: 'obsidian', get dark() { return dark; }, editor: editor,
    report: function (summary) { try { post({type: 'report', summary: JSON.parse(JSON.stringify(summary))}); } catch (e) { /* 报不上就算了 */ } },
  });

  // 下载：blob/data 链接读成文字交给工作台存进库里（iframe 里没有下载）。
  var download = function (a) {
    var name = a.getAttribute('download') || 'export.json';
    fetch(a.href).then(function (r) { return r.text(); }).then(function (text) { post({type: 'download', name: name, text: text}); });
  };
  var external = function (a) {
    var raw = a.getAttribute('href') || '';
    return raw && raw.charAt(0) !== '#' && !/^javascript:/i.test(raw);
  };
  document.addEventListener('click', function (e) {
    var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    if (!a || e.defaultPrevented) return;
    if (a.hasAttribute('download') && /^(blob|data):/i.test(a.href)) { e.preventDefault(); download(a); return; }
    if (external(a)) { e.preventDefault(); post({type: 'open', href: a.href}); }
  }, true);
  // 页内 # 链接自己改 hash。srcdoc 页面的相对地址按外面那一页（Obsidian 的 app://…/index.html）解析，
  // 不拦的话点 <a href="#/T1"> 是整页跳到 Obsidian 的地址，iframe 变成一块白板（7.8.0 第一版就这样）。
  // 放在 window 的冒泡阶段最后处理：页面自己拦了的（defaultPrevented）不管。
  var hashOf = function (a) { var raw = a.getAttribute('href') || ''; return raw.charAt(0) === '#' ? raw : null; };
  var goHash = function (raw) { if (raw.length > 1 && location.hash !== raw) location.hash = raw; };
  window.addEventListener('click', function (e) {
    var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    if (!a || e.defaultPrevented || a.hasAttribute('download')) return;
    var raw = hashOf(a);
    if (raw == null) return;
    e.preventDefault();
    goHash(raw);
  });
  // 页面常见的导出写法是 document.createElement('a') 再 a.click()，那个 a 不在文档里，上面的监听收不到。
  var click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (this.hasAttribute('download') && /^(blob|data):/i.test(this.href)) { download(this); return; }
    if (!this.isConnected && external(this)) { post({type: 'open', href: this.href}); return; }
    if (!this.isConnected && hashOf(this) != null) { goHash(hashOf(this)); return; }
    return click.call(this);
  };
  window.open = function (url) { if (url) post({type: 'open', href: String(new URL(String(url), location.href))}); return null; };

  // 焦点在页面里时 Obsidian 收不到按键：带修饰键的转出去（复制粘贴撤销留给页面）。
  document.addEventListener('keydown', function (e) {
    if (!(e.ctrlKey || e.altKey || e.metaKey)) return;
    if (!e.altKey && /^[acvxyz]$/i.test(e.key)) return;
    post({type: 'key', key: e.key, code: e.code, ctrlKey: e.ctrlKey, altKey: e.altKey, shiftKey: e.shiftKey, metaKey: e.metaKey});
  }, true);
  // Esc 也交出去（练习页铺满时退出）。挂在 window 的冒泡阶段最后处理：页面自己用了 Esc（preventDefault）就不转。
  window.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
    post({type: 'key', key: 'Escape', code: e.code, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false});
  });

  window.addEventListener('message', function (e) {
    if (e.source !== host || !e.data || e.data.los !== 1) return;
    if (e.data.type === 'theme') {
      var style = document.getElementById('los-theme');
      if (style) style.textContent = String(e.data.css || '');
      dark = !!e.data.dark;
      document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
    } else if (editor) {
      var m = e.data, fire = function (list) { list.forEach(function (fn) { try { fn(m); } catch (err) { console.error(err); } }); };
      if (m.type === 'editor-change') { (edTexts[m.q] = edTexts[m.q] || {})[m.seg] = String(m.text); fire(listeners.change); }
      else if (m.type === 'editor-state') fire(listeners.state);
      else if (m.type === 'editor-run') fire(listeners.run);
    }
  });
}

/** 工作台的令牌里，交给页面的这些。页面照抄的是同一套名字（协议里写明），没用到的名字无害。 */
const TOKENS = ['--os-bg', '--os-paper', '--os-soft', '--os-line', '--os-ink', '--os-body', '--os-muted',
  '--os-accent', '--os-accent-hover', '--os-accent-ink', '--os-danger', '--os-fill',
  '--os-text', '--os-display', '--os-r-card', '--os-r-inner', '--os-r-pill'];

/**
 * 页面的令牌换成工作台此刻的值：颜色、字体跟着 Obsidian 的深浅色走，页面自己的「自动 / 浅 / 深」开关不再起作用。
 * :root 叠三次，压过页面的 :root[data-theme=…]（两级）。值里有能逃出声明的字符就丢掉。
 */
function themeCss(tokens = {}, dark = false) {
  const decl = Object.entries(tokens)
    .filter(([k, v]) => /^--[\w-]+$/.test(k) && typeof v === 'string' && v.trim() && !/[;{}<>\\]/.test(v))
    .map(([k, v]) => `${k}:${v.trim()}`);
  // 页面的正文字体令牌叫 --sans（协议约定），接到工作台的 --os-text。
  if (tokens['--os-text']) decl.push('--sans:var(--os-text)');
  return `:root:root:root{${decl.join(';')}${decl.length ? ';' : ''}color-scheme:${dark ? 'dark' : 'light'}}`;
}

/** 拼进 <script> 的 JSON：</script> 和行分隔符都转义掉。 */
const scriptJson = value => JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

/**
 * 页面发来的 key 消息是不可信输入：页面能编造任何按键，派发出去的事件又会经过 Obsidian 的热键和当前弹窗。
 * 不带修饰键的回车、方向键转出去，页面就能在命令面板里选中并执行任意命令。所以只转切换类的键，别的丢掉。
 * Ctrl+P 能打开面板，但进了面板之后页面什么也按不了。
 */
function forwardableKey(m) {
  const key = String(m?.key || '');
  if (m?.altKey && !m.ctrlKey && !m.metaKey) return /^\d$/.test(key);
  if ((m?.ctrlKey || m?.metaKey) && !m.altKey) return /^(p|w|o|,|Tab|PageUp|PageDown)$/i.test(key);
  return false;
}

/** 整段注入：桥接脚本 + 主题样式，放在 <head> 一开头，先于页面自己的脚本和样式。 */
function injection({storage = {}, tokens = {}, dark = false, editor = null} = {}) {
  const css = themeCss(tokens, dark).replace(/<\//g, '<\\/');
  return `<script>(${losBridge.toString()})(${scriptJson({storage, dark, editor})});window.LOSFormulaInput=window.LOSFormulaInput||(${createFormulaInput.toString()})(window);window.LOSFormulaInput.install({auto:true});</script><style id="los-theme">${css}</style>`;
}

/** 把注入段插进 HTML：<head> 后面；没有 <head> 就插在 <html> 后面，再没有就放最前。 */
function injectHtml(html, part) {
  const text = String(html || '');
  for (const re of [/<head(\s[^>]*)?>/i, /<html(\s[^>]*)?>/i]) {
    const m = re.exec(text);
    if (m) return text.slice(0, m.index + m[0].length) + part + text.slice(m.index + m[0].length);
  }
  const doctype = /^\s*<!doctype[^>]*>/i.exec(text);
  return doctype ? doctype[0] + part + text.slice(doctype[0].length) : part + text;
}

module.exports = {losBridge, TOKENS, themeCss, forwardableKey, injection, injectHtml};
