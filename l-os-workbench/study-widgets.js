"use strict";

/**
 * 研读（7.11.x L2 进阶层）：跨学科参数化物理/数学交互沙盘母版库。
 *
 * 六大通用母版：
 * 1. shear-cut-planes    连接件传力流与剪切面刀口仪（单剪 1 刀 / 对称双剪 2 刀 / 非对称超静定）
 * 2. oblique-projection  斜截面倾角 θ 投影与应力演化仪（旋转切面 + 偏心搬移力偶 + σ_n/τ_ns 双曲线）
 * 3. scale-limit-balance 微元尺度 h→0 量级天平与张量下标点选仪（柯西四面体 / 微分主部 vs 高阶项）
 * 4. beam-section-sweeper 杆梁截面位置 x 扫掠与 Q(x)、M(x) 内力图联动仪
 * 5. epsilon-delta-band  数学分析 ε–δ 邻域收缩与阈值反解推演仪
 * 6. phasor-transient    电工一阶 RC/RL 暂态响应与正弦稳态相量三角形演化仪
 *
 * 挂载优先级（study-flow-parser.js）：
 *   小节内联注释 <!-- 研读沙盘: <type> key=val --> / 伴生 JSON acts[i].widget
 *   > autoMatchWidget(act) 公式指纹自动嗅探
 *   > L1 静态 SVG 分镜舞台
 */

const { el, btn: domBtn } = require("../shared/dom");

const WIDGET_TYPES = [
  "shear-cut-planes",
  "oblique-projection",
  "scale-limit-balance",
  "beam-section-sweeper",
  "epsilon-delta-band",
  "phasor-transient",
  "force-composition",
  "moment-couple-shift",
];

const WIDGET_META = {
  "shear-cut-planes": {
    title: "交互沙盘 · 销钉传力流与剪切面刀口剖面",
    defaults: { F_kN: 12, d_mm: 10, defaultMode: "double" },
  },
  "oblique-projection": {
    title: "交互沙盘 · 斜截面角度 θ 与偏心搬移实时推演仪",
    defaults: { sigma0_MPa: 50, F_kN: 20, A_mm2: 400, defaultTheta: 30, showEccentric: true },
  },
  "scale-limit-balance": {
    title: "交互沙盘 · 柯西四面体三维投影与 h → 0 极限量级仪",
    defaults: { defaultH: 0.25, defaultTensor: "txy" },
  },
  "beam-section-sweeper": {
    title: "交互沙盘 · 杆梁截面位置 x 扫掠与内力图联动仪",
    defaults: { L_m: 6, q_kNm: 10, defaultX: 0.5 },
  },
  "epsilon-delta-band": {
    title: "交互沙盘 · 邻域带宽 ε 收缩与 δ(ε) 反解推演仪",
    defaults: { defaultEps: 0.3, x0: 1.0, L: 1.0 },
  },
  "phasor-transient": {
    title: "交互沙盘 · 一阶暂态响应曲线与正弦稳态相量仪",
    defaults: { defaultTau: 1.0, Us_V: 10 },
  },
  "force-composition": {
    title: "交互沙盘 · 汇交力三角形合成与正交分解推演仪",
    defaults: { P_N: 40, Q_N: 60, alphaP: 20, defaultTheta: 25 },
  },
  "moment-couple-shift": {
    title: "交互沙盘 · 瓦里农力矩分解与力平移等效推演仪",
    defaults: { F_N: 450, dx_m: 4.6, dy_m: 1.6, defaultAlpha: 55 },
  },
};

const OBJECT = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);

