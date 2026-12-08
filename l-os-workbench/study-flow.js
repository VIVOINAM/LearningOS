"use strict";

/**
 * 研读（7.11.0 叙事推演流）的纯函数。study-model 的 buildRoute 把一篇课堂笔记切好、按六站排了路线；这里把同一批步
 * 按笔记原来的讲课顺序重排成「幕」，一幕一幕往下推：
 * - 序幕：课前衔接——先回忆上两篇，再认本课要用的依据、两种讲法。日期、板书范围、整理说明这类材料说明不当一步，摆在图版上。
 * - 第一幕起：课堂核心笔记底下的每个三级标题一幕（旧版没有主区的笔记，每个二级标题一幕）；节里的说明、推导、例题、
 *   挂在节里的易错，都照原文先后——六站把推导提到例题前面、把「回验例 3」排在例 3 之前，第一次学会断（评估第四节）。
 * - 终幕：课后巩固——本课结论、解题通法、易错、自查、作业、来源。
 * 步还是那些步：id、学法（照读 / 遮住再揭开 / 数值自查 / 只自评）、遮法都同 buildRoute，所以记录和 7.10.0 的研读记录通用。
 * 这里另管：幕、幕内式号、公式与依据账本（学过的步攒下的式子）、「本课要回答」那一句、图版上挂哪张图。
 * 不碰 DOM、不碰 Obsidian。版式和交互见 docs/架构与边界.md「研读」。
 */

const SM = require("./study-model");
const SW = require("./study-widgets");

const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII", "XIII", "XIV", "XV", "XVI", "XVII", "XVIII", "XIX", "XX"];
/** 1 → 一，12 → 十二，20 → 二十（一篇笔记不会过百幕）。 */
function cn(n) {
  const d = "零一二三四五六七八九";
  if (n < 10) return d[n];
  const t = Math.floor(n / 10), u = n % 10;
  return `${t > 1 ? d[t] : ""}十${u ? d[u] : ""}`;
}

/** 推、例的步换成推演的说法；别的站照六站的说法（SM.TEXT：说出含义、说错在哪、答上了吗……）。 */
const TEXT = {
  derive: { prompt: "先想这一步会得到什么，在纸上推出来，再揭开", ask: "推出来了吗", got: "推出来了", miss: "没推出" },
  example: { prompt: "先在纸上做这一步，再揭开对照", ask: "做出来了吗", got: "做出来了", miss: "没做出" },
};
const textOf = (step) => ({ ...SM.TEXT[step.station], ...(TEXT[step.station] || {}) });

/** 卡片右上角那枚小标签：这一步是什么。 */
const KIND = { recall: "回忆", term: "依据", stem: "题目", pitfall: "易错", compare: "两种讲法", question: "自查", conclusions: "本课结论",
  homework: "作业", refs: "来源", method: "通法", next: "迁移", practice: "练习", records: "记录", answers: "答案", summary: "速查" };
function kindOf(step) {
  if (step.act === "check") return "数值自查";
  if (KIND[step.raw.role]) return KIND[step.raw.role];
  if (step.station === "derive") return step.act === "reveal" ? "推导" : "说明";
  if (step.station === "example") return step.act === "reveal" ? "解题" : "示范";
  return "说明";
}

/** 不编式号的步：问答、易错、来源这类，式子是引用，不是这一幕推出来的。 */
const NO_EQ = new Set(["question", "recall", "conclusions", "pitfall", "compare", "refs", "homework", "answers"]);
/** 一步在原文里的位置。回忆（抽自上一篇）排序幕最前；本课结论排终幕最前（复盘从它开始）。 */
const pos = (s) => (s.raw.start >= 0 ? s.raw.start : s.raw.role === "recall" ? -2 : -1);

/**
 * 把 buildRoute 的路线排成幕。返回 {route, acts, items, byId, materials, question}：
 * acts[i] = {key, kind: pro|core|fin, index, no（序 / I / II… / 终）, name（序幕 / 第一幕… / 终幕）, title, short, page, pageFrom, items}；
 * items[k] = {id（同步的 id）, step（buildRoute 的步）, act, index（幕内第几步）, order（全篇第几步）, eqs（幕内式号）}。
 * materials：接上站里的材料说明（日期、范围、整理说明……），不当一步，序幕的图版摆它们。
 */
