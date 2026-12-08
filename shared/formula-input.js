/* 通用公式输入：唯一源码。CommonJS / 独立 HTML / 工作台沙箱共用，不依赖课程、求解器或框架。 */
function createFormulaInput(root) {
  'use strict';
  const VERSION = '1.1.0';
  const escape = (s) => String(s).replace(/[&<>"']/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  function parse(source) {
    const s = String(source).replace(/π/g, 'pi').replace(/−/g, '-').replace(/×/g, '*').replace(/÷/g, '/').replace(/√/g, 'sqrt').replace(/（/g, '(').replace(/）/g, ')').trim();
    if (!s || s.length > 512) throw Error('请填完整的式子');
    let i = 0, depth = 0;
    const peek = () => { while (/\s/.test(s[i] || '') && i < s.length) i++; return s[i]; };
    const bad = () => { throw Error('式子还没写完整，或含不支持的符号'); };
    function atom() {
      if (++depth > 48) bad();
      let n; const c = peek();
      if (c === '(') { i++; n = expr(); if (peek() !== ')') bad(); i++; n = {t: 'par', a: n}; }
      else {
        let m = /^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/.exec(s.slice(i));
        if (m) { i += m[0].length; n = {t: 'num', v: m[0]}; }
        else {
          m = /^[a-zA-Z]+(?:10)?/.exec(s.slice(i)); if (!m) bad();
          const name = m[0].toLowerCase(); i += m[0].length;
          if (m[0] === 'O') throw Error('大 O 与小 o 含义不同，小 o 请用小写 o');
          if (['sqrt', 'cbrt', 'sin', 'cos', 'tan', 'ln', 'log10', 'exp', 'abs', 'o'].includes(name)) {
            if (peek() !== '(') bad(); i++; const a = expr(); if (peek() !== ')') bad(); i++; n = {t: 'fn', f: name, a};
          } else if (['pi', 'e', 'i', 'x', 'y', 'z', 'n', 'k', 'theta', 'alpha', 'beta'].includes(name)) n = {t: 'sym', v: name};
          else bad();
        }
      }
      depth--; return n;
    }
    function power() { const a = atom(); if (peek() === '^') { i++; return {t: 'pow', a, b: unary()}; } return a; }
    function unary() { const c = peek(); if (c === '+' || c === '-') { if (++depth > 48) bad(); i++; const n = unary(); depth--; return c === '-' ? {t: 'neg', a: n} : n; } return power(); }
    function term() {
      let n = unary();
      for (;;) {
        const c = peek();
        if (c === '*' || c === '/') { i++; n = {t: c === '*' ? 'mul' : 'div', a: n, b: unary()}; }
        else if (c && /[a-zA-Z(\d.]/.test(c)) n = {t: 'mul', a: n, b: unary()};
        else return n;
      }
    }
    function expr() { let n = term(); while (peek() === '+' || peek() === '-') { const op = s[i++]; n = {t: 'add', op, a: n, b: term()}; } return n; }
    const tree = expr(); if (peek() != null) bad(); return tree;
  }
  function value(n) {
    switch (n.t) {
      case 'num': return Number(n.v);
      case 'sym': return n.v === 'pi' ? Math.PI : n.v === 'e' ? Math.E : NaN;
      case 'par': return value(n.a);
      case 'neg': return -value(n.a);
      case 'add': return value(n.a) + (n.op === '+' ? 1 : -1) * value(n.b);
      case 'mul': return value(n.a) * value(n.b);
      case 'div': return value(n.a) / value(n.b);
      case 'pow': return Math.pow(value(n.a), value(n.b));
      case 'fn': {
        if (n.f === 'o') throw Error('小 o 是渐近余项，不能作为数值计算');
        return ({sqrt: Math.sqrt, cbrt: Math.cbrt, sin: Math.sin, cos: Math.cos, tan: Math.tan, ln: Math.log, log10: Math.log10, exp: Math.exp, abs: Math.abs})[n.f](value(n.a));
      }
      default: return NaN;
    }
  }
  const bare = (n) => n.t === 'par' ? n.a : n;
  function tex(n) {
    switch (n.t) {
      case 'num': { const m = /^(.+)[eE]([+-]?\d+)$/.exec(n.v); return m ? m[1] + '\\times 10^{' + Number(m[2]) + '}' : n.v; }
      case 'sym': return ['pi', 'theta', 'alpha', 'beta'].includes(n.v) ? '\\' + n.v : n.v;
      case 'par': return '\\left(' + tex(n.a) + '\\right)';
      case 'neg': return '-' + tex(n.a);
      case 'add': return tex(n.a) + n.op + tex(n.b);
      case 'mul': return tex(n.a) + '\\cdot ' + tex(n.b);
      case 'div': return '\\frac{' + tex(bare(n.a)) + '}{' + tex(bare(n.b)) + '}';
      case 'pow': return '{' + tex(n.a) + '}^{' + tex(bare(n.b)) + '}';
      case 'fn': return n.f === 'sqrt' || n.f === 'cbrt' ? '\\sqrt' + (n.f === 'cbrt' ? '[3]' : '') + '{' + tex(n.a) + '}' : n.f === 'abs' ? '\\left|' + tex(n.a) + '\\right|' : (n.f === 'o' ? 'o' : '\\operatorname{' + n.f + '}') + '\\left(' + tex(n.a) + '\\right)';
      default: return '';
    }
  }
  function markup(n) {
    switch (n.t) {
      case 'num': return escape(n.v);
      case 'sym': return '<i>' + ({pi: 'π', theta: 'θ', alpha: 'α', beta: 'β'}[n.v] || n.v) + '</i>';
      case 'par': return '(' + markup(n.a) + ')';
      case 'neg': return '−' + markup(n.a);
      case 'add': return markup(n.a) + (n.op === '+' ? ' + ' : ' − ') + markup(n.b);
      case 'mul': return markup(n.a) + '·' + markup(n.b);
      case 'div': return '<span class="los-fi-frac sh-xf"><span class="sh-xn">' + markup(bare(n.a)) + '</span><span class="sh-xd">' + markup(bare(n.b)) + '</span></span>';
      case 'pow': return markup(n.a) + '<sup>' + markup(bare(n.b)) + '</sup>';
      case 'fn': return ['sqrt', 'cbrt'].includes(n.f) ? (n.f === 'sqrt' ? '√' : '∛') + '<span class="los-fi-rad">' + markup(n.a) + '</span>' : n.f + '(' + markup(n.a) + ')';
      default: return '';
    }
  }
  function calculate(s) { const v = value(parse(s)); if (!Number.isFinite(v)) throw Error('这里需要有限实数，请检查分母、根式或变量'); return Object.is(v, -0) ? 0 : v; }
  const CSS = `
.los-formula-pad{position:fixed;z-index:100000;box-sizing:border-box;width:min(360px,calc(100vw - 16px));max-height:calc(100vh - 16px);overflow:auto;padding:12px;border:1px solid var(--os-line,var(--background-modifier-border,#b4b4bb));border-radius:8px;background:var(--os-paper,var(--background-primary,#fff));color:var(--os-ink,var(--text-normal,#1c1c1e));box-shadow:0 6px 24px color-mix(in srgb,currentColor 16%,transparent);font:13px/1.4 var(--sans,var(--font-interface,sans-serif));}
.los-formula-pad[hidden],.los-fi-fab[hidden],.los-fi-source[hidden],.los-fi-apply[hidden],.los-fi-symbolic[hidden]{display:none!important}
.los-fi-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px}.los-fi-name{min-width:0;overflow-wrap:anywhere}.los-formula-pad .los-fi-head button{font-size:12px;padding:0 8px}
.los-fi-source{box-sizing:border-box;width:100%;height:32px;margin:0 0 8px;padding:4px 8px;border:1px solid var(--os-accent,var(--interactive-accent,#0062cc));background:transparent;color:inherit;font:15px var(--font-monospace,monospace)}
.los-fi-preview{display:flex;align-items:center;min-height:42px;margin-bottom:8px;padding:4px 10px;border-radius:4px;background:var(--os-soft,var(--background-secondary,#f2f2f7));overflow:auto;font:18px/1.5 KaTeX_Main,serif}.los-fi-preview .katex{font-size:1em}
.los-fi-grid{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:5px}.los-formula-pad .los-fi-key{box-sizing:border-box;min-width:0;min-height:32px;height:auto;margin:0;padding:0 4px;border:1px solid var(--os-line,var(--background-modifier-border,#b4b4bb));border-radius:4px;background:var(--os-paper,var(--background-primary,#fff));color:var(--os-ink,var(--text-normal,#1c1c1e));font:18px KaTeX_Main,serif;box-shadow:none;cursor:pointer}.los-formula-pad .los-fi-key:hover{background:var(--os-soft,var(--background-secondary,#f2f2f7));color:var(--os-accent,var(--interactive-accent,#0062cc));border-color:var(--os-accent,var(--interactive-accent,#0062cc))}.los-formula-pad .los-fi-key:focus-visible,.los-fi-toggle:focus-visible{outline:2px solid var(--os-accent,var(--interactive-accent,#0062cc));outline-offset:2px}
.los-fi-actions{display:grid;grid-template-columns:repeat(3,1fr) 1.5fr;gap:5px;margin-top:8px}.los-formula-pad .los-fi-actions button{font:14px var(--sans,var(--font-interface,sans-serif))}.los-fi-help{margin-top:8px;color:var(--os-muted,var(--text-muted,#68686d));font:11px/1.5 var(--sans,var(--font-interface,sans-serif))}.los-formula-pad .los-fi-apply{width:100%;margin-top:8px;font:13px var(--sans,var(--font-interface,sans-serif))}.los-fi-error{color:var(--os-danger,var(--text-error,#b42318))}
.los-fi-frac{display:inline-flex;flex-direction:column;vertical-align:middle;text-align:center;line-height:1.15;font-size:.85em}.los-fi-frac>span:first-child{border-bottom:1px solid currentColor;padding:0 .12em .08em}.los-fi-frac>span:last-child{padding:.08em .12em 0}.los-fi-rad{border-top:1px solid currentColor}
.los-fi-entry{position:relative;display:inline-block;vertical-align:middle;max-width:100%}.los-fi-toggle{position:absolute;right:5px;top:50%;transform:translateY(-50%);width:20px;height:23px;margin:0;padding:0;border:0;border-radius:3px;background:transparent;color:var(--os-muted,var(--text-muted,#68686d));font:15px var(--sans,var(--font-interface,sans-serif));box-shadow:none;cursor:pointer}.los-fi-toggle:disabled{display:none}.los-fi-toggle:hover{color:var(--os-accent,var(--interactive-accent,#0062cc));background:var(--os-soft,var(--background-secondary,#f2f2f7))}.los-fi-fab{position:fixed;z-index:99999;transform:none;width:26px;height:26px;border:1px solid var(--os-line,var(--background-modifier-border,#b4b4bb));background:var(--os-paper,var(--background-primary,#fff))}
`;
  let instance;
  function install(options = {}) {
    if (instance && !instance.disposed) { if (options.auto) instance.enableAuto(); return instance; }
    if (!root.document) throw Error('公式键盘需要 DOM');
    const doc = root.document;
    // 重复内嵌或桥接与页面同时加载，沿用同一个实例。
    if (doc.__losFormulaInput && !doc.__losFormulaInput.disposed) return doc.__losFormulaInput;
    const el = options.el || ((tag, attrs = {}, ...children) => {
      const e = doc.createElement(tag);
      for (const [k, v] of Object.entries(attrs)) {
        if (v == null) continue;
        if (k === 'class') e.className = v;
        else if (k === 'text') e.textContent = v;
        else if (k === 'html') e.innerHTML = v;
        else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
        else if (k === 'hidden' || k === 'disabled') e[k] = !!v;
        else e.setAttribute(k, v);
      }
      for (const c of children.flat()) if (c != null) e.append(c); return e;
    });
    let target = null, trigger = null, adapter = null, live = false, mode = 'number', lastInput = null, lastFrame = null, fabTarget = null, frameFocusTimer = 0, auto = !!options.auto;
    const sources = new WeakMap(), listeners = [];
    const listen = (e, type, fn, capture) => { e.addEventListener(type, fn, capture); listeners.push(() => e.removeEventListener(type, fn, capture)); };
    const style = el('style', {id: 'los-formula-input-style', text: CSS});
    (doc.head || doc.documentElement).append(style);
    const panel = el('section', {id: 'sh-formula-keyboard', class: 'los-formula-pad sh-mathpad', hidden: true, role: 'region', 'aria-label': '公式键盘'});
    const result = el('div', {class: 'los-fi-preview sh-mathpreview', 'aria-live': 'polite'});
    const name = el('span', {class: 'los-fi-name sh-mathname', text: '公式键盘'});
    const editor = el('input', {type: 'text', class: 'los-fi-source', 'aria-label': '要填入的数学式', autocomplete: 'off', spellcheck: 'false', hidden: true});
    const button = (label, key, title) => el('button', {type: 'button', class: 'los-fi-key sh-mathkey', 'data-math-key': key, text: label, title: title || label, 'aria-label': title || label, onclick: () => act(key)});
    const apply = button('填入当前空格', 'apply'); apply.classList.add('los-fi-apply'); apply.hidden = true;
    const symbolic = el('div', {class: 'los-fi-grid los-fi-symbolic', hidden: true, 'aria-label': '变量与小 o 余项'},
      ...[['x', 'x', '变量 x'], ['x²', 'x^2', 'x 的平方'], ['x³', 'x^3', 'x 的立方'], ['n', 'n', '阶数 n'], ['o(□)', 'little-o', '小 o 余项：填写括号内的比较项'], ['o(x)', 'o(x)', '插入小 o(x)']].map(([label, key, title]) => button(label, key, title)));
    symbolic.style.marginTop = '5px';
    const fab = el('button', {type: 'button', class: 'los-fi-toggle los-fi-fab', hidden: true, text: '⌨', title: '公式键盘', 'aria-label': '打开公式键盘', 'aria-controls': panel.id, 'aria-expanded': 'false'});
    const ensure = () => { if (!style.isConnected) (doc.head || doc.documentElement).append(style); if (!panel.isConnected) (doc.body || doc.documentElement).append(panel, fab); };
    const textInput = (e) => e && !e.disabled && !e.readOnly && (e.tagName === 'TEXTAREA' || (e.tagName === 'INPUT' && ['text', 'number', 'search', ''].includes(e.type)));
    const visible = (e) => !!e && e.isConnected && !!e.getClientRects().length;
    const eligible = (e) => {
      if (!textInput(e) || e.closest('.los-formula-pad,.sh-mathentry,[data-math-input="off"]') || e._mathButton || e.type === 'search') return false;
      return e.hasAttribute('data-math-input') || e.type === 'number' || /^(decimal|numeric)$/.test(e.inputMode) || e.hasAttribute('data-field') || /(?:sqrt|\bpi\b|公式|分数|数值)/i.test(e.placeholder || '');
    };
    const fieldMode = (e) => { const m = e.getAttribute('data-math-input'); return ['expression', 'latex', 'number'].includes(m) ? m : 'number'; };
    function close() { panel.hidden = true; if (trigger) trigger.setAttribute('aria-expanded', 'false'); target = null; trigger = null; adapter = null; }
    function dismiss() { const input = target, a = adapter; close(); if (input && input.isConnected) input.focus({preventScroll: true}); else if (a && a.focus) a.focus(); }
    function update() {
      const source = live ? target.value : editor.value;
      result.classList.remove('los-fi-error');
      try {
        const tree = parse(source);
        if (live && options.preview) result.innerHTML = options.preview(source) || escape(source);
        else if (root.katex && root.katex.renderToString) result.innerHTML = root.katex.renderToString(tex(tree), {throwOnError: false, trust: false});
        else result.innerHTML = markup(tree);
        if (!live && mode === 'number') { const v = calculate(source); result.append(el('span', {class: 'los-fi-help', text: ' ≈ ' + v})); }
        apply.disabled = false;
      } catch (e) { result.textContent = source ? e.message : '先点数字或符号'; result.classList.toggle('los-fi-error', !!source); apply.disabled = true; }
    }
    function position() {
      if (!fab.hidden && fabTarget && visible(fabTarget)) {
        const r = fabTarget.getBoundingClientRect(); fab.style.left = Math.max(4, Math.min(r.right + 4, root.innerWidth - 30)) + 'px'; fab.style.top = Math.max(4, Math.min(r.top, root.innerHeight - 30)) + 'px';
      }
      if (panel.hidden) return;
      if (target && (!visible(target) || target.disabled || target.readOnly)) { close(); return; }
      const b = panel.getBoundingClientRect();
      const r = target ? target.getBoundingClientRect() : {left: (root.innerWidth - b.width) / 2, top: 80, bottom: 80};
      panel.style.left = Math.max(8, Math.min(r.left, root.innerWidth - b.width - 8)) + 'px';
      panel.style.top = Math.max(8, Math.min(r.bottom + 8 + b.height <= root.innerHeight - 8 ? r.bottom + 8 : r.top - b.height - 8, root.innerHeight - b.height - 8)) + 'px';
    }
    function open(input, btn, settings = {}) {
      if (!textInput(input)) return false;
      if (target === input && !panel.hidden) { dismiss(); return true; }
      close(); ensure(); target = input; trigger = btn || fab; mode = settings.mode || fieldMode(input); live = mode === 'expression';
      input.focus({preventScroll: true});
      if (!live) {
        const old = sources.get(input); const selection = input.type === 'number' ? '' : input.value.slice(input.selectionStart, input.selectionEnd);
        editor.value = selection || (old && old.value === input.value ? old.source : input.value);
      }
      editor.hidden = live; apply.hidden = live; symbolic.hidden = mode === 'number'; panel.hidden = false; trigger.setAttribute('aria-expanded', 'true');
      name.textContent = '公式键盘 · ' + (input.getAttribute('aria-label') || input.name || '当前空格');
      update(); position(); if (!live) { editor.focus({preventScroll: true}); editor.select(); }
      return true;
    }
    function openEditor(a) {
      close(); ensure(); adapter = a; mode = a.mode || 'latex'; live = false; editor.value = a.value || ''; editor.hidden = false; apply.hidden = false; symbolic.hidden = mode === 'number'; panel.hidden = false;
      name.textContent = a.name || '公式键盘'; update(); position(); editor.focus(); editor.select();
    }
    function commit() {
      let output;
      try { output = mode === 'number' ? String(calculate(editor.value)) : mode === 'latex' ? tex(parse(editor.value)) : editor.value; } catch (e) { update(); return; }
      const input = target, a = adapter, source = editor.value;
      if (a) { close(); a.apply(output); if (a.focus) a.focus(); return; }
      if (!textInput(input) || !input.isConnected) { close(); return; }
      if (mode === 'latex' && input.type !== 'number') input.setRangeText(output, input.selectionStart, input.selectionEnd, 'end');
      else input.value = output;
      sources.set(input, {source, value: input.value});
      close(); input.dispatchEvent(new root.Event('input', {bubbles: true})); input.dispatchEvent(new root.Event('change', {bubbles: true}));
      if (input.isConnected) input.focus({preventScroll: true});
    }
    function put(text, start, end, a, b) {
      const input = live ? target : editor;
      input.setRangeText(text, start, end, 'end'); input.setSelectionRange(start + a, start + b);
      input.dispatchEvent(new root.Event('input', {bubbles: true}));
    }
    function act(key) {
      if (key === 'close') { dismiss(); return; }
      if (key === 'apply') { commit(); return; }
      if (!adapter && (!textInput(target) || !target.isConnected)) { close(); return; }
      const input = live ? target : editor; input.focus({preventScroll: true});
      let a = input.selectionStart, b = input.selectionEnd;
      const val = input.value, selected = val.slice(a, b);
      if (key === 'next') {
        const current = target;
        if (!live && !apply.disabled) commit();
        const fields = [...doc.querySelectorAll('input,textarea')].filter((e) => visible(e) && textInput(e) && (e._mathButton || eligible(e)));
        const next = fields[(fields.indexOf(current) + 1) % fields.length];
        if (next && next !== current) { close(); if (next._mathButton) next._mathButton.click(); else open(next); }
        return;
      }
      if (key === 'left' || key === 'right') { const pos = key === 'left' ? (a !== b ? a : Math.max(0, a - 1)) : (a !== b ? b : Math.min(val.length, b + 1)); input.setSelectionRange(pos, pos); return; }
      if (key === 'backspace') { if (a === b && a) { const m = /(?:sqrt|cbrt|pi|sin|cos|tan|ln|exp|abs|o)$/.exec(val.slice(0, a)); a -= m ? m[0].length : 1; } put('', a, b, 0, 0); return; }
      let text, caret, end;
      if (['sqrt', 'cbrt', 'sin', 'cos', 'tan', 'ln', 'exp', 'abs', 'paren', 'little-o'].includes(key)) { const fn = key === 'paren' ? '' : key === 'little-o' ? 'o' : key; text = fn + '(' + selected + ')'; caret = fn.length + 1; end = caret + selected.length; }
      else if (key === 'fraction') { text = '(' + selected + ')/()'; caret = selected ? text.length - 1 : 1; end = caret; }
      else if (key === 'power') { text = (selected ? '(' + selected + ')' : '') + '^()'; caret = text.length - 1; end = caret; }
      else { text = key; caret = end = text.length; }
      const left = val.slice(0, a), right = val.slice(b);
      if ((/^(?:[a-z]|\()/.test(text) && /(?:\d|pi|e|i|x|y|z|n|k|theta|alpha|beta|\))$/.test(left)) || (/^\d/.test(text) && /(?:pi|e|i|x|y|z|n|k|theta|alpha|beta|\))$/.test(left))) { text = '*' + text; caret++; end++; }
      if ((/(?:pi|e|\))$/.test(text) && /^(?:\d|[a-z]|\()/.test(right)) || (/\d$/.test(text) && /^(?:[a-z]|\()/.test(right))) text += '*';
      put(text, a, b, caret, end);
    }
    panel.append(el('div', {class: 'los-fi-head sh-mathhead'}, name, button('收起', 'close', '收起公式键盘（Esc）')), editor, result,
      el('div', {class: 'los-fi-grid sh-mathgrid'}, ...[['π', 'pi', '圆周率 π'], ['e', 'e', '自然常数 e'], ['√', 'sqrt', '平方根：选中内容可放进根号'], ['∛', 'cbrt', '立方根'], ['a/b', 'fraction', '分数：填分子，再点右箭头到分母'], ['xⁿ', 'power', '乘方：填写指数'],
        ['7', '7'], ['8', '8'], ['9', '9'], ['÷', '/'], ['(', '('], [')', ')'], ['4', '4'], ['5', '5'], ['6', '6'], ['×', '*'], ['+', '+'], ['−', '-'], ['1', '1'], ['2', '2'], ['3', '3'], ['0', '0'], ['.', '.'], ['( )', 'paren']].map(([label, key, title]) => button(label, key, title))), symbolic,
      el('div', {class: 'los-fi-actions sh-mathactions'}, button('←', 'left', '光标左移'), button('→', 'right', '光标右移'), button('⌫', 'backspace', '删除所选或光标前的内容'), button('下一空', 'next')), apply,
      el('div', {class: 'los-fi-help sh-mathhelp', text: '点 π、e 自动补乘号 · 选中内容可套根式 · Esc 收起'}));
    listen(editor, 'input', update);
    listen(editor, 'keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); commit(); } e.stopPropagation(); });
    listen(panel, 'keydown', (e) => e.stopPropagation());
    listen(panel, 'pointerdown', (e) => { if (e.target.closest('button')) e.preventDefault(); });
    listen(fab, 'pointerdown', (e) => e.preventDefault());
    listen(fab, 'click', (e) => { e.stopPropagation(); if (fabTarget) open(fabTarget, fab); });
    listen(doc, 'pointerdown', (e) => { if (!panel.hidden && !panel.contains(e.target) && e.target !== trigger && e.target !== target && !e.target.closest('.sh-mathentry')) close(); });
    listen(doc, 'input', (e) => { if (live && e.target === target) update(); }, true);
    listen(doc, 'focusin', (e) => {
      if (panel.contains(e.target) || e.target === trigger || e.target === fab) return;
      if (textInput(e.target) && !e.target.closest('.prompt,.suggestion-container')) { lastInput = e.target; lastFrame = null; }
      else if (e.target.tagName === 'IFRAME') { lastInput = null; lastFrame = e.target; }
      else if (e.target.closest('.cm-editor')) { lastInput = null; lastFrame = null; }
      if (!panel.hidden && e.target !== target) { if (e.target._mathButton && !e.target.disabled) e.target._mathButton.click(); else close(); }
      if (auto && eligible(e.target)) { ensure(); fabTarget = e.target; fab.hidden = false; position(); }
      else { fab.hidden = true; fabTarget = null; }
    });
    listen(doc, 'keydown', (e) => { if (e.key === 'Escape' && !panel.hidden) { e.preventDefault(); e.stopImmediatePropagation(); dismiss(); } }, true);
    listen(root, 'message', (e) => { if (root.parent !== root && e.source === root.parent && e.data && e.data.los === 1 && e.data.type === 'formula-input') instance.openLast(); });
    // 子框获得焦点不会在父文档冒泡 focusin；记录 window blur 后的 activeElement，供命令面板恢复目标。
    listen(root, 'blur', () => {
      root.clearTimeout(frameFocusTimer);
      frameFocusTimer = root.setTimeout(() => { const e = doc.activeElement; if (!instance.disposed && e && e.tagName === 'IFRAME') { lastFrame = e; lastInput = null; } }, 0);
    });
    listen(root, 'resize', position); listen(doc, 'scroll', position, true); listen(root, 'hashchange', () => { close(); fab.hidden = true; });
    const observer = new root.MutationObserver(() => { if (target && (!target.isConnected || target.disabled || target.readOnly)) close(); if (fabTarget && (!visible(fabTarget) || fabTarget.disabled || fabTarget.readOnly)) { fab.hidden = true; fabTarget = null; } });
    observer.observe(doc.documentElement, {subtree: true, childList: true, attributes: true, attributeFilter: ['disabled', 'readonly', 'hidden']});
    instance = {
      disposed: false, close, open, openEditor, enableAuto() { auto = true; },
      openLast() {
        if (doc.activeElement && doc.activeElement.tagName === 'IFRAME') { lastFrame = doc.activeElement; lastInput = null; }
        if (textInput(lastInput) && visible(lastInput)) return open(lastInput);
        if (lastFrame && visible(lastFrame) && lastFrame.contentWindow) { lastFrame.contentWindow.postMessage({los: 1, type: 'formula-input'}, '*'); return true; }
        return false;
      },
      attach(input, content) {
        const btn = el('button', {type: 'button', class: 'los-fi-toggle sh-mathtoggle', text: '⌨', title: '公式键盘', 'aria-label': '打开公式键盘：' + (input.getAttribute('aria-label') || '当前空格'), 'aria-controls': panel.id, 'aria-expanded': 'false', disabled: input.disabled || input.readOnly,
          onclick: (e) => { e.stopPropagation(); open(input, btn, {mode: 'expression'}); }});
        btn.addEventListener('pointerdown', (e) => e.preventDefault()); input._mathButton = btn;
        return el('span', {class: 'los-fi-entry sh-mathentry'}, content || input, btn);
      },
      dispose() { close(); root.clearTimeout(frameFocusTimer); observer.disconnect(); listeners.forEach((f) => f()); for (const box of doc.querySelectorAll('.los-fi-entry')) { const input = box.querySelector('input,textarea'); if (input && input._mathButton) { input._mathButton.remove(); delete input._mathButton; } } panel.remove(); fab.remove(); style.remove(); instance.disposed = true; if (doc.__losFormulaInput === instance) delete doc.__losFormulaInput; }
    };
    doc.__losFormulaInput = instance; return instance;
  }
  return {version: VERSION, parse, calculate, toLatex: (s) => tex(parse(s)), preview: (s) => markup(parse(s)), install};
}

if (typeof module !== 'undefined' && module.exports) module.exports = Object.assign(createFormulaInput(globalThis), {createFormulaInput});
else {
  globalThis.LOSFormulaInput = globalThis.LOSFormulaInput || createFormulaInput(globalThis);
  globalThis.LOSFormulaInput.install({auto: true});
}