function coerceParamValue(raw) {
  const s = String(raw ?? "").trim();
  if (s === "true") return true;
  if (s === "false") return false;
  if (/^[+-]?\d+(?:\.\d+)?$/.test(s)) return Number(s);
  return s.replace(/^["']|["']$/g, "");
}

/**
 * 校验并归一化 JSON 配置中的 widget 字段。
 * 支持简写字符串 "oblique-projection" 或对象 { type, params?, title? }。
 */
function parseWidgetConfig(value, where = "widget") {
  if (typeof value === "string") {
    const type = value.trim();
    if (!WIDGET_META[type]) throw Error(`${where} 不支持沙盘类型「${type}」`);
    return { type, params: { ...WIDGET_META[type].defaults } };
  }
  if (!OBJECT(value)) throw Error(`${where} 必须是对象或沙盘类型字符串`);
  const allowed = ["type", "params", "title", "source", "line"];
  const extra = Object.keys(value).find((k) => !allowed.includes(k));
  if (extra) throw Error(`${where} 不支持字段「${extra}」`);
  if (typeof value.type !== "string" || !value.type.trim()) {
    throw Error(`${where}.type 必须是非空字符串`);
  }
  const type = value.type.trim();
  if (!WIDGET_META[type]) throw Error(`${where}.type 不支持沙盘类型「${type}」`);
  if (value.params !== undefined && !OBJECT(value.params)) {
    throw Error(`${where}.params 必须是对象`);
  }
  if (value.title !== undefined && (typeof value.title !== "string" || !value.title.trim())) {
    throw Error(`${where}.title 必须是非空字符串`);
  }
  const normParams = { ...WIDGET_META[type].defaults };
  if (value.params) {
    for (const [k, v] of Object.entries(value.params)) {
      if (v !== undefined && v !== null) {
        normParams[k] = typeof v === "string" && /^[+-]?\d+(?:\.\d+)?$/.test(v.trim()) ? Number(v) : v;
      }
    }
    // 兼容简写别名（如 L -> L_m, q -> q_kNm, F -> F_kN, d -> d_mm, theta -> defaultTheta, h -> defaultH, eps -> defaultEps, tau -> defaultTau）
    if (normParams.L !== undefined && value.params.L_m === undefined) normParams.L_m = Number(normParams.L);
    if (normParams.q !== undefined && value.params.q_kNm === undefined) normParams.q_kNm = Number(normParams.q);
    if (normParams.F !== undefined && value.params.F_kN === undefined) normParams.F_kN = Number(normParams.F);
    if (normParams.d !== undefined && value.params.d_mm === undefined) normParams.d_mm = Number(normParams.d);
    if (normParams.sigma0 !== undefined && value.params.sigma0_MPa === undefined) normParams.sigma0_MPa = Number(normParams.sigma0);
    if (normParams.theta !== undefined && value.params.defaultTheta === undefined) normParams.defaultTheta = Number(normParams.theta);
    if (normParams.h !== undefined && value.params.defaultH === undefined) normParams.defaultH = Number(normParams.h);
    if (normParams.eps !== undefined && value.params.defaultEps === undefined) normParams.defaultEps = Number(normParams.eps);
    if (normParams.tau !== undefined && value.params.defaultTau === undefined) normParams.defaultTau = Number(normParams.tau);
  }
  const out = { type, params: normParams };
  if (value.title) out.title = value.title.trim();
  if (value.source) out.source = value.source;
  if (Number.isInteger(value.line)) out.line = value.line;
  return out;
}

const DIRECTIVE_RE = /^\s*<!--\s*(?:研读沙盘|study-widget)\s*[:：]\s*([A-Za-z0-9_-]+)((?:\s+[A-Za-z0-9_]+\s*=\s*[^\s>-]+)*)\s*-->\s*$/;

/**
 * 解析单行或段落中的 `<!-- 研读沙盘: <type> key=val ... -->` 内联指令。
 */
function parseWidgetDirective(text, lineOffset = 0) {
  const lines = String(text || "").split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const m = DIRECTIVE_RE.exec(lines[i]);
    if (!m) continue;
    const type = m[1].trim();
    const rawArgs = (m[2] || "").trim();
    const params = {};
    if (rawArgs) {
      for (const tok of rawArgs.split(/\s+/)) {
        const eq = tok.indexOf("=");
        if (eq > 0) {
          const k = tok.slice(0, eq).trim();
          const v = tok.slice(eq + 1).trim();
          params[k] = coerceParamValue(v);
        }
      }
    }
    return parseWidgetConfig({ type, params, source: "comment", line: lineOffset + i }, `第 ${lineOffset + i + 1} 行研读沙盘注释`);
  }
  return null;
}

/**
 * 在整篇笔记的阅读器块（跳过代码围栏与数学块）中扫描所有内联沙盘注释。
 */
function scanNoteDirectives(doc, lines) {
  const directives = [];
  if (!doc || !Array.isArray(doc.blocks)) return directives;
  for (const b of doc.blocks) {
    if (b.type !== "para") continue;
    for (let i = b.start; i <= b.end; i++) {
      const hit = parseWidgetDirective(lines[i], i);
      if (hit) directives.push(hit);
    }
  }
  return directives;
}

function extractNumber(text, regex, fallback) {
  const m = regex.exec(text);
  if (!m) return fallback;
  const n = Number(m[1]);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

/**
 * 通道 A：根据幕标题与步骤公式指纹自动嗅探匹配的沙盘母版（零配置自动生效）。
 */
function autoMatchWidget(act) {
  if (!act || (act.kind && act.kind !== "core")) return null;
  const items = Array.isArray(act.items) ? act.items : [];
  const title = String(act.title || "");
  const heads = items.map((it) => String(it.step?.parts?.head || it.step?.raw?.label || "")).join(" ");
  const headText = `${title} ${heads}`;
  const bodyText = items.map((it) => String(it.step?.raw?.markdown || it.step?.parts?.body || "")).join("\n");
  const fullText = `${headText}\n${bodyText}`;

  // 1. scale-limit-balance（柯西四面体 / 微元体积面积比 / 佩亚诺余项阶数天平）
  // 放在 oblique-projection 之前，避免柯西四面体末尾「回验例 3」的 \cos^2\theta 误抢
  if (
    /柯西|四面体/.test(headText) ||
    (/\\Delta\s*V/.test(fullText) && /\\Delta\s*S/.test(fullText) && /\\frac\s*\{1\}\s*\{3\}|h\s*\/\s*3|h\s*\\to\s*0/.test(fullText)) ||
    (/佩亚诺|Peano|线性主部/i.test(headText) && /o\s*\(\s*(?:\\Delta\s*x|h|x)\s*\)/.test(fullText))
  ) {
    return parseWidgetConfig({
      type: "scale-limit-balance",
      params: { defaultH: 0.25 },
      source: "auto",
    });
  }

  // 2. oblique-projection（斜截面应力与面积双重投影）
  if (
    /斜截面|斜切面/.test(headText) ||
    (/\\cos\^2\s*\\theta/.test(fullText) && (/\\sin\s*\\theta\s*\\cos\s*\\theta|A_\\theta/.test(fullText) || /\\sigma_n/.test(fullText)))
  ) {
    const F_kN = extractNumber(fullText, /F\s*=\s*(\d+(?:\.\d+)?)\s*(?:\\mathrm\{|\\text\{)?\s*kN/i, 20);
    const A_mm2 = extractNumber(fullText, /A\s*=\s*(\d+(?:\.\d+)?)\s*(?:\\mathrm\{|\\text\{)?\s*mm/i, 400);
    const sigmaDirect = extractNumber(fullText, /F\s*\/\s*A\s*=\s*(\d+(?:\.\d+)?)/, 0);
    const sigma0_MPa = sigmaDirect || Math.round((F_kN * 1000) / A_mm2) || 50;
    const defaultTheta = extractNumber(fullText, /\\theta\s*=\s*(\d+(?:\.\d+)?)\s*(?:\^\\circ|°)/, 30);
    return parseWidgetConfig({
      type: "oblique-projection",
      params: { sigma0_MPa, F_kN, A_mm2, defaultTheta, showEccentric: true },
      source: "auto",
    });
  }

  // 3. shear-cut-planes（连接件单剪/双剪与剪切面计数）
  if (
    /单剪|双剪|剪切面/.test(headText) ||
    (/(?:销钉|螺栓|铆钉|连接)/.test(headText) && /单剪|双剪|剪切面|\\tau_\{?\\mathrm\{av\}|\bA_s\b/.test(fullText))
  ) {
    const F_kN = extractNumber(fullText, /F\s*=\s*(\d+(?:\.\d+)?)\s*(?:\\mathrm\{|\\text\{)?\s*kN/i, 12);
    const d_mm = extractNumber(fullText, /d\s*=\s*(\d+(?:\.\d+)?)\s*(?:\\mathrm\{|\\text\{)?\s*mm/i, 10);
    return parseWidgetConfig({
      type: "shear-cut-planes",
      params: { F_kN, d_mm, defaultMode: "double" },
      source: "auto",
    });
  }

  // 4. beam-section-sweeper（静定梁/刚架截面内力与剪力图、弯矩图）
  if (
    /剪力图|弯矩图|内力图|截面内力与弯矩/.test(headText) ||
    (/剪力|弯矩/.test(headText) && /Q\s*\(\s*x\s*\)|M\s*\(\s*x\s*\)|V\s*\(\s*x\s*\)/.test(fullText))
  ) {
    const L_m = extractNumber(fullText, /L\s*=\s*(\d+(?:\.\d+)?)\s*(?:\\mathrm\{|\\text\{)?\s*m\b/i, 6);
    const q_kNm = extractNumber(fullText, /q\s*=\s*(\d+(?:\.\d+)?)/i, 10);
    return parseWidgetConfig({
      type: "beam-section-sweeper",
      params: { L_m, q_kNm, defaultX: 0.5 },
      source: "auto",
    });
  }

  // 5. epsilon-delta-band（数学分析 ε-δ 极限或 ε-N 数列收敛邻域）
  if (
    (/极限|连续|收敛|邻域/.test(headText) && /\\varepsilon|\\epsilon/.test(fullText) && /\\delta|\\exists\s*N/.test(fullText)) ||
    /\\forall\s*\\varepsilon[\s\S]{0,80}\\exists\s*(?:\\delta|N)/.test(fullText)
  ) {
    return parseWidgetConfig({
      type: "epsilon-delta-band",
      params: { defaultEps: 0.3, x0: 1.0, L: 1.0 },
      source: "auto",
    });
  }

  // 6. phasor-transient（电工学一阶 RC/RL 暂态或正弦稳态相量）
  if (
    (/暂态|一阶电路|时间常数|充放电|RC|RL/.test(headText) && /\\tau\s*=|e\^\{?\s*-\s*t\s*\/\s*\\tau|时间常数/.test(fullText)) ||
    (/相量|正弦稳态|阻抗|功率因数/.test(headText) && /\\dot\s*[UI]|\\vec\s*[UI]|\\varphi|阻抗/.test(fullText))
  ) {
    const defaultTau = extractNumber(fullText, /\\tau\s*=\s*(\d+(?:\.\d+)?)/, 1.0);
    const Us_V = extractNumber(fullText, /U_s\s*=\s*(\d+(?:\.\d+)?)/, 10);
    return parseWidgetConfig({
      type: "phasor-transient",
      params: { defaultTau, Us_V },
      source: "auto",
    });
  }

  // 7. moment-couple-shift（力对点之矩、瓦里农定理、力偶与力平移等效）
  if (
    /力矩|瓦里农|Varignon|力偶|力平移|力的平移|力系简化|主矢与主矩|悬臂梁.*矩/i.test(headText) ||
    (/\\vec\s*M_O|\\vec\s*r\s*\\times\s*\\vec\s*F/.test(fullText) && /瓦里农|力偶|平移|力臂/.test(fullText))
  ) {
    const F_N = extractNumber(fullText, /F\s*=\s*(\d+(?:\.\d+)?)\s*(?:\\mathrm\{|\\text\{)?\s*N/i, 450);
    const defaultAlpha = extractNumber(fullText, /(?:\\alpha|夹角|成)\s*=?\s*(\d+(?:\.\d+)?)\s*(?:\^\\circ|°)/, 55);
    return parseWidgetConfig({
      type: "moment-couple-shift",
      params: { F_N, dx_m: 4.6, dy_m: 1.6, defaultAlpha },
      source: "auto",
    });
  }

  // 8. force-composition（汇交力平行四边形/三角形合成、正弦余弦定理、直角坐标分解与节点平衡）
  if (
    /力的合成|平行四边形法则|三角形法则|求合力|反求.*分力|驳船|直角坐标分解|分量合成|质点.*平衡|双索吊重/.test(headText) ||
    (/\\hat\s*B\s*=\s*180/.test(fullText) || (/R_x\s*=\s*\\sum\s*F_x/.test(fullText) && /R_y\s*=\s*\\sum\s*F_y/.test(fullText)))
  ) {
    const P_N = extractNumber(fullText, /P\s*=\s*(\d+(?:\.\d+)?)\s*(?:\\mathrm\{|\\text\{)?\s*N/i, 40);
    const Q_N = extractNumber(fullText, /Q\s*=\s*(\d+(?:\.\d+)?)\s*(?:\\mathrm\{|\\text\{)?\s*N/i, 60);
    return parseWidgetConfig({
      type: "force-composition",
      params: { P_N, Q_N, alphaP: 20, defaultTheta: 25 },
      source: "auto",
    });
  }

  return null;
}

/**
 * 按优先级合并本幕的沙盘配置：
 * 内联注释 / JSON 显式声明 > autoMatchWidget(act) 自动嗅探 > null (回退 L1 静态分镜)
 */
function resolveActWidget(act, { customWidget = null, commentWidget = null } = {}) {
  if (customWidget && commentWidget) {
    const c = parseWidgetConfig(customWidget);
    const m = parseWidgetConfig(commentWidget);
    const sameType = c.type === m.type;
    return parseWidgetConfig({
      type: c.type,
      title: c.title || (sameType ? m.title : undefined),
      params: sameType ? { ...m.params, ...c.params } : c.params,
      source: "config",
    });
  }
  if (customWidget) {
    return parseWidgetConfig({ ...parseWidgetConfig(customWidget), source: "config" });
  }
  if (commentWidget) {
    return parseWidgetConfig({ ...parseWidgetConfig(commentWidget), source: "comment" });
  }
  return autoMatchWidget(act);
}

// ============================================================================
// 视图层渲染：8 个参数化交互沙盘母版（DOM + 动态 SVG）
// ============================================================================

const btn = (parent, label, action, cls = "") =>
  domBtn(parent, label, action, `os-sd-btn ${cls}`.trim());

function renderReadouts(parent, items) {
  const grid = el(parent, "div", "os-sf-wg-readouts");
  for (const r of items) {
    const cell = el(grid, "div", `os-sf-wg-ro${r.hl ? " is-hl" : ""}`);
    el(cell, "div", "os-sf-wg-rok", r.k);
    el(cell, "div", "os-sf-wg-rov", r.v);
  }
  return grid;
}

function mountSvg(parent, svgMarkup) {
  const wrap = el(parent, "div", "os-sf-wg-svg");
  wrap.innerHTML = svgMarkup;
  return wrap;
}

/** 1. 连接件传力流与剪切面刀口仪（shear-cut-planes） */
function renderShearCutPlanes(card, widget, st, isChallenge, update) {
  const F_kN = Number(widget.params?.F_kN ?? 12);
  const d_mm = Number(widget.params?.d_mm ?? 10);
  const As = Math.PI * (d_mm / 2) * (d_mm / 2);
  const tau1 = (F_kN * 1000) / As;
  const tau2 = (F_kN * 1000) / (2 * As);
  const mode = st.pinMode || widget.params?.defaultMode || "double";

  const hd = el(card, "div", "os-sf-wg-hd");
  el(hd, "span", "os-sf-wg-title", widget.title || WIDGET_META["shear-cut-planes"].title);
  el(hd, "span", `os-sf-wg-sub${isChallenge ? " is-lock" : " is-ok"}`, isChallenge ? "🔒 答前隐藏公式结果" : "✓ 已解锁全量读数");

  const ctrl = el(card, "div", "os-sf-wg-ctrl");
  el(ctrl, "span", "os-sf-wg-lbl", "连接构型：");
  const group = el(ctrl, "div", "os-sf-wg-presets");
  for (const [key, text] of [
    ["single", "两板单剪 (1刀)"],
    ["double", "对称双剪 (2刀)"],
    ["asym", "非对称双剪 (Q₁≠Q₂)"],
  ]) {
    const b = btn(group, text, () => { st.pinMode = key; update(); }, `os-sf-wg-pbtn${mode === key ? " is-on" : ""}`);
    b.setAttribute("aria-pressed", String(mode === key));
  }

  const singleTauTxt = isChallenge ? "τ_av = ? (待解锁)" : `τ_av = F / A_s = ${tau1.toFixed(1)} MPa`;
  const doubleTauTxt = mode === "asym"
    ? "需变形协调方程定比例"
    : isChallenge
    ? "τ_av = ? (待解锁)"
    : `τ_av = F / (2A_s) = ${tau2.toFixed(1)} MPa`;
  const halfForce = (F_kN / 2).toFixed(0);

  mountSvg(card, `<svg viewBox="0 0 440 205" style="width:100%;height:auto;display:block">
    <defs>
      <marker id="wg-arr-r" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
        <path d="M 0 1 L 10 5 L 0 9 z" fill="#C8322B"/>
      </marker>
      <marker id="wg-arr-b" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
        <path d="M 0 1 L 10 5 L 0 9 z" fill="#0E7490"/>
      </marker>
    </defs>
    <g opacity="${mode === "single" ? "1" : "0.55"}">
      <text x="105" y="19" text-anchor="middle" font-family="sans-serif" font-size="11" font-weight="bold" fill="#18181B">2A 两板搭接（单剪：1 个剪切面）</text>
      <rect x="35" y="54" width="110" height="26" fill="#E5E7EB" stroke="#374151" stroke-width="1.2"/>
      <rect x="75" y="80" width="110" height="26" fill="#E5E7EB" stroke="#374151" stroke-width="1.2"/>
      <rect x="98" y="42" width="24" height="76" rx="2" fill="#CBD5E1" stroke="#18181B" stroke-width="1.4"/>
      <line x1="88" y1="80" x2="132" y2="80" stroke="#C8322B" stroke-width="2.5" stroke-dasharray="4,3"/>
      <circle cx="110" cy="80" r="3.5" fill="#C8322B"/>
      <line x1="35" y1="67" x2="8" y2="67" stroke="#C8322B" stroke-width="2" marker-end="url(#wg-arr-r)"/>
      <text x="16" y="60" font-family="serif" font-style="italic" font-size="11.5" fill="#C8322B">F=${F_kN}kN</text>
      <line x1="185" y1="93" x2="212" y2="93" stroke="#C8322B" stroke-width="2" marker-end="url(#wg-arr-r)"/>
      <text x="192" y="86" font-family="serif" font-style="italic" font-size="11.5" fill="#C8322B">F</text>
      <text x="110" y="140" text-anchor="middle" font-family="sans-serif" font-size="10.5" fill="#0E7490" font-weight="bold">切面数 n = 1 · Q = F = ${F_kN} kN</text>
      <text x="110" y="157" text-anchor="middle" font-family="monospace" font-size="10.5" fill="#18181B">${singleTauTxt}</text>
      <text x="110" y="174" text-anchor="middle" font-family="sans-serif" font-size="10" fill="#B45309">⚠ 上下两力偏心 e，销钉兼受弯曲</text>
    </g>
    <line x1="222" y1="12" x2="222" y2="192" stroke="#E5E7EB" stroke-width="1"/>
    <g opacity="${mode !== "single" ? "1" : "0.55"}">
      <text x="332" y="19" text-anchor="middle" font-family="sans-serif" font-size="11" font-weight="bold" fill="#0062CC">2B 三板叉耳（双剪：2 个剪切面）</text>
      <rect x="295" y="42" width="95" height="21" fill="#E5E7EB" stroke="#374151" stroke-width="1.2"/>
      <rect x="255" y="63" width="105" height="28" fill="#DBEAFE" stroke="#0062CC" stroke-width="1.3"/>
      <rect x="295" y="91" width="95" height="21" fill="#E5E7EB" stroke="#374151" stroke-width="1.2"/>
      <rect x="318" y="33" width="24" height="88" rx="2" fill="#CBD5E1" stroke="#18181B" stroke-width="1.4"/>
      <line x1="308" y1="63" x2="352" y2="63" stroke="#C8322B" stroke-width="2.5" stroke-dasharray="4,3"/>
      <line x1="308" y1="91" x2="352" y2="91" stroke="#C8322B" stroke-width="2.5" stroke-dasharray="4,3"/>
      <circle cx="330" cy="63" r="3.5" fill="#C8322B"/>
      <circle cx="330" cy="91" r="3.5" fill="#C8322B"/>
      <line x1="255" y1="77" x2="230" y2="77" stroke="#C8322B" stroke-width="2" marker-end="url(#wg-arr-r)"/>
      <text x="235" y="70" font-family="serif" font-style="italic" font-size="11.5" fill="#C8322B">F</text>
      <line x1="390" y1="52" x2="418" y2="52" stroke="#0E7490" stroke-width="2" marker-end="url(#wg-arr-b)"/>
      <text x="394" y="45" font-family="sans-serif" font-size="10.5" fill="#0E7490">${mode === "asym" ? "Q₁≠F/2" : `F/2=${halfForce}kN`}</text>
      <line x1="390" y1="102" x2="418" y2="102" stroke="#0E7490" stroke-width="2" marker-end="url(#wg-arr-b)"/>
      <text x="394" y="116" font-family="sans-serif" font-size="10.5" fill="#0E7490">${mode === "asym" ? "Q₂≠F/2" : `F/2=${halfForce}kN`}</text>
      <text x="332" y="140" text-anchor="middle" font-family="sans-serif" font-size="10.5" fill="#0062CC" font-weight="bold">切面数 n = 2 · ${mode === "asym" ? "Q₁ + Q₂ = F (超静定)" : `Q₁ = Q₂ = F/2 = ${halfForce} kN`}</text>
      <text x="332" y="157" text-anchor="middle" font-family="monospace" font-size="10.5" fill="#18181B">${doubleTauTxt}</text>
      <text x="332" y="174" text-anchor="middle" font-family="sans-serif" font-size="10" fill="#157347">✓ 对称双剪每面平均剪应力减半</text>
    </g>
  </svg>`);

  renderReadouts(card, [
    { k: "总拉力 F", v: `${F_kN.toFixed(1)} kN` },
    { k: "单面面积 A_s", v: `${As.toFixed(1)} mm²` },
    { k: "有效剪切面数", v: mode === "single" ? "1 面" : "2 面", hl: true },
    {
      k: "每面平均 τ_av",
      v: isChallenge ? "待解锁" : mode === "single" ? `${tau1.toFixed(1)} MPa` : mode === "double" ? `${tau2.toFixed(1)} MPa` : "待定",
      hl: true,
    },
  ]);
}

/** 2. 斜截面角度 θ 与偏心搬移实时推演仪（oblique-projection） */
function renderObliqueProjection(card, widget, st, isChallenge, update) {
  const sigma0 = Number(widget.params?.sigma0_MPa ?? 50);
  if (st.theta === undefined) st.theta = Number(widget.params?.defaultTheta ?? 30);

  const hd = el(card, "div", "os-sf-wg-hd");
  el(hd, "span", "os-sf-wg-title", widget.title || WIDGET_META["oblique-projection"].title);
  el(hd, "span", `os-sf-wg-sub${isChallenge ? " is-lock" : " is-ok"}`, isChallenge ? "🔒 答前隐藏公式结果" : "✓ 已解锁全量读数");

  const ctrl = el(card, "div", "os-sf-wg-ctrl");
  const sw = el(ctrl, "div", "os-sf-wg-slider");
  const lbl = el(sw, "span", "os-sf-wg-lbl");
  const slider = el(sw, "input");
  slider.type = "range";
  slider.min = "0";
  slider.max = "80";
  slider.step = "5";
  slider.value = String(st.theta);
  slider.setAttribute("aria-label", "法线倾角 θ");

  const group = el(ctrl, "div", "os-sf-wg-presets");
  const presetBtns = [0, 30, 45, 60].map((ang) => {
    const b = btn(group, `${ang}°`, () => {
      st.theta = ang;
      slider.value = String(ang);
      syncBody();
    }, `os-sf-wg-pbtn${Number(st.theta) === ang ? " is-on" : ""}`);
    return { ang, b };
  });

  const bodyWrap = el(card, "div", "os-sf-wg-body");

  function syncBody() {
    const theta = Number(st.theta);
    lbl.innerHTML = `法线倾角 <b>θ = ${theta}°</b>`;
    for (const { ang, b } of presetBtns) {
      b.classList.toggle("is-on", theta === ang);
      b.setAttribute("aria-pressed", String(theta === ang));
    }
    const rad = (theta * Math.PI) / 180;
    const cos = Math.cos(rad), sin = Math.sin(rad);
    const sn = (sigma0 * cos * cos).toFixed(2);
    const tns = (sigma0 * sin * cos).toFixed(2);
    const aRatio = (1 / cos).toFixed(2);

    const halfH = 26;
    const dx = Math.min(46, halfH * Math.tan(rad));
    const nx = (42 * cos).toFixed(1), ny = (-42 * sin).toFixed(1);
    const sx = (34 * sin).toFixed(1), sy = (34 * cos).toFixed(1);
    const cx = (45 + (theta / 90) * 350).toFixed(1);
    const cySigma = (110 - cos * cos * 80).toFixed(1);
    const cyTau = (110 - sin * cos * 80).toFixed(1);

    const curveSigma = Array.from({ length: 46 }, (_, idx) => {
      const a = idx * 2;
      const r = (a * Math.PI) / 180;
      const x = (45 + (a / 90) * 350).toFixed(1);
      const y = (110 - Math.pow(Math.cos(r), 2) * 80).toFixed(1);
      return `${idx === 0 ? "M" : "L"}${x} ${y}`;
    }).join(" ");

    const curveTau = Array.from({ length: 46 }, (_, idx) => {
      const a = idx * 2;
      const r = (a * Math.PI) / 180;
      const x = (45 + (a / 90) * 350).toFixed(1);
      const y = (110 - Math.sin(r) * Math.cos(r) * 80).toFixed(1);
      return `${idx === 0 ? "M" : "L"}${x} ${y}`;
    }).join(" ");

    bodyWrap.replaceChildren();
    mountSvg(bodyWrap, `<svg viewBox="0 0 440 156" style="width:100%;height:auto;display:block">
      <defs>
        <marker id="wg-ob-r" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M 0 1 L 10 5 L 0 9 z" fill="#C8322B"/>
        </marker>
        <marker id="wg-ob-t" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M 0 1 L 10 5 L 0 9 z" fill="#0E7490"/>
        </marker>
        <marker id="wg-ob-b" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M 0 1 L 10 5 L 0 9 z" fill="#0062CC"/>
        </marker>
      </defs>
      <text x="12" y="17" font-family="sans-serif" font-size="10.5" font-weight="bold" fill="#374151">图 7–9 合一动态沙盘：左段截体 + 斜切面 (θ=${theta}°) + 力三角形闭合</text>
      <line x1="25" y1="76" x2="310" y2="76" stroke="#9CA3AF" stroke-width="1" stroke-dasharray="4,4"/>
      <polygon points="45,50 ${(175 - dx).toFixed(1)},50 ${(175 + dx).toFixed(1)},102 45,102" fill="#F3F4F6" stroke="#18181B" stroke-width="1.5"/>
      <line x1="${(175 - dx).toFixed(1)}" y1="50" x2="${(175 + dx).toFixed(1)}" y2="102" stroke="#0062CC" stroke-width="3"/>
      <circle cx="175" cy="76" r="3.2" fill="#18181B"/>
      <text x="163" y="71" font-family="serif" font-style="italic" font-size="11.5" font-weight="bold">O</text>
      <line x1="45" y1="76" x2="10" y2="76" stroke="#C8322B" stroke-width="2" marker-end="url(#wg-ob-r)"/>
      <text x="14" y="69" font-family="serif" font-style="italic" font-size="12" font-weight="bold" fill="#C8322B">F</text>
      <line x1="175" y1="76" x2="${(175 + Number(nx)).toFixed(1)}" y2="${(76 + Number(ny)).toFixed(1)}" stroke="#0E7490" stroke-width="2" marker-end="url(#wg-ob-t)"/>
      <text x="${(180 + Number(nx)).toFixed(1)}" y="${(78 + Number(ny)).toFixed(1)}" font-family="sans-serif" font-size="10.5" font-weight="bold" fill="#0E7490">F_n (沿 n)</text>
      <line x1="175" y1="76" x2="${(175 + Number(sx)).toFixed(1)}" y2="${(76 + Number(sy)).toFixed(1)}" stroke="#0062CC" stroke-width="2" marker-end="url(#wg-ob-b)"/>
      <text x="${(180 + Number(sx)).toFixed(1)}" y="${(82 + Number(sy)).toFixed(1)}" font-family="sans-serif" font-size="10.5" font-weight="bold" fill="#0062CC">F_s (沿 s)</text>
      <line x1="175" y1="76" x2="222" y2="76" stroke="#C8322B" stroke-width="1.8" stroke-dasharray="3,2" marker-end="url(#wg-ob-r)"/>
      <text x="225" y="79" font-family="sans-serif" font-size="10" font-weight="bold" fill="#C8322B">合力 N=F</text>
      <g>
        <line x1="175" y1="76" x2="175" y2="126" stroke="#6B7280" stroke-width="1" stroke-dasharray="2,2"/>
        <circle cx="175" cy="126" r="2.8" fill="#0E7490"/>
        <text x="148" y="130" font-family="serif" font-style="italic" font-size="11" fill="#0E7490">P (偏心 e)</text>
        <line x1="175" y1="126" x2="222" y2="126" stroke="#0E7490" stroke-width="1.8" marker-end="url(#wg-ob-t)"/>
        <path d="M 235 116 A 13 13 0 1 1 229 137" fill="none" stroke="#C8322B" stroke-width="1.5" marker-end="url(#wg-ob-r)"/>
        <text x="252" y="131" font-family="sans-serif" font-size="10.5" font-weight="bold" fill="#C8322B">${isChallenge ? "搬移到 P：需补力偶 M_P" : "必补顺时针 M_P = -Fe"}</text>
      </g>
      <rect x="284" y="24" width="148" height="56" rx="4" fill="#F8FAFC" stroke="#D1D5DB"/>
      <text x="292" y="40" font-family="sans-serif" font-size="10" fill="#6B7280">斜切面承载面积：</text>
      <text x="292" y="56" font-family="monospace" font-size="10.5" font-weight="bold" fill="#0062CC">${isChallenge ? "A_θ = ? (待过招解锁)" : `A_θ = A/cos${theta}° = ${aRatio}A`}</text>
      <text x="292" y="72" font-family="sans-serif" font-size="9.5" fill="#157347">角度定义：轴线 ex → 外法线 n</text>
    </svg>`);

    mountSvg(bodyWrap, `<svg viewBox="0 0 440 124" style="width:100%;height:auto;display:block">
      <text x="12" y="15" font-family="sans-serif" font-size="10.5" font-weight="bold" fill="#374151">应力随倾角演化曲线（F/A = ${sigma0} MPa）：45° 时剪应力达峰值 ${(sigma0 / 2).toFixed(0)} MPa</text>
      <line x1="45" y1="110" x2="405" y2="110" stroke="#9CA3AF" stroke-width="1"/>
      <line x1="45" y1="24" x2="45" y2="110" stroke="#9CA3AF" stroke-width="1"/>
      <line x1="220" y1="24" x2="220" y2="110" stroke="#E5E7EB" stroke-width="1" stroke-dasharray="3,3"/>
      <text x="45" y="121" text-anchor="middle" font-family="monospace" font-size="9.5" fill="#6B7280">0°</text>
      <text x="162" y="121" text-anchor="middle" font-family="monospace" font-size="9.5" fill="#0062CC" font-weight="bold">30°</text>
      <text x="220" y="121" text-anchor="middle" font-family="monospace" font-size="9.5" fill="#6B7280">45° (τ_max)</text>
      <text x="278" y="121" text-anchor="middle" font-family="monospace" font-size="9.5" fill="#6B7280">60°</text>
      <text x="395" y="121" text-anchor="middle" font-family="monospace" font-size="9.5" fill="#6B7280">90°</text>
      <path d="${curveSigma}" fill="none" stroke="#0E7490" stroke-width="2"/>
      <path d="${curveTau}" fill="none" stroke="#C8322B" stroke-width="2"/>
      <line x1="${cx}" y1="24" x2="${cx}" y2="110" stroke="#0062CC" stroke-width="1.5" stroke-dasharray="3,2"/>
      <circle cx="${cx}" cy="${cySigma}" r="3.8" fill="#0E7490"/>
      <circle cx="${cx}" cy="${cyTau}" r="3.8" fill="#C8322B"/>
      <text x="292" y="38" font-family="sans-serif" font-size="10.5" fill="#0E7490" font-weight="bold">— σ_n = (F/A) cos²θ</text>
      <text x="292" y="54" font-family="sans-serif" font-size="10.5" fill="#C8322B" font-weight="bold">— τ_ns = (F/A) sinθ cosθ</text>
    </svg>`);

    renderReadouts(bodyWrap, [
      { k: "当前倾角 θ", v: `${theta}°`, hl: true },
      { k: "斜面面积 A_θ", v: isChallenge ? "待解锁" : `${aRatio} A` },
      { k: "正应力 σ_n", v: isChallenge ? "待解锁" : `${sn} MPa`, hl: true },
      { k: "剪应力 τ_ns", v: isChallenge ? "待解锁" : `${tns} MPa`, hl: true },
    ]);
  }

  slider.addEventListener("input", () => {
    st.theta = Number(slider.value);
    syncBody();
  });
  syncBody();
}

/** 3. 柯西四面体三维投影与 h → 0 极限量级仪（scale-limit-balance） */
function renderScaleLimitBalance(card, widget, st, isChallenge) {
  if (st.hRatio === undefined) st.hRatio = Number(widget.params?.defaultH ?? 0.25);
  if (!st.hlTensor) st.hlTensor = widget.params?.defaultTensor || "txy";

  const hd = el(card, "div", "os-sf-wg-hd");
  el(hd, "span", "os-sf-wg-title", widget.title || WIDGET_META["scale-limit-balance"].title);
  el(hd, "span", `os-sf-wg-sub${isChallenge ? " is-lock" : " is-ok"}`, isChallenge ? "🔒 答前隐藏极限结论" : "✓ 图 10 交互重绘");

  const ctrl = el(card, "div", "os-sf-wg-ctrl");
  const sw = el(ctrl, "div", "os-sf-wg-slider");
  const lbl = el(sw, "span", "os-sf-wg-lbl");
  const slider = el(sw, "input");
  slider.type = "range";
  slider.min = "0.02";
  slider.max = "1";
  slider.step = "0.02";
  slider.value = String(st.hRatio);
  slider.setAttribute("aria-label", "微元高 h / L");

  const group = el(ctrl, "div", "os-sf-wg-presets");
  const presets = [
    [0.5, "宏观 0.5"],
    [0.25, "微元 0.25"],
    [0.02, "极限 h→0"],
  ].map(([val, text]) => {
    const b = btn(group, text, () => {
      st.hRatio = val;
      slider.value = String(val);
      syncBody();
    }, "os-sf-wg-pbtn");
    return { val, b };
  });

  const bodyWrap = el(card, "div", "os-sf-wg-body");

  function syncBody() {
    const h = Number(st.hRatio);
    const volPct = Math.round(h * 100);
    lbl.innerHTML = `微元高 <b>h / L = ${h.toFixed(2)}</b>`;
    for (const { val, b } of presets) {
      const active = val === 0.02 ? h <= 0.05 : Math.abs(h - val) < 0.015;
      b.classList.toggle("is-on", active);
      b.setAttribute("aria-pressed", String(active));
    }

    const scale = 0.55 + 0.45 * Math.min(1, h / 0.5);
    const ax = (120 - 62 * scale).toFixed(1), ay = (116 + 36 * scale).toFixed(1);
    const bx = (120 + 96 * scale).toFixed(1), by = "116";
    const cx = "120", cy = (116 - 76 * scale).toFixed(1);

    bodyWrap.replaceChildren();
    mountSvg(bodyWrap, `<svg viewBox="0 0 440 182" style="width:100%;height:auto;display:block">
      <defs>
        <marker id="wg-sc-n" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M 0 1 L 10 5 L 0 9 z" fill="#0E7490"/>
        </marker>
        <marker id="wg-sc-p" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M 0 1 L 10 5 L 0 9 z" fill="#C8322B"/>
        </marker>
      </defs>
      <line x1="120" y1="116" x2="120" y2="16" stroke="#9CA3AF" stroke-width="1.2"/>
      <text x="125" y="22" font-family="serif" font-style="italic" font-size="11.5">z</text>
      <line x1="120" y1="116" x2="32" y2="168" stroke="#9CA3AF" stroke-width="1.2"/>
      <text x="21" y="171" font-family="serif" font-style="italic" font-size="11.5">x</text>
      <line x1="120" y1="116" x2="255" y2="116" stroke="#9CA3AF" stroke-width="1.2"/>
      <text x="260" y="120" font-family="serif" font-style="italic" font-size="11.5">y</text>
      <polygon points="${cx},${cy} ${ax},${ay} ${bx},${by}" fill="rgba(0, 98, 204, 0.09)" stroke="#18181B" stroke-width="1.5"/>
      <line x1="120" y1="116" x2="${cx}" y2="${cy}" stroke="#18181B" stroke-width="1.2" stroke-dasharray="3,3"/>
      <line x1="120" y1="116" x2="${ax}" y2="${ay}" stroke="#18181B" stroke-width="1.2" stroke-dasharray="3,3"/>
      <line x1="120" y1="116" x2="${bx}" y2="${by}" stroke="#18181B" stroke-width="1.2" stroke-dasharray="3,3"/>
      <circle cx="120" cy="116" r="3.2" fill="#18181B"/>
      <text x="106" y="113" font-family="serif" font-style="italic" font-weight="bold" font-size="11.5">Q</text>
      <text x="${(Number(ax) - 12).toFixed(1)}" y="${(Number(ay) + 8).toFixed(1)}" font-family="serif" font-style="italic" font-size="11.5">A</text>
      <text x="${(Number(bx) + 5).toFixed(1)}" y="128" font-family="serif" font-style="italic" font-size="11.5">B</text>
      <text x="107" y="${(Number(cy) - 2).toFixed(1)}" font-family="serif" font-style="italic" font-size="11.5">C</text>
      <line x1="138" y1="94" x2="182" y2="54" stroke="#0E7490" stroke-width="2" marker-end="url(#wg-sc-n)"/>
      <text x="184" y="50" font-family="sans-serif" font-size="10" font-weight="bold" fill="#0E7490">外法线 n · +t(n)ΔS</text>
      <line x1="98" y1="128" x2="64" y2="108" stroke="#C8322B" stroke-width="1.7" marker-end="url(#wg-sc-p)"/>
      <text x="12" y="102" font-family="sans-serif" font-size="10" fill="#C8322B">-p_x ΔS_x</text>
      <line x1="154" y1="96" x2="154" y2="134" stroke="#C8322B" stroke-width="1.7" marker-end="url(#wg-sc-p)"/>
      <text x="159" y="142" font-family="sans-serif" font-size="10" fill="#C8322B">-p_z ΔS_z</text>
      <rect x="276" y="18" width="154" height="148" rx="5" fill="#F8FAFC" stroke="#D1D5DB"/>
      <text x="285" y="36" font-family="sans-serif" font-size="10.5" font-weight="bold" fill="#18181B">量级天平 (除以 ΔS 后)</text>
      <text x="285" y="56" font-family="sans-serif" font-size="10" fill="#0E7490">面力项 t(n), p_i·n_i ~ O(1)：</text>
      <rect x="285" y="62" width="124" height="11" rx="2" fill="#0E7490"/>
      <text x="285" y="88" font-family="sans-serif" font-size="10" fill="#C8322B">体力项 b·(h/3) ~ O(h)：</text>
      <rect x="285" y="94" width="${Math.max(2, Math.round(124 * h))}" height="11" rx="2" fill="#C8322B"/>
      <text x="285" y="121" font-family="monospace" font-size="10.5" font-weight="bold" fill="${h <= 0.06 ? "#157347" : "#374151"}">体力相对占比: ${volPct}% ${h <= 0.06 ? "→ 0 (消去!)" : ""}</text>
      <text x="285" y="140" font-family="sans-serif" font-size="9.5" fill="#6B7280">ΔS_x = n_x ΔS (垂直投影恒成立)</text>
      <text x="285" y="156" font-family="sans-serif" font-size="10" fill="#0062CC" font-weight="bold">${isChallenge ? "结论：待槽位拼装解锁" : "结论：t(n) = T · n"}</text>
    </svg>`);

    const sub = el(bodyWrap, "div", "os-sf-wg-subcard");
    const shd = el(sub, "div", "os-sf-wg-subhd");
    el(shd, "span", "", "🔍 下标零件点选（点选矩阵元素看物理含义）");
    el(shd, "b", "", "面先 · 方向后");
    const sbtns = el(sub, "div", "os-sf-wg-subbtns");
    for (const [k, label] of [
      ["sx", "σ_x (x面·x向正应力)"],
      ["txy", "τ_xy (x面·y向切应力)"],
      ["tyx", "τ_yx (y面·x向切应力)"],
    ]) {
      const b = btn(sbtns, label, () => {
        st.hlTensor = k;
        syncBody();
      }, `os-sf-wg-pbtn${st.hlTensor === k ? " is-on" : ""}`);
      b.setAttribute("aria-pressed", String(st.hlTensor === k));
    }
    const desc = el(sub, "div", "os-sf-wg-subdesc");
    desc.innerHTML = st.hlTensor === "txy"
      ? "<b>τ<sub>xy</sub> 拆解</b>：第 1 下标 <b>x</b> = 切面外法线沿 <i>x</i> 轴（属第 1 列 <b>p</b><sub>x</sub>）；第 2 下标 <b>y</b> = 应力分量沿 <i>y</i> 轴（属第 2 行）。"
      : st.hlTensor === "tyx"
      ? "<b>τ<sub>yx</sub> 拆解</b>：第 1 下标 <b>y</b> = 切面外法线沿 <i>y</i> 轴（属第 2 列 <b>p</b><sub>y</sub>）；第 2 下标 <b>x</b> = 应力分量沿 <i>x</i> 轴（属第 1 行）。"
      : "<b>σ<sub>x</sub> 拆解</b>：正面（+x 外法线）上沿 +x 为正（拉正压负）；背面（−x 外法线）上沿 −x 同样是正拉力！";
  }

  slider.addEventListener("input", () => {
    st.hRatio = Number(slider.value);
    syncBody();
  });
  syncBody();
}

/** 4. 杆梁截面位置 x 扫掠与内力图联动仪（beam-section-sweeper） */
function renderBeamSectionSweeper(card, widget, st, isChallenge) {
  const L = Number(widget.params?.L_m ?? 6);
  const q = Number(widget.params?.q_kNm ?? 10);
  if (st.xRatio === undefined) st.xRatio = Number(widget.params?.defaultX ?? 0.5);

  const hd = el(card, "div", "os-sf-wg-hd");
  el(hd, "span", "os-sf-wg-title", widget.title || WIDGET_META["beam-section-sweeper"].title);
  el(hd, "span", `os-sf-wg-sub${isChallenge ? " is-lock" : " is-ok"}`, isChallenge ? "🔒 答前隐藏内力极值" : "✓ 切面位置实时联动");

  const ctrl = el(card, "div", "os-sf-wg-ctrl");
  const sw = el(ctrl, "div", "os-sf-wg-slider");
  const lbl = el(sw, "span", "os-sf-wg-lbl");
  const slider = el(sw, "input");
  slider.type = "range";
  slider.min = "0";
  slider.max = "1";
  slider.step = "0.05";
  slider.value = String(st.xRatio);
  slider.setAttribute("aria-label", "截面位置 x / L");

  const group = el(ctrl, "div", "os-sf-wg-presets");
  const presets = [
    [0, "左支座 0"],
    [0.25, "L/4"],
    [0.5, "跨中 L/2"],
    [1.0, "右端 L"],
  ].map(([val, text]) => {
    const b = btn(group, text, () => {
      st.xRatio = val;
      slider.value = String(val);
      syncBody();
    }, "os-sf-wg-pbtn");
    return { val, b };
  });

  const bodyWrap = el(card, "div", "os-sf-wg-body");

  function syncBody() {
    const xr = Number(st.xRatio);
    const x = xr * L;
    const RA = 0.5 * q * L;
    const Qx = RA - q * x;
    const Mx = RA * x - 0.5 * q * x * x;
    const Mmax = (q * L * L) / 8;

    lbl.innerHTML = `切面位置 <b>x / L = ${xr.toFixed(2)}</b> (${x.toFixed(1)} m)`;
    for (const { val, b } of presets) {
      const active = Math.abs(xr - val) < 0.02;
      b.classList.toggle("is-on", active);
      b.setAttribute("aria-pressed", String(active));
    }

    const bx0 = 55, bx1 = 385, bw = bx1 - bx0;
    const cutX = (bx0 + xr * bw).toFixed(1);
    const qY = (118 - (Qx / RA) * 24).toFixed(1);
    const mY = (158 + (Mx / Mmax) * 32).toFixed(1);
    const parabola = Array.from({ length: 41 }, (_, i) => {
      const r = i / 40;
      const px = (bx0 + r * bw).toFixed(1);
      const py = (158 + 4 * r * (1 - r) * 32).toFixed(1);
      return `${i === 0 ? "M" : "L"}${px} ${py}`;
    }).join(" ");

    bodyWrap.replaceChildren();
    mountSvg(bodyWrap, `<svg viewBox="0 0 440 202" style="width:100%;height:auto;display:block">
      <text x="12" y="16" font-family="sans-serif" font-size="10.5" font-weight="bold" fill="#374151">简支梁截面法扫掠（L=${L}m, q=${q}kN/m）：假想切面 x = ${x.toFixed(2)} m</text>
      <!-- 均布载荷与梁体 -->
      <rect x="${bx0}" y="28" width="${bw}" height="10" fill="rgba(0,98,204,0.08)" stroke="#0062CC" stroke-width="1"/>
      <rect x="${bx0}" y="42" width="${(xr * bw).toFixed(1)}" height="12" fill="#DBEAFE" stroke="#18181B" stroke-width="1.4"/>
      <rect x="${cutX}" y="42" width="${((1 - xr) * bw).toFixed(1)}" height="12" fill="#F3F4F6" stroke="#9CA3AF" stroke-width="1.2" stroke-dasharray="3,2"/>
      <!-- 支座三角形 -->
      <polygon points="${bx0},54 ${bx0 - 7},66 ${bx0 + 7},66" fill="#374151"/>
      <polygon points="${bx1},54 ${bx1 - 7},66 ${bx1 + 7},66" fill="#374151"/>
      <!-- 切面刀口虚线 -->
      <line x1="${cutX}" y1="22" x2="${cutX}" y2="195" stroke="#C8322B" stroke-width="1.8" stroke-dasharray="4,3"/>
      <!-- 剪力图 Q(x) -->
      <line x1="${bx0}" y1="118" x2="${bx1}" y2="118" stroke="#9CA3AF" stroke-width="1"/>
      <polygon points="${bx0},118 ${bx0},94 ${bx1},142 ${bx1},118" fill="rgba(14,116,144,0.12)" stroke="#0E7490" stroke-width="1.6"/>
      <circle cx="${cutX}" cy="${qY}" r="3.8" fill="#0E7490"/>
      <text x="12" y="121" font-family="monospace" font-size="10" font-weight="bold" fill="#0E7490">Q(x)</text>
      <!-- 弯矩图 M(x) (画在受拉侧下方) -->
      <line x1="${bx0}" y1="158" x2="${bx1}" y2="158" stroke="#9CA3AF" stroke-width="1"/>
      <path d="${parabola}" fill="rgba(200,50,43,0.10)" stroke="#C8322B" stroke-width="1.8"/>
      <circle cx="${cutX}" cy="${mY}" r="3.8" fill="#C8322B"/>
      <text x="12" y="162" font-family="monospace" font-size="10" font-weight="bold" fill="#C8322B">M(x)</text>
    </svg>`);

    renderReadouts(bodyWrap, [
      { k: "切面位置 x", v: `${x.toFixed(2)} m`, hl: true },
      { k: "支座反力 R_A", v: `${RA.toFixed(1)} kN` },
      { k: "截面剪力 Q(x)", v: isChallenge ? "待解锁" : `${Qx.toFixed(1)} kN`, hl: true },
      { k: "截面弯矩 M(x)", v: isChallenge ? "待解锁" : `${Mx.toFixed(1)} kN·m`, hl: true },
    ]);
  }

  slider.addEventListener("input", () => {
    st.xRatio = Number(slider.value);
    syncBody();
  });
  syncBody();
}

/** 5. 数学分析 ε–δ 邻域收缩推演仪（epsilon-delta-band） */
function renderEpsilonDeltaBand(card, widget, st, isChallenge) {
  const x0 = Number(widget.params?.x0 ?? 1.0);
  const L = Number(widget.params?.L ?? 1.0);
  if (st.eps === undefined) st.eps = Number(widget.params?.defaultEps ?? 0.3);

  const hd = el(card, "div", "os-sf-wg-hd");
  el(hd, "span", "os-sf-wg-title", widget.title || WIDGET_META["epsilon-delta-band"].title);
  el(hd, "span", `os-sf-wg-sub${isChallenge ? " is-lock" : " is-ok"}`, isChallenge ? "🔒 答前隐藏反解 δ" : "✓ 先 ∀ε 后 ∃δ 动态映射");

  const ctrl = el(card, "div", "os-sf-wg-ctrl");
  const sw = el(ctrl, "div", "os-sf-wg-slider");
  const lbl = el(sw, "span", "os-sf-wg-lbl");
  const slider = el(sw, "input");
  slider.type = "range";
  slider.min = "0.05";
  slider.max = "0.60";
  slider.step = "0.05";
  slider.value = String(st.eps);
  slider.setAttribute("aria-label", "容差 ε");

  const group = el(ctrl, "div", "os-sf-wg-presets");
  const presets = [
    [0.5, "宽 0.50"],
    [0.3, "中 0.30"],
    [0.1, "窄 0.10"],
  ].map(([val, text]) => {
    const b = btn(group, text, () => {
      st.eps = val;
      slider.value = String(val);
      syncBody();
    }, "os-sf-wg-pbtn");
    return { val, b };
  });

  const bodyWrap = el(card, "div", "os-sf-wg-body");

  function syncBody() {
    const eps = Number(st.eps);
    const delta = Math.max(0.01, Math.sqrt(1 + eps) - 1 - 0.02 * eps);
    lbl.innerHTML = `给定容差 <b>ε = ${eps.toFixed(2)}</b>`;
    for (const { val, b } of presets) {
      const active = Math.abs(eps - val) < 0.02;
      b.classList.toggle("is-on", active);
      b.setAttribute("aria-pressed", String(active));
    }

    const cx = 220, cy = 95;
    const dy = Math.round(eps * 95);
    const dx = Math.round(delta * 160);
    const curve = Array.from({ length: 41 }, (_, i) => {
      const t = (i - 20) / 20; // -1 .. 1
      const px = (cx + t * 140).toFixed(1);
      const py = (cy - (t * 62 + 0.18 * t * t * 40)).toFixed(1);
      return `${i === 0 ? "M" : "L"}${px} ${py}`;
    }).join(" ");

    bodyWrap.replaceChildren();
    mountSvg(bodyWrap, `<svg viewBox="0 0 440 190" style="width:100%;height:auto;display:block">
      <text x="12" y="16" font-family="sans-serif" font-size="10.5" font-weight="bold" fill="#374151">ε–δ 邻域收缩：纵轴先缩 (L−ε, L+ε) ⇒ 横轴必存在 (x₀−δ, x₀+δ)</text>
      <!-- 坐标轴 -->
      <line x1="48" y1="168" x2="408" y2="168" stroke="#9CA3AF" stroke-width="1.2"/>
      <line x1="48" y1="22" x2="48" y2="168" stroke="#9CA3AF" stroke-width="1.2"/>
      <!-- 水平 ε 误差带 -->
      <rect x="48" y="${cy - dy}" width="356" height="${2 * dy}" fill="rgba(0,98,204,0.08)" stroke="#0062CC" stroke-width="1" stroke-dasharray="3,3"/>
      <!-- 竖直 δ 邻域带 -->
      <rect x="${cx - dx}" y="${cy - dy}" width="${2 * dx}" height="${168 - (cy - dy)}" fill="rgba(21,115,71,0.09)" stroke="#157347" stroke-width="1.2" stroke-dasharray="3,2"/>
      <!-- 函数曲线 -->
      <path d="${curve}" fill="none" stroke="#18181B" stroke-width="2"/>
      <circle cx="${cx}" cy="${cy}" r="4" fill="#fff" stroke="#C8322B" stroke-width="2"/>
      <text x="54" y="${cy - dy - 4}" font-family="monospace" font-size="10" fill="#0062CC">L+ε = ${(L + eps).toFixed(2)}</text>
      <text x="54" y="${cy + dy + 12}" font-family="monospace" font-size="10" fill="#0062CC">L−ε = ${(L - eps).toFixed(2)}</text>
      <text x="${cx}" y="182" text-anchor="middle" font-family="monospace" font-size="10" font-weight="bold" fill="#157347">x₀±δ (${isChallenge ? "δ=?" : `δ≈${delta.toFixed(3)}`})</text>
    </svg>`);

    renderReadouts(bodyWrap, [
      { k: "给定容差 ε", v: eps.toFixed(2), hl: true },
      { k: "反解阈值 δ(ε)", v: isChallenge ? "待解锁" : delta.toFixed(3), hl: true },
      { k: "横轴邻域宽度", v: isChallenge ? "待解锁" : `2δ = ${(2 * delta).toFixed(3)}` },
      { k: "量词次序", v: "∀ε > 0 ⇒ ∃δ > 0" },
    ]);
  }

  slider.addEventListener("input", () => {
    st.eps = Number(slider.value);
    syncBody();
  });
  syncBody();
}

/** 6. 一阶暂态响应与正弦稳态相量仪（phasor-transient） */
function renderPhasorTransient(card, widget, st, isChallenge) {
  const Us = Number(widget.params?.Us_V ?? 10);
  if (st.tau === undefined) st.tau = Number(widget.params?.defaultTau ?? 1.0);

  const hd = el(card, "div", "os-sf-wg-hd");
  el(hd, "span", "os-sf-wg-title", widget.title || WIDGET_META["phasor-transient"].title);
  el(hd, "span", `os-sf-wg-sub${isChallenge ? " is-lock" : " is-ok"}`, isChallenge ? "🔒 答前隐藏特征读数" : "✓ 时域暂态 + 频域相量");

  const ctrl = el(card, "div", "os-sf-wg-ctrl");
  const sw = el(ctrl, "div", "os-sf-wg-slider");
  const lbl = el(sw, "span", "os-sf-wg-lbl");
  const slider = el(sw, "input");
  slider.type = "range";
  slider.min = "0.3";
  slider.max = "2.5";
  slider.step = "0.1";
  slider.value = String(st.tau);
  slider.setAttribute("aria-label", "时间常数 τ");

  const group = el(ctrl, "div", "os-sf-wg-presets");
  const presets = [
    [0.5, "快 0.5ms"],
    [1.0, "基准 1.0ms"],
    [2.0, "慢 2.0ms"],
  ].map(([val, text]) => {
    const b = btn(group, text, () => {
      st.tau = val;
      slider.value = String(val);
      syncBody();
    }, "os-sf-wg-pbtn");
    return { val, b };
  });

  const bodyWrap = el(card, "div", "os-sf-wg-body");

  function syncBody() {
    const tau = Number(st.tau);
    lbl.innerHTML = `时间常数 <b>τ = ${tau.toFixed(1)} ms</b>`;
    for (const { val, b } of presets) {
      const active = Math.abs(tau - val) < 0.05;
      b.classList.toggle("is-on", active);
      b.setAttribute("aria-pressed", String(active));
    }

    const x0 = 36, y0 = 156, w = 210, h = 116;
    const tMax = 5.0;
    const expCurve = Array.from({ length: 51 }, (_, i) => {
      const t = (i / 50) * tMax;
      const u = 1 - Math.exp(-t / tau);
      const px = (x0 + (t / tMax) * w).toFixed(1);
      const py = (y0 - u * h).toFixed(1);
      return `${i === 0 ? "M" : "L"}${px} ${py}`;
    }).join(" ");
    const tauX = (x0 + Math.min(1, tau / tMax) * w).toFixed(1);
    const tauY = (y0 - 0.6321 * h).toFixed(1);

    // 右侧相量三角形：阻抗角 φ = -arctan(tau)
    const phi = Math.atan(tau);
    const px0 = 290, py0 = 70, R = 110;
    const urX = (px0 + R * Math.cos(phi) * Math.cos(phi)).toFixed(1);
    const urY = (py0 + R * Math.cos(phi) * Math.sin(phi)).toFixed(1);

    bodyWrap.replaceChildren();
    mountSvg(bodyWrap, `<svg viewBox="0 0 440 185" style="width:100%;height:auto;display:block">
      <text x="12" y="16" font-family="sans-serif" font-size="10.5" font-weight="bold" fill="#374151">左：一阶充电 u_C(t) = U_s(1 − e^{-t/τ}) · 右：稳态相量三角形</text>
      <!-- 左：指数曲线 -->
      <line x1="${x0}" y1="${y0}" x2="${x0 + w + 10}" y2="${y0}" stroke="#9CA3AF" stroke-width="1"/>
      <line x1="${x0}" y1="${y0 - h - 8}" x2="${x0}" y2="${y0}" stroke="#9CA3AF" stroke-width="1"/>
      <line x1="${x0}" y1="${y0 - h}" x2="${x0 + w}" y2="${y0 - h}" stroke="#9CA3AF" stroke-width="1" stroke-dasharray="3,3"/>
      <line x1="${x0}" y1="${tauY}" x2="${tauX}" y2="${tauY}" stroke="#0E7490" stroke-width="1" stroke-dasharray="3,2"/>
      <line x1="${tauX}" y1="${tauY}" x2="${tauX}" y2="${y0}" stroke="#0E7490" stroke-width="1" stroke-dasharray="3,2"/>
      <line x1="${x0}" y1="${y0}" x2="${tauX}" y2="${y0 - h}" stroke="#C8322B" stroke-width="1.2" stroke-dasharray="2,2"/>
      <path d="${expCurve}" fill="none" stroke="#0062CC" stroke-width="2.2"/>
      <circle cx="${tauX}" cy="${tauY}" r="3.8" fill="#0E7490"/>
      <text x="${tauX}" y="${y0 + 13}" text-anchor="middle" font-family="monospace" font-size="9.5" font-weight="bold" fill="#0E7490">τ=${tau.toFixed(1)}ms</text>
      <text x="${x0 + 4}" y="${Number(tauY) - 4}" font-family="monospace" font-size="9.5" fill="#0E7490">0.632 U_s</text>
      <!-- 右：相量图 -->
      <rect x="268" y="26" width="160" height="142" rx="5" fill="#F8FAFC" stroke="#D1D5DB"/>
      <text x="278" y="42" font-family="sans-serif" font-size="10" font-weight="bold" fill="#18181B">正弦稳态电压相量三角形</text>
      <line x1="${px0}" y1="${py0}" x2="${px0 + R}" y2="${py0}" stroke="#18181B" stroke-width="2"/>
      <line x1="${px0}" y1="${py0}" x2="${urX}" y2="${urY}" stroke="#0062CC" stroke-width="2"/>
      <line x1="${urX}" y1="${urY}" x2="${px0 + R}" y2="${py0}" stroke="#C8322B" stroke-width="2"/>
      <text x="${px0 + R / 2}" y="${py0 - 6}" text-anchor="middle" font-family="sans-serif" font-size="10" fill="#18181B">总电压 U</text>
      <text x="${(px0 + Number(urX)) / 2 - 12}" y="${(py0 + Number(urY)) / 2 + 12}" font-family="sans-serif" font-size="10" fill="#0062CC">U_R</text>
      <text x="${(Number(urX) + px0 + R) / 2 + 8}" y="${(Number(urY) + py0) / 2 + 10}" font-family="sans-serif" font-size="10" fill="#C8322B">U_C</text>
      <text x="278" y="156" font-family="monospace" font-size="10" fill="#0E7490">φ = −${((phi * 180) / Math.PI).toFixed(1)}°</text>
    </svg>`);

    renderReadouts(bodyWrap, [
      { k: "时间常数 τ", v: `${tau.toFixed(1)} ms`, hl: true },
      { k: "t = τ 处电压", v: isChallenge ? "待解锁" : `${(0.632 * Us).toFixed(2)} V`, hl: true },
      { k: "3τ 过渡时间", v: isChallenge ? "待解锁" : `${(3 * tau).toFixed(1)} ms (95%)`, hl: true },
      { k: "稳态终值 u(∞)", v: `${Us.toFixed(1)} V` },
    ]);
  }

  slider.addEventListener("input", () => {
    st.tau = Number(slider.value);
    syncBody();
  });
  syncBody();
}

/** 7. 汇交力三角形合成与正交分解推演仪（force-composition） */
function renderForceComposition(card, widget, st, isChallenge) {
  const P = Number(widget.params?.P_N ?? 40);
  const Q = Number(widget.params?.Q_N ?? 60);
  const alphaP = Number(widget.params?.alphaP ?? 20);
  if (st.theta === undefined) st.theta = Number(widget.params?.defaultTheta ?? 25);

  const hd = el(card, "div", "os-sf-wg-hd");
  el(hd, "span", "os-sf-wg-title", widget.title || WIDGET_META["force-composition"].title);
  el(hd, "span", `os-sf-wg-sub${isChallenge ? " is-lock" : " is-ok"}`, isChallenge ? "🔒 答前隐藏公式结果" : "✓ 三角形合成 + 正交分解");

  const ctrl = el(card, "div", "os-sf-wg-ctrl");
  const sw = el(ctrl, "div", "os-sf-wg-slider");
  const lbl = el(sw, "span", "os-sf-wg-lbl");
  const slider = el(sw, "input");
  slider.type = "range";
  slider.min = "0";
  slider.max = "150";
  slider.step = "5";
  slider.value = String(st.theta);
  slider.setAttribute("aria-label", "两力共起点夹角 θ");

  const group = el(ctrl, "div", "os-sf-wg-presets");
  const presets = [
    [25, "例1 25°(B̂=155°)"],
    [60, "60° 锐角"],
    [90, "90° 正交"],
    [120, "120° 钝角"],
  ].map(([deg, text]) => {
    const b = btn(group, text, () => {
      st.theta = deg;
      slider.value = String(deg);
      syncBody();
    }, "os-sf-wg-pbtn");
    return { deg, b };
  });

  const bodyWrap = el(card, "div", "os-sf-wg-body");

  function syncBody() {
    const theta = Number(st.theta);
    const angleB = 180 - theta;
    const radP = (alphaP * Math.PI) / 180;
    const radQ = ((alphaP + theta) * Math.PI) / 180;
    const Px = P * Math.cos(radP), Py = P * Math.sin(radP);
    const Qx = Q * Math.cos(radQ), Qy = Q * Math.sin(radQ);
    const Rx = Px + Qx, Ry = Py + Qy;
    const R = Math.hypot(Rx, Ry);
    const thetaX = (Math.atan2(Ry, Rx) * 180) / Math.PI;

    lbl.innerHTML = `两力夹角 <b>θ = ${theta}°</b> · 三角形内角 <b>B̂ = ${angleB}°</b>`;
    for (const { deg, b } of presets) {
      const active = Math.abs(theta - deg) < 1;
      b.classList.toggle("is-on", active);
      b.setAttribute("aria-pressed", String(active));
    }

    const ox = 44, oy = 148, sc = 1.15;
    const bx = (ox + Px * sc).toFixed(1), by = (oy - Py * sc).toFixed(1);
    const qx = (ox + Qx * sc).toFixed(1), qy = (oy - Qy * sc).toFixed(1);
    const cx = (ox + Rx * sc).toFixed(1), cy = (oy - Ry * sc).toFixed(1);

    bodyWrap.replaceChildren();
    mountSvg(bodyWrap, `<svg viewBox="0 0 440 172" style="width:100%;height:auto;display:block">
      <text x="12" y="15" font-family="sans-serif" font-size="10.5" font-weight="bold" fill="#374151">左：平行四边形与首尾三角形（内角 B̂ = 180°−θ） · 右：直角坐标正交分量累加</text>
      <!-- 坐标轴 -->
      <line x1="24" y1="${oy}" x2="215" y2="${oy}" stroke="#9CA3AF" stroke-width="1"/>
      <line x1="${ox}" y1="164" x2="${ox}" y2="24" stroke="#9CA3AF" stroke-width="1"/>
      <!-- 平行四边形虚线 -->
      <line x1="${bx}" y1="${by}" x2="${cx}" y2="${cy}" stroke="#157347" stroke-width="1.6" stroke-dasharray="4,2"/>
      <line x1="${qx}" y1="${qy}" x2="${cx}" y2="${cy}" stroke="#9CA3AF" stroke-width="1" stroke-dasharray="3,3"/>
      <!-- 向量 P、共起点 Q、合力 R -->
      <line x1="${ox}" y1="${oy}" x2="${bx}" y2="${by}" stroke="#0062CC" stroke-width="2.4"/>
      <line x1="${ox}" y1="${oy}" x2="${qx}" y2="${qy}" stroke="#157347" stroke-width="1.8" stroke-opacity="0.55"/>
      <line x1="${ox}" y1="${oy}" x2="${cx}" y2="${cy}" stroke="#C8322B" stroke-width="2.6"/>
      <circle cx="${ox}" cy="${oy}" r="3" fill="#18181B"/>
      <circle cx="${bx}" cy="${by}" r="3" fill="#0062CC"/>
      <circle cx="${cx}" cy="${cy}" r="3.5" fill="#C8322B"/>
      <text x="${(ox + Number(bx)) / 2 + 4}" y="${(oy + Number(by)) / 2 + 12}" font-family="monospace" font-size="10" font-weight="bold" fill="#0062CC">P=${P}N</text>
      <text x="${(Number(bx) + Number(cx)) / 2 + 6}" y="${(Number(by) + Number(cy)) / 2 + 4}" font-family="monospace" font-size="10" font-weight="bold" fill="#157347">Q=${Q}N</text>
      <text x="${Number(cx) + 5}" y="${Number(cy) - 4}" font-family="monospace" font-size="10.5" font-weight="bold" fill="#C8322B">R=${isChallenge ? "?" : R.toFixed(1) + "N"}</text>
      <text x="${Number(bx) - 18}" y="${Number(by) - 6}" font-family="monospace" font-size="9.5" fill="#7C2D12">B̂=${angleB}°</text>
      <!-- 右侧：正交分解条形对照 -->
      <rect x="234" y="24" width="194" height="136" rx="5" fill="#F8FAFC" stroke="#D1D5DB"/>
      <text x="244" y="40" font-family="sans-serif" font-size="10" font-weight="bold" fill="#18181B">直角坐标投影：Rx = ΣFx, Ry = ΣFy</text>
      <text x="244" y="62" font-family="monospace" font-size="10" fill="#0062CC">Px = ${Px.toFixed(1)} N,  Py = ${Py.toFixed(1)} N</text>
      <text x="244" y="80" font-family="monospace" font-size="10" fill="#157347">Qx = ${Qx.toFixed(1)} N,  Qy = ${Qy.toFixed(1)} N</text>
      <line x1="244" y1="90" x2="416" y2="90" stroke="#CBD5E1" stroke-width="1"/>
      <text x="244" y="108" font-family="monospace" font-size="10.5" font-weight="bold" fill="#18181B">Rx = ${Rx.toFixed(1)} N,  Ry = ${Ry.toFixed(1)} N</text>
      <text x="244" y="128" font-family="monospace" font-size="10" font-weight="bold" fill="#C8322B">R = √(Rx²+Ry²) = ${isChallenge ? "待解锁" : R.toFixed(2) + " N"}</text>
      <text x="244" y="146" font-family="monospace" font-size="10" fill="#0E7490">方向角 θx = ${isChallenge ? "待解锁" : thetaX.toFixed(1) + "°"}</text>
    </svg>`);

    renderReadouts(bodyWrap, [
      { k: "三角形内角 B̂", v: isChallenge ? "🔒 待槽位拼装解锁" : `${angleB}° (180°−θ)`, hl: true },
      { k: "水平合分量 Rx", v: `${Rx.toFixed(1)} N` },
      { k: "铅垂合分量 Ry", v: `${Ry.toFixed(1)} N` },
      { k: "合力 R 与方向 θx", v: isChallenge ? "🔒 待槽位拼装解锁" : `${R.toFixed(1)}N · ${thetaX.toFixed(1)}°`, hl: true },
    ]);
  }

  slider.addEventListener("input", () => {
    st.theta = Number(slider.value);
    syncBody();
  });
  syncBody();
}

/** 8. 瓦里农力矩分解与力平移等效推演仪（moment-couple-shift） */
function renderMomentCoupleShift(card, widget, st, isChallenge) {
  const F = Number(widget.params?.F_N ?? 450);
  const dx = Number(widget.params?.dx_m ?? 4.6);
  const dy = Number(widget.params?.dy_m ?? 1.6);
  if (st.alpha === undefined) st.alpha = Number(widget.params?.defaultAlpha ?? 55);

  const hd = el(card, "div", "os-sf-wg-hd");
  el(hd, "span", "os-sf-wg-title", widget.title || WIDGET_META["moment-couple-shift"].title);
  el(hd, "span", `os-sf-wg-sub${isChallenge ? " is-lock" : " is-ok"}`, isChallenge ? "🔒 答前隐藏公式结果" : "✓ 瓦里农合矩 + 力平移力偶");

  const ctrl = el(card, "div", "os-sf-wg-ctrl");
  const sw = el(ctrl, "div", "os-sf-wg-slider");
  const lbl = el(sw, "span", "os-sf-wg-lbl");
  const slider = el(sw, "input");
  slider.type = "range";
  slider.min = "0";
  slider.max = "90";
  slider.step = "5";
  slider.value = String(st.alpha);
  slider.setAttribute("aria-label", "拉力倾角 α");

  const group = el(ctrl, "div", "os-sf-wg-presets");
  const presets = [
    [0, "0° 纯水平"],
    [30, "30° 浅拉"],
    [55, "55° (例5)"],
    [90, "90° 纯竖直"],
  ].map(([deg, text]) => {
    const b = btn(group, text, () => {
      st.alpha = deg;
      slider.value = String(deg);
      syncBody();
    }, "os-sf-wg-pbtn");
    return { deg, b };
  });

  const bodyWrap = el(card, "div", "os-sf-wg-body");

  function syncBody() {
    const alpha = Number(st.alpha);
    const rad = (alpha * Math.PI) / 180;
    const Fx = F * Math.cos(rad);
    const Fy = -F * Math.sin(rad);
    const MxTerm = -Fx * dy;
    const MyTerm = Fy * dx;
    const MB = MxTerm + MyTerm;
    const arm = Math.abs(MB) / F;

    lbl.innerHTML = `斜拉角 <b>α = ${alpha}°</b> · 距支座 <b>Δx=${dx}, Δy=${dy}</b>`;
    for (const { deg, b } of presets) {
      const active = Math.abs(alpha - deg) < 1;
      b.classList.toggle("is-on", active);
      b.setAttribute("aria-pressed", String(active));
    }

    const bx = 36, by = 112, ax = 152, ay = 68;
    const fxEnd = (ax + 44 * Math.cos(rad)).toFixed(1);
    const fyEnd = (ay + 44 * Math.sin(rad)).toFixed(1);

    bodyWrap.replaceChildren();
    mountSvg(bodyWrap, `<svg viewBox="0 0 440 172" style="width:100%;height:auto;display:block">
      <text x="12" y="15" font-family="sans-serif" font-size="10.5" font-weight="bold" fill="#374151">左：A 点正交分力与瓦里农力臂 · 右：向 B 点等效平移（主矢 R + 迁移力偶 M_B）</text>
      <!-- 左：原悬臂杆与正交分力 -->
      <line x1="24" y1="36" x2="24" y2="146" stroke="#475569" stroke-width="3"/>
      <polygon points="24,102 36,112 24,122" fill="#94A3B8" stroke="#475569" stroke-width="1.2"/>
      <line x1="${bx}" y1="${by}" x2="${ax}" y2="${ay}" stroke="#334155" stroke-width="5" stroke-linecap="round"/>
      <line x1="${bx}" y1="${by}" x2="${ax}" y2="${by}" stroke="#9CA3AF" stroke-width="1" stroke-dasharray="3,2"/>
      <line x1="${ax}" y1="${by}" x2="${ax}" y2="${ay}" stroke="#9CA3AF" stroke-width="1" stroke-dasharray="3,2"/>
      <!-- Fx, Fy 与合力 F -->
      <line x1="${ax}" y1="${ay}" x2="${(ax + 38 * Math.cos(rad)).toFixed(1)}" y2="${ay}" stroke="#0062CC" stroke-width="2"/>
      <line x1="${ax}" y1="${ay}" x2="${ax}" y2="${(ay + 38 * Math.sin(rad)).toFixed(1)}" stroke="#157347" stroke-width="2"/>
      <line x1="${ax}" y1="${ay}" x2="${fxEnd}" y2="${fyEnd}" stroke="#C8322B" stroke-width="2.5"/>
      <circle cx="${bx}" cy="${by}" r="3.5" fill="#18181B"/>
      <circle cx="${ax}" cy="${ay}" r="3.5" fill="#C8322B"/>
      <text x="${bx - 2}" y="${by + 16}" font-family="monospace" font-size="10" font-weight="bold" fill="#18181B">B(矩心)</text>
      <text x="${ax - 10}" y="${ay - 8}" font-family="monospace" font-size="10" font-weight="bold" fill="#C8322B">A(F=${F}N)</text>
      <text x="82" y="${by + 13}" font-family="monospace" font-size="9.5" fill="#475569">Δx=${dx}</text>
      <text x="${ax - 36}" y="${(by + ay) / 2 + 4}" font-family="monospace" font-size="9.5" fill="#475569">Δy=${dy}</text>
      <!-- 右：力平移到 B 点 + 附加迁移力偶 -->
      <rect x="234" y="24" width="194" height="136" rx="5" fill="#F8FAFC" stroke="#D1D5DB"/>
      <text x="244" y="40" font-family="sans-serif" font-size="10" font-weight="bold" fill="#18181B">向 B 平移：补迁移力偶 M_B = r×F</text>
      <text x="244" y="62" font-family="monospace" font-size="10" fill="#0062CC">−Fx·Δy = ${MxTerm.toFixed(0)} (顺时针)</text>
      <text x="244" y="80" font-family="monospace" font-size="10" fill="#157347">+Fy·Δx = ${MyTerm.toFixed(0)} (顺时针)</text>
      <line x1="244" y1="90" x2="416" y2="90" stroke="#CBD5E1" stroke-width="1"/>
      <text x="244" y="110" font-family="monospace" font-size="10.5" font-weight="bold" fill="#C8322B">M_B = ${isChallenge ? "待解锁" : MB.toFixed(0) + " N·cm"}</text>
      <text x="244" y="128" font-family="monospace" font-size="10" fill="#0E7490">等效直接力臂 b = ${arm.toFixed(2)}</text>
      <text x="244" y="146" font-family="sans-serif" font-size="9.5" fill="#7C2D12">搬力必补矩：漏补 M_B 则主矩失真！</text>
    </svg>`);

    renderReadouts(bodyWrap, [
      { k: "水平分力 Fx", v: `${Fx.toFixed(1)} N` },
      { k: "铅垂分力 Fy", v: `${Fy.toFixed(1)} N` },
      { k: "直接力臂 b", v: `${arm.toFixed(2)}` },
      { k: "合矩 / 迁移力偶 MB", v: isChallenge ? "🔒 待槽位拼装解锁" : `${MB.toFixed(0)} N·cm`, hl: true },
    ]);
  }

  slider.addEventListener("input", () => {
    st.alpha = Number(slider.value);
    syncBody();
  });
  syncBody();
}

const RENDERERS = {
  "shear-cut-planes": renderShearCutPlanes,
  "oblique-projection": renderObliqueProjection,
  "scale-limit-balance": renderScaleLimitBalance,
  "beam-section-sweeper": renderBeamSectionSweeper,
  "epsilon-delta-band": renderEpsilonDeltaBand,
  "phasor-transient": renderPhasorTransient,
  "force-composition": renderForceComposition,
  "moment-couple-shift": renderMomentCoupleShift,
};

/**
 * 在右栏图版顶部挂载交互沙盘。
 * @param {HTMLElement} parent 右栏容器（aside.os-sf-plate）
 * @param {object} widget 归一化后的沙盘配置 { type, params, title?, source? }
 * @param {object} options { act, item, isChallenge, state (Map), onChange }
 */
function renderWidget(parent, widget, options = {}) {
  if (!parent || !widget) return null;
  const cfg = parseWidgetConfig(widget);
  const fn = RENDERERS[cfg.type];
  if (!fn) return null;

  const store = options.state instanceof Map ? options.state : new Map();
  const key = `${options.act?.key || "act"}:${cfg.type}`;
  if (!store.has(key)) store.set(key, {});
  const st = store.get(key);
  const isChallenge = Boolean(options.isChallenge);

  const card = el(parent, "section", `os-sf-widget is-${cfg.type}`);
  card.dataset.widget = cfg.type;
  card.dataset.locked = isChallenge ? "1" : "0";

  const mount = () => {
    if (typeof card.replaceChildren === "function") card.replaceChildren();
    else card.innerHTML = "";
    card.dataset.locked = isChallenge ? "1" : "0";
    fn(card, cfg, st, isChallenge, mount);
  };
  mount();
  return card;
}

module.exports = {
  WIDGET_TYPES,
  WIDGET_META,
  parseWidgetConfig,
  parseWidgetDirective,
  scanNoteDirectives,
  autoMatchWidget,
  resolveActWidget,
  renderWidget,
};