function buildFlow(route) {
  const pro = { key: "pro", kind: "pro", line: -1, title: "课前衔接与导入", page: "", pageFrom: "", items: [] };
  const fin = { key: "fin", kind: "fin", line: Infinity, title: "课后巩固与总结", page: "", pageFrom: "", items: [] };
  const core = new Map(), materials = [], preface = [];
  const coreAct = (a) => {
    if (!core.has(a.line)) core.set(a.line, { key: "", kind: "core", line: a.line, title: a.title, page: a.page || "", pageFrom: a.pageFrom || "", items: [] });
    return core.get(a.line);
  };
  for (const s of route.steps) {
    const role = s.raw.role, g = s.group;
    if (s.station === "link" && role === "meta") { materials.push(s); continue; }
    if (role === "recall" || g.area === "head" || g.area === "intro") pro.items.push(s);
    else if (role === "conclusions" || g.area === "after") fin.items.push(s);
    // 「## 课堂核心笔记」底下、第一个小节之前的几句：并进它后面那一幕。
    else if (g.kind === "preface") preface.push(s);
    else if (g.act) coreAct(g.act).items.push(s);
    else pro.items.push(s);
  }
  for (const s of preface) {
    const after = [...core.values()].filter((a) => a.line > pos(s)).sort((a, b) => a.line - b.line)[0];
    (after || coreAct({ line: s.group.line, title: s.group.title })).items.push(s);
  }
  const acts = [pro, ...[...core.values()].sort((a, b) => a.line - b.line), fin].filter((a) => a.items.length);
  let n = 0;
  const seen = new Map(), items = [];
  acts.forEach((a, i) => {
    a.index = i;
    if (a.kind === "core") {
      n++;
      a.no = ROMAN[n - 1] || String(n);
      a.name = `第${cn(n)}幕`;
      const base = `act|${a.title}`, k = (seen.get(base) || 0) + 1;
      seen.set(base, k);
      a.key = k > 1 ? `${base}#${k}` : base;
    } else {
      a.no = a.kind === "pro" ? "序" : "终";
      a.name = a.kind === "pro" ? "序幕" : "终幕";
    }
    a.short = SM.shortTitle(a.title);
    let eq = 0;
    a.items = a.items.sort((x, y) => pos(x) - pos(y) || x.order - y.order).map((step, index) => {
      const it = { id: step.id, step, act: a, index };
      if (step.parts.blocks.length && !NO_EQ.has(step.raw.role)) it.eqs = step.parts.blocks.map(() => ++eq);
      return it;
    });
    if (a.kind === "core") a.widget = a.widget || SW.autoMatchWidget(a);
    items.push(...a.items);
  });
  items.forEach((it, i) => { it.order = i; });
  const out = { route, acts, items, byId: new Map(items.map((it) => [it.id, it])), materials, question: questionOf(route, materials) };
  for (const a of acts) Object.defineProperty(a, "flow", { value: out, enumerable: false, configurable: true });
  for (const it of items) Object.defineProperty(it, "flow", { value: out, enumerable: false, configurable: true });
  return out;
}

const done = (it, record) => SM.isDone(it.step, record);
const miss = (it, record) => SM.isMiss(it.step, record);

/** 一幕的进度：做完几步、全做完没有、去没去过、标红几处、有几处要先想（不是照读的）、本幕自评。 */
function actStatus(act, record) {
  const total = act.items.length, d = act.items.filter((it) => done(it, record)).length;
  return { done: d, total, passed: d === total, visited: act.items.some((it) => (record.steps[it.id] || {}).seen),
    miss: act.items.filter((it) => miss(it, record)).length, asks: act.items.filter((it) => it.step.act !== "read").length,
    rating: (record.acts?.[act.key] || {}).rating || "" };
}

/** 前一步、后一步（跨幕接着走）。 */
const neighbors = (flow, it) => ({ prev: flow.items[it.order - 1] || null, next: flow.items[it.order + 1] || null });
/** 进一幕停在哪：第一步没学过的；都学过就是第一步。 */
const entryOf = (act, record) => act.items.find((it) => !done(it, record)) || act.items[0];
/** 打开时停在哪：记录里学到的那一步（7.10.0 六站记下的也认）；没有就是第一步没学过的。 */
function resume(flow, record) {
  const at = record.at?.step && flow.byId.get(record.at.step);
  if (at) return at;
  return flow.items.find((it) => !done(it, record)) || flow.items[0] || null;
}

/**
 * 这一步了结了没有：数值自查要全对或揭开了答案才算（只交过一次、对了一半的，还停在这一步）；别的同 SM.isDone。
 * 本幕小结只在最后一步了结之后才接上。
 */
function settled(it, record) {
  if (it.step.act !== "check") return done(it, record);
  const s = record.steps[it.id] || {};
  return !!(s.revealed || s.self === "got");
}
/** 前面学过的步最多摆几行，再多的收成一行「前面 N 步」（旧版笔记一个二级标题底下能有几十步）。 */
const KEEP = 8;
/**
 * 纸上怎么摆这一幕：当前之前的压成一行（做过的 ✓ / ✗，跳过没学的灰着），当前一步一张卡，后面的一律不露，只报还有几步
 * （零剧透：标签也不露）。例题的题面（stem）一直全文——后面每一步都要对着它。当前是这一幕最后一步、而且了结了，
 * 底下接本幕小结（end）。前面超过 KEEP 行的，最早的那些收成 folded（几步、几个 ✓ / ✗ / 没学；题面不收），unfold 时全摆。
 * all：本幕全文，整幕照原文摆开、不遮不压。
 */
function streamOf(flow, current, record, { all = false, unfold = false } = {}) {
  const act = current.act, at = current.index;
  const rows = [];
  act.items.forEach((it, i) => {
    if (all) rows.push({ item: it, show: it === current ? "current" : "full", miss: miss(it, record) });
    else if (i === at) rows.push({ item: it, show: "current", miss: miss(it, record) });
    else if (i < at) rows.push({ item: it, show: it.step.raw.role === "stem" ? "full" : done(it, record) ? "done" : "skip", miss: miss(it, record) });
  });
  let folded = null;
  const before = rows.filter((r) => r.show === "done" || r.show === "skip");
  if (!all && !unfold && before.length > KEEP + 1) {
    const gone = new Set(before.slice(0, before.length - KEEP));
    folded = { count: gone.size, done: [...gone].filter((r) => r.show === "done" && !r.miss).length, miss: [...gone].filter((r) => r.miss).length,
      skip: [...gone].filter((r) => r.show === "skip").length };
    for (let i = rows.length - 1; i >= 0; i--) if (gone.has(rows[i])) rows.splice(i, 1);
  }
  const rest = all ? [] : act.items.slice(at + 1);
  return { rows, folded, rest: rest.length, asks: rest.filter((it) => it.step.act !== "read").length,
    end: !all && at === act.items.length - 1 && settled(current, record) };
}

/**
 * 账本上一条的式子：最后一块能排成一行的独立公式；没有就取正文里带等号的行内式（头两个都不长就并排，「主矢……，主矩……」）；
 * 术语卡再退回最长的行内式。（7.10.0 左栏取第一个行内式，「力系搬移」只剩一个孤零零的 R_S——评估 P2-5 的第 1 条。）
 */
function ledgerTex(step) {
  const body = String(step.parts.body || "");
  const result = step.parts.blocks.length ? SM.resultTex(body) : "";
  if (result) return result;
  const inline = [...body.replace(/\$\$[\s\S]*?\$\$/g, " ").matchAll(/\$([^$\n]+)\$/g)].map((m) => m[1].trim());
  const eqs = inline.filter((t) => /=/.test(t));
  if (eqs.length > 1 && eqs[0].length + eqs[1].length <= 80) return `${eqs[0]},\\quad ${eqs[1]}`;
  return eqs[0] || (step.raw.role === "term" ? inline.slice().sort((a, b) => b.length - a.length)[0] || "" : "");
}
/** 不进账本的步：问答、易错、题面、来源、作业——账本只记推出来的式子和本课依据。 */
const LEDGER_SKIP = new Set(["recall", "question", "pitfall", "compare", "conclusions", "stem", "refs", "homework", "answers", "records"]);

/** 过于宽泛的单字母或坐标基矢符号：单独出现时不作为跨幕引用依据，需配合特定物理量或至少两项同时命中。 */
const GENERIC_SYMBOLS = new Set([
  "\\sigma", "\\tau", "\\varepsilon", "\\epsilon", "\\rho", "\\mu", "\\omega", "\\varphi", "\\phi",
  "\\alpha", "\\beta", "\\gamma", "\\lambda", "\\nabla", "\\cos\\theta", "\\sin\\theta",
  "\\vec n", "\\vec s", "\\vec F", "\\vec r", "\\vec e_x", "\\vec e_y", "\\vec e_z",
  "e_x", "e_y", "e_z", "n_x", "n_y", "n_z", "dS", "dA",
]);

/**
 * 提取公式与标题的符号指纹（7.11.x 左栏跨幕调用 & 例题×易错配对共用）：
 * - 标准化向量符号（如 \vec M_P, \vec R_S, \vec t, \vec p_x, \overrightarrow{OP}）
 * - 微元符号（如 \Delta S_x, \Delta S, \Delta V）
 * - 带下标符号（如 M_P, R_S, A_\theta, A_s, \tau_{\mathrm{av}}, \sigma_n, \tau_{ns}, Q_1, Q_2）
 * - 典型比值与三角幂次（如 F/A, F/2, \cos^2\theta, \sin\theta\cos\theta, Fe）
 * - 标题核心词（如 整体平衡, 截面内力, 力系搬移, 作用与反作用, 一点应力）
 */
function symbolsOf(tex, head = "") {
  const raw = String(tex || "");
  const norm = raw
    .replace(/\\vec\s*\{\s*([A-Za-z\\]+)\s*\}/g, "\\vec $1")
    .replace(/\\[dt]frac/g, "\\frac");
  const out = new Set();

  // 1. 向量与有向线段：\vec M_P, \vec R_S, \vec t, \overrightarrow{OP}
  for (const m of norm.matchAll(/\\vec\s*([A-Za-z]+(?:_(?:\{[^}]+\}|[A-Za-z0-9\\]+))?)/g)) {
    out.add(`\\vec ${m[1].replace(/\s+/g, "")}`);
  }
  for (const m of norm.matchAll(/\\overrightarrow\s*\{([^}]+)\}/g)) {
    out.add(`\\overrightarrow{${m[1].replace(/\s+/g, "")}}`);
  }

  // 2. 微元量：\Delta S_x, \Delta S, \Delta V
  for (const m of norm.matchAll(/\\Delta\s*([A-Za-z]+(?:_(?:\{[^}]+\}|[A-Za-z0-9\\]+))?)/g)) {
    out.add(`\\Delta ${m[1].replace(/\s+/g, "")}`);
  }

  // 3. 带下标变量：A_\theta, M_P, R_S, \tau_{\mathrm{av}}, \sigma_n, Q_1, Q_2（支持下标内嵌一层花括号如 \mathrm{av}）
  for (const m of norm.matchAll(/(?:\\[a-zA-Z]+|[A-Za-z])_(?:\{(?:[^{}]|\{[^{}]*\})+\}|\\[a-zA-Z]+|[A-Za-z0-9]+)/g)) {
    const sym = m[0].replace(/\s+/g, "");
    if (/^\\(?:frac|text|mathrm|operatorname|begin|end|left|right)/.test(sym)) continue;
    out.add(sym);
    const stripped = sym.replace(/\\(?:mathrm|text|operatorname)\{([^{}]*)\}/g, "$1");
    if (stripped !== sym) out.add(stripped);
    // 若下标含逗号修饰（如 \tau_{\mathrm{av},\text{双}}），同步保留主符号 \tau_{\mathrm{av}} 与 \tau_{av}
    const baseMatch = /^((?:\\[a-zA-Z]+|[A-Za-z])_\{(?:[^{},]|\{[^{}]*\})+),/.exec(sym);
    if (baseMatch) {
      const mainSym = `${baseMatch[1]}}`;
      out.add(mainSym);
      out.add(mainSym.replace(/\\(?:mathrm|text|operatorname)\{([^{}]*)\}/g, "$1"));
    }
  }

  // 4. 典型组合式与三角幂次
  if (/\\frac\s*\{?\s*F\s*\}?\s*\{?\s*A\s*\}?(?![_A-Za-z])|\bF\s*\/\s*A\b/.test(norm)) out.add("F/A");
  if (/\\frac\s*\{?\s*F\s*\}?\s*\{\s*2\s*A_s\s*\}|\bF\s*\/\s*\(?\s*2(?:\s*A_s)?\b/.test(norm)) out.add("F/2");
  if (/\\frac\s*\{?\s*A\s*\}?\s*\{\s*\\cos\s*\\theta\s*\}|\bA\s*\/\s*\\cos\s*\\theta/.test(norm)) {
    out.add("A/\\cos\\theta");
    out.add("A_\\theta");
  }
  if (/\\cos\^2\s*\\theta/.test(norm)) out.add("\\cos^2\\theta");
  if (/\\sin\^2\s*\\theta/.test(norm)) out.add("\\sin^2\\theta");
  if (/\\sin\s*\\theta\s*\\cos\s*\\theta/.test(norm)) out.add("\\sin\\theta\\cos\\theta");
  if (/\\cos\s*\\theta/.test(norm)) out.add("\\cos\\theta");
  if (/\\sin\s*\\theta/.test(norm)) out.add("\\sin\\theta");
  if (/\bF\s*(?:\\,\s*)?e\b/.test(norm)) out.add("Fe");

  // 5. 物理常用希腊字母与微分算子
  for (const m of norm.matchAll(/\\(?:sigma|tau|varepsilon|epsilon|rho|mu|omega|varphi|phi|alpha|beta|gamma|lambda|nabla)\b/g)) {
    out.add(m[0]);
  }

  // 6. 标题核心词提取
  const cleanHead = String(head || "")
    .replace(/[（(][^（）()]*[）)]/g, " ")
    .replace(/^(?:步骤[一二三四五六七八九十\d]+|例\s*\d+|定理|公式|定义|命题|推论)\s*[·：:、.\s]*/g, "")
    .replace(/\$[^$]*\$/g, " ")
    .trim();
  if (cleanHead) {
    for (const seg of cleanHead.split(/[：:——·、，,]+/)) {
      const whole = seg.trim();
      if (/^[\u4e00-\u9fa5]{2,8}$/.test(whole) && !/^(?:本课|本节|第一|第二|第三|思路|结果|检查|说明|小结|复习|总结)$/.test(whole)) {
        out.add(whole);
      }
      for (const part of whole.split(/(?:与|及|和|\s)+/)) {
        const w = part.trim();
        if (/^[\u4e00-\u9fa5]{2,6}$/.test(w) && !/^(?:本课|本节|第一|第二|第三|思路|结果|检查|说明|小结|复习|总结)$/.test(w)) {
          out.add(w);
        }
      }
    }
  }

  return [...out];
}

/** 判断账本条目 symbols 是否在当前步（step）中被调用。 */
function isStepCiting(step, entrySymbols, isSameItem = false) {
  if (isSameItem) return true;
  if (!step || !entrySymbols?.length) return false;
  const md = String(step.raw?.markdown || step.parts?.body || "");
  const head = String(step.parts?.head || step.raw?.label || "");
  const curSyms = new Set(symbolsOf(md, head));
  let genericHits = 0;
  for (const sym of entrySymbols) {
    const isChinese = /^[\u4e00-\u9fa5]{2,}$/.test(sym);
    if (isChinese) {
      if (sym.length >= 3 && (md.includes(sym) || head.includes(sym))) return true;
      if (curSyms.has(sym)) genericHits++;
      continue;
    }
    if (curSyms.has(sym)) {
      if (/^(?:\\vec\s*)?e_[xyz123]$/.test(sym)) continue;
      if (!GENERIC_SYMBOLS.has(sym)) return true;
      genericHits++;
    }
  }
  return genericHits >= 2;
}

/**
 * 公式与依据账本：学过的步攒下的式子和术语（依据卡），按讲课先后；当前这一幕的标 now，当前步跨幕或同幕实际调用的标 cited。
 * 遮着没揭开的不进账本（零剧透）；数值自查只是数，不进。
 */
function ledgerOf(flow, current, record) {
  const out = [];
  const curStep = current?.step || null;
  for (const it of flow.items) {
    const s = it.step;
    if (LEDGER_SKIP.has(s.raw.role) || s.act === "check" || !done(it, record)) continue;
    const tex = ledgerTex(s);
    if (!tex && s.raw.role !== "term") continue;
    const head = s.parts.head || s.raw.label || "";
    const symbols = symbolsOf(tex || s.parts.body || "", head);
    const cited = isStepCiting(curStep, symbols, it === current);
    out.push({ item: it, tex, gist: tex ? "" : SM.firstSentence(s.parts.body), now: it.act === current.act, cited, symbols });
  }
  return out;
}

/**
 * 图版：这一幕里、当前这步和它之前已经学过（照读看到、揭开过）的步挂着的图。有题目的幕（例题）往下接，前一张留着；
 * 别的幕只放最近一张。揭开这一步才换上它的图——图上常写着这一步的结果。known：本幕已推出的带号式子。
 */
function plateOf(flow, current, record, { all = false } = {}) {
  const act = current.act;
  const shown = (it) => all || done(it, record) || (it === current && (it.step.act === "read" || (record.steps[it.id] || {}).revealed));
  const pool = all ? act.items : act.items.slice(0, current.index + 1);
  const figures = pool.filter((it) => it.step.figures.length && shown(it)).flatMap((it) => it.step.figures.map((f) => ({ ...f, item: it })));
  const stack = act.items.some((it) => it.step.raw.role === "stem");
  const known = pool.filter((it) => it.eqs && shown(it)).flatMap((it) => it.step.parts.blocks.map((tex, k) => ({ n: it.eqs[k], tex: SM.stripCue(tex), item: it })));
  return { figures: stack ? figures : figures.slice(-1), stack, known };
}

/** 一幕里笔记标了 ==结论== 的句子（本幕小结摆它们）。终幕开头那一步汇总全篇，不算。 */
const conclusionsOf = (act) => act.items.filter((it) => it.step.raw.role !== "conclusions").flatMap((it) => it.step.raw.conclusions || []);

/** 「p.6–8」「p.2、24」→ [6, 7, 8]、[2, 24]：板书页码条上标这一幕讲在哪几页。 */
function pagesOf(page) {
  const out = new Set();
  for (const part of String(page || "").replace(/^p\./, "").split("、")) {
    const m = /^(\d+)(?:–(\d+))?$/.exec(part.trim());
    if (!m) continue;
    const a = Number(m[1]), b = Math.min(Number(m[2] || m[1]), a + 60);
    for (let k = a; k <= b; k++) out.add(k);
  }
  return [...out];
}

// ---- 本课要回答 -------------------------------------------------------------------

const plain = (md) => String(md || "").replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, "$2").replace(/\[\[([^\]]+)\]\]/g, "$1").replace(/\*\*/g, "");
/** 课前衔接里点明的那个问题：「核心问题变成“同样的合力，在截面内怎样分担”」。 */
const NAMED = /(?:核心问题|本课问题|中心问题|主要问题|要回答的问题|关键问题)[^“"「『。；\n]{0,8}[“"「『]([^”"」』\n]{4,60})[”"」』]/;
const ASKS = /怎样|怎么|如何|为什么|为何|什么|哪|是否|能否|多少|几/;
/** 课前衔接里自己就是一句问句的（「……为什么……？」），排除回忆（问的是上一篇）。 */
const QUESTION = /[^。；！？!?\n“”"「」]{6,60}[？?]/;
/**
 * 纸顶上那一条：这节课要回答什么。先找课前衔接里点明的「核心问题」，再找课前衔接里的一句问句，都没有就退回摘要的头一句
 * （标「本课摘要」，不冒充问题）。
 */
function questionOf(route, materials = []) {
  const pool = [...materials, ...route.steps.filter((s) => s.raw.role !== "recall" && (s.group.area === "intro" || s.group.area === "head"))];
  // 取自哪：有加粗标签的写标签（「日期核实」），没有的写它所在的小节。
  const from = (s) => (s.raw.labelFrom === "bold" ? SM.labelOf(s, 12) : s.group.kind === "head" ? "" : SM.shortTitle(s.group.title));
  for (const s of pool) {
    const m = NAMED.exec(plain(s.raw.markdown));
    if (m) {
      const text = m[1].trim().replace(/[。.]$/, "");
      return { kind: "ask", text: /[？?]$/.test(text) || !ASKS.test(text) ? text : `${text}？`, from: from(s) };
    }
  }
  for (const s of pool) {
    const m = QUESTION.exec(plain(s.raw.markdown).replace(/\$[^$]*\$/g, (x) => x.replace(/[？?]/g, "")));
    if (m) return { kind: "ask", text: m[0].trim(), from: from(s) };
  }
  const summary = route.head.summary?.fromFrontmatter ? route.head.summary.markdown : String(route.head.summary?.markdown || route.note.meta.summary || "")
    .replace(/^>\s?/gm, "").replace(/^\s*\[![^\]]*\][-+]?.*\n/, "");
  const first = SM.firstSentence(summary);
  return first ? { kind: "summary", text: first, from: "" } : null;
}

/** 标红的步（自评没想到、自查没答上），终幕的图版列出来，点了回到那一步。 */
const missed = (flow, record) => flow.items.filter((it) => miss(it, record));

// ---- 例题 × 易错自动微过招 & 终幕易错溯源（7.11.x L1 减负引擎） -----------------

const DOMAIN_TERMS = [
  "斜面面积", "斜截面", "剪切面", "双剪", "单剪", "单搭接", "平均值", "局部值", "局部应力",
  "主矢", "主矩", "加载端", "偏心", "顺时针", "逆时针", "力系搬移", "附加力偶", "四面体",
  "体力", "面力", "整体平衡", "截面内力", "一点应力", "切应力互等", "平行移轴", "惯性矩",
  "极惯性矩", "截面模量", "形心", "弯矩", "剪力", "轴力", "虚功", "自由度", "静定", "超静定",
  "几何不变", "瞬变", "质量衡算", "摩尔衡算", "能量衡算", "循环流", "驰放", "单程转化率",
  "总转化率", "基尔霍夫", "戴维南", "诺顿", "叠加定理", "相量", "阻抗", "一阶电路", "时间常数",
  "伯努利", "雷诺数", "层流", "湍流", "牛顿内摩擦", "流体静力学", "边界层", "阻力系数",
  "力臂", "内铰", "支座", "自由端", "积分常数", "集中力", "集中力偶", "分布载荷", "斜杆",
  "刚体", "自由体", "作用线", "力矩", "索力", "切口", "折角", "静水压强", "表压", "绝压",
];

/** 提取用于「例题 ↔ 易错点 / 推导步」配对的数学符号与领域关键词集合。 */
function matchTokensOf(md, head = "") {
  const text = String(md || "");
  const title = String(head || "");
  const syms = new Set(symbolsOf(text, title));
  const combined = `${title} ${text}`;
  for (const term of DOMAIN_TERMS) {
    if (combined.includes(term)) syms.add(term);
  }
  // 显式例题编号引用（如「例 1」「例题 2」「例 8.1」统一规范为「例1」「例8.1」）
  for (const m of combined.matchAll(/例(?:题)?\s*(\d+(?:\.\d+)?)/g)) {
    syms.add(`例${m[1]}`);
  }
  // 特征数值（两位及以上整数、小数或典型分数 1/3、2/3，如 55°、2092、141.1）
  for (const m of combined.matchAll(/\b(?:\d{2,}(?:\.\d+)?|\d+\.\d+|[12]\/3)\b/g)) {
    syms.add(m[0]);
  }
  // 从标题中提取 2–4 字中文实词片段（如「少一个余弦」→「余弦」，「搬力不搬矩」→「搬力」「搬矩」）
  for (const m of title.matchAll(/[\u4e00-\u9fa5]{2,4}/g)) {
    const w = m[0].replace(/^(?:把|将|在|从|对|用|由|当|与|及|或|和)/, "").replace(/(?:时|中|里|后|前|下|上)$/, "");
    if (w.length >= 2 && !/^(?:易错|注意|常见|错误|误区|步骤|例题|问题|自查|复习|总结)$/.test(w)) {
      syms.add(w);
    }
  }
  if (/余弦|\\cos\s*\\theta/.test(combined)) syms.add("\\cos\\theta");
  if (/正弦|\\sin\s*\\theta/.test(combined)) syms.add("\\sin\\theta");
  return [...syms];
}

/** 计算两个 token 集合的重合项与加权得分。 */
function scoreTokenOverlap(tokensA, textA, tokensB, textB, prioritySyms = new Set()) {
  const setB = new Set(tokensB);
  const shared = [];
  let score = 0;
  for (const t of tokensA) {
    const isChinese = /^[\u4e00-\u9fa5]{2,}$/.test(t);
    const hit = setB.has(t) || (isChinese && t.length >= 2 && textB.includes(t));
    if (!hit) continue;
    shared.push(t);
    if (prioritySyms.has(t)) score += 3.5;
    else if (!isChinese && !GENERIC_SYMBOLS.has(t)) score += 2.5;
    else if (!isChinese) score += 1.2;
    else score += t.length >= 3 ? 2.0 : 1.2;
  }
  return { shared, score };
}

/**
 * 同节「例题 × 易错点」自动配对生成微过招：
 * 1. 计算当前幕中 example 与全篇 pitfall 条目的数学符号/核心词重合度；
 * 2. 若重合度 >= 2，返回挂载在该例题题面（stem）下方的微过招描述对象：
 *    - 干扰项 A（distractor）：取配对 pitfall 中的错误算式/断言；
 *    - 正确项 B（correct）：取本例题最后一步的 resultTex 及核心判据句。
 */
function autoChallengeOf(act, flowArg) {
  const flow = flowArg || act?.flow;
  if (!act?.items?.length || !flow?.items?.length) return null;
  const exItems = act.items.filter((it) => it.step.station === "example");
  if (!exItems.length) return null;

  const pitfalls = flow.items.filter((it) => it.step.raw.role === "pitfall");
  if (!pitfalls.length) return null;

  const stemItem = exItems.find((it) => it.step.raw.role === "stem") || exItems[0];
  const solveItems = exItems.filter((it) => it.step.raw.role !== "stem" && it.step.act !== "check");
  const poolItems = solveItems.length ? solveItems : exItems;

  // 找本例题的核心结果步：优先取含独立公式块（$$...$$）的最后一步，否则取含行内等式的最后一步
  let resultItem = poolItems[poolItems.length - 1];
  let exResultTex = "";
  for (let i = poolItems.length - 1; i >= 0; i--) {
    const candidate = poolItems[i];
    if (candidate.step.parts.blocks.length) {
      const rTex = SM.resultTex(candidate.step.parts.body);
      if (rTex) {
        resultItem = candidate;
        exResultTex = rTex;
        break;
      }
    }
  }
  if (!exResultTex) {
    for (let i = poolItems.length - 1; i >= 0; i--) {
      const candidate = poolItems[i];
      const rTex = ledgerTex(candidate.step);
      if (rTex) {
        resultItem = candidate;
        exResultTex = rTex;
        break;
      }
    }
  }
  const exText = exItems.map((it) => `${it.step.parts.head || ""} ${it.step.raw.markdown || ""}`).join("\n");
  const exHead = `${act.title || ""} ${exItems.map((it) => it.step.parts.head || "").join(" ")}`;
  const exTokens = matchTokensOf(exText, exHead);
  const resultSyms = new Set(symbolsOf(exResultTex, act.title || ""));

  let best = null;
  for (const pItem of pitfalls) {
    const pStep = pItem.step;
    const pHead = pStep.parts.head || pStep.raw.label || "";
    const pBody = pStep.parts.body || pStep.raw.markdown || "";
    const pText = `${pHead} ${pBody}`;
    const pTokens = matchTokensOf(pBody, pHead);
    const { shared, score: rawScore } = scoreTokenOverlap(pTokens, pText, exTokens, exText, resultSyms);
    if (shared.length < 2) continue;
    // 含显式错式对比（「只…遗漏…」「正确结果是…」「不能…」）或来自终幕辨析站的易错条目优先作为过招题
    const hasContrast = /只.*遗漏|正确结果|误|不能|无条件|单凭/.test(pBody) ? 1.5 : 0;
    const fromDiscern = pItem.act.kind === "fin" ? 1.0 : 0;
    const totalScore = rawScore + hasContrast + fromDiscern;
    if (!best || totalScore > best.score) {
      best = { pItem, pStep, pHead, pBody, pTokens, pText, shared, score: totalScore };
    }
  }
  if (!best) return null;

  const { pItem, pStep, pHead, pBody, pTokens, pText, shared } = best;
  // 若本例题无独立公式块，则在例题各步中优先取与该易错点重合最高且带公式的一步作为正确项来源
  if (!resultItem.step.parts.blocks.length) {
    let bestStepScore = -1;
    for (const candidate of poolItems) {
      const rTex = SM.resultTex(candidate.step.parts.body) || ledgerTex(candidate.step);
      if (!rTex) continue;
      const cText = `${candidate.step.parts.head || ""} ${candidate.step.raw.markdown || ""}`;
      const cTokens = matchTokensOf(cText, candidate.step.parts.head || "");
      const { score: sScore } = scoreTokenOverlap(pTokens, pText, cTokens, cText);
      if (sScore > bestStepScore) {
        bestStepScore = sScore;
        resultItem = candidate;
        exResultTex = rTex;
      }
    }
  }
  const pInline = [...pBody.matchAll(/\$([^$\n]+)\$/g)].map((m) => m[1].trim());
  const wrongTex = pInline[0] || "";
  const wrongSentence = SM.firstSentence(pBody) || pHead;
  const distractorLabel = pHead ? `${pHead}：${wrongSentence}` : wrongSentence;

  const conclusions = exItems.flatMap((it) => it.step.raw.conclusions || []);
  const ideaItem = exItems.find((it) => /^思路/.test(it.step.parts.head || ""));
  const judgment = conclusions[0]
    || (ideaItem && SM.firstSentence(ideaItem.step.parts.body))
    || SM.firstSentence(resultItem.step.parts.body)
    || SM.firstSentence(stemItem.step.parts.body)
    || act.title;
  const correctLabel = exResultTex ? `$${exResultTex}$ — ${judgment}` : judgment;

  const distractor = {
    key: "A",
    label: distractorLabel,
    text: wrongSentence,
    tex: wrongTex,
    ok: false,
    reason: pBody,
  };
  const correct = {
    key: "B",
    label: correctLabel,
    text: judgment,
    tex: exResultTex,
    ok: true,
    reason: judgment,
  };

  return {
    id: `challenge|${act.key}`,
    act,
    actKey: act.key,
    stem: stemItem,
    stemStep: stemItem.step,
    target: resultItem,
    targetStep: resultItem.step,
    step: resultItem.step,
    pitfall: pStep,
    pitfallStep: pStep,
    pitfallItem: pItem,
    pitfallHead: pHead,
    pitfallBody: pBody,
    sharedSymbols: shared,
    symbols: shared,
    overlap: shared.length,
    resultTex: exResultTex,
    judgment,
    title: "独立推演微过招",
    prompt: `先做关键判断（辨析「${pHead}」），再展开逐步推演与数值自查：`,
    distractor,
    correct,
    options: [distractor, correct],
  };
}

/**
 * 为终幕（或任意位置）的易错点自动匹配正文中的源头例题或推导步：
 * 扫描全篇核心幕中的 example / derive 步骤，按符号与核心词重合度选出最匹配的一步。
 */
function matchSourceStep(pitfallStep, flowArg) {
  const flow = flowArg || pitfallStep?.flow;
  const pStep = pitfallStep?.step || pitfallStep;
  if (!pStep || !flow?.items?.length) return null;

  const pHead = pStep.parts?.head || pStep.raw?.label || "";
  const pBody = pStep.parts?.body || pStep.raw?.markdown || "";
  const pText = `${pHead} ${pBody}`;
  const pTokens = matchTokensOf(pBody, pHead);

  const candidates = flow.items.filter(
    (it) =>
      (it.step.station === "example" || it.step.station === "derive") &&
      it.step.raw.role !== "pitfall" &&
      it.step.act !== "check"
  );
  if (!candidates.length) return null;

  let best = null;
  for (const it of candidates) {
    const s = it.step;
    const sHead = `${it.act.title || ""} ${s.parts.head || s.raw.label || ""}`;
    const sBody = s.raw.markdown || s.parts.body || "";
    const sText = `${sHead} ${sBody}`;
    const sTokens = matchTokensOf(sBody, sHead);
    const stepOnlyTokens = new Set(matchTokensOf(sBody, s.parts.head || s.raw.label || ""));
    const { shared, score: baseScore } = scoreTokenOverlap(pTokens, pText, sTokens, sText, stepOnlyTokens);
    if (!shared.length) continue;

    // 同小节同源加分；具体推导/解题步（非题面 stem）加分
    const sameGroupBonus = pStep.group?.title && s.group?.title === pStep.group.title ? 3.0 : 0;
    const roleBonus = s.raw.role === "step" ? 0.5 : 0;
    const totalScore = baseScore + sameGroupBonus + roleBonus;
    if (!best || totalScore > best.score) {
      best = { it, shared, score: totalScore };
    }
  }
  if (!best) return null;

  const { it, shared } = best;
  return {
    id: it.id,
    item: it,
    step: it.step,
    act: it.act,
    station: it.step.station,
    group: it.step.group,
    parts: it.step.parts,
    raw: it.step.raw,
    title: it.act.title,
    short: it.act.short,
    label: `${it.act.short} · ${SM.labelOf(it.step, 14)}`,
    sharedSymbols: shared,
  };
}

/** 判断 SVG 标注是否为题面已知条件（如 F = 12 kN, θ = 30°, A = 400 mm², d = 10 mm）。 */
function isKnownGiven(raw) {
  const s = String(raw || '').trim();
  return /^(?:[FPqLlabdAehtRr]|\\?(?:theta|alpha)|[θα])\s*=\s*[-+]?\d+(?:\.\d+)?\s*(?:kN|N|m|mm|cm|mm²|mm\^2|MPa|GPa|°|deg|rad|V|A|Ω|W|Hz|s)?$/i.test(s);
}

/**
 * 动态遮罩 SVG 内的剧透计算结果（层一零手写防剧透）：
 * 未解锁（!unlocked）时，将含等号的结果式（排除已知条件）右侧替换为 "? (待解锁)"；解锁后恢复原文。
 */
function maskSvgSpoilers(rootEl, unlocked) {
  if (!rootEl || typeof rootEl.querySelectorAll !== 'function') return;
  const svgs = rootEl.tagName?.toLowerCase() === 'svg' ? [rootEl] : [...rootEl.querySelectorAll('svg')];
  for (const svgEl of svgs) {
    for (const t of svgEl.querySelectorAll('text')) {
      const raw = t.dataset?.rawText ?? (t.dataset && (t.dataset.rawText = t.textContent)) ?? t.textContent;
      if (!unlocked && /([A-Za-z_\u0391-\u03C90-9]+\s*=\s*)([^=]+)$/.test(raw) && !isKnownGiven(raw)) {
        t.textContent = raw.replace(/=\s*[^=]+$/, '= ? (待解锁)');
        t.classList?.add('is-masked-spoiler');
      } else {
        t.textContent = raw;
        t.classList?.remove('is-masked-spoiler');
      }
    }
  }
}

module.exports = {
  ROMAN, TEXT, KEEP, textOf, kindOf, cn, buildFlow, actStatus, neighbors, entryOf, resume, settled, streamOf,
  ledgerTex, symbolsOf, ledgerOf, plateOf, conclusionsOf, pagesOf, questionOf, missed, autoChallengeOf, matchSourceStep,
  isKnownGiven, maskSvgSpoilers,
};
