"use strict";

/**
 * 课堂笔记 → 叙事推演流。纯函数；原文、公式、图片和旧步骤 id 不改写。
 * 复习速刷仍使用原 route；只有 narrativeRoute 的幕边界和首学展示策略会调整。
 * 拿不准的内容只报 diagnostics，可由按篇 JSON 编排补充；不调用模型补造教学内容。
 */
const NS = require("./note-stations");
const SM = require("./study-model");
const SF = require("./study-flow");
const SW = require("./study-widgets");
const RR = require("./reading-rail-model");

const VERSION = 1;
const PLAN_ROOT = "03 知识库/研读";
const LONG_ACT = 24;
const INTRO = /^(?:课前衔接(?:与导入)?|课前导入|课前回顾|课前准备|前置知识|预备知识|课程导入|本课导入|引言|导入)$/;
const CORE = /^(?:课堂核心笔记|课堂笔记|课堂核心|核心笔记|课堂内容|课程内容|核心内容|本节内容|知识讲解|正文)$/;
const AFTER = /^(?:课后巩固(?:与总结)?|课后总结(?:与自查)?|课后回顾|总结与自查|总结与复习|课后整理)$/;
const AFTER_LEAF = /^(?:总结|小结|自查|自测|易错|公式速查|来源|引用|参考|作业|术语对照|勘误)/;
const EXAMPLE = /^(?:例\s*\d|例题|习题|练习题|题目|综合题|课后例|课后题|补充习题|example\b|exercise\b)/i;
const OBJECT = v => v && typeof v === "object" && !Array.isArray(v);
const own = (v, k) => Object.prototype.hasOwnProperty.call(v, k);
const normalize = text => String(text || "").replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
const plain = text => String(text || "").replace(/\*\*|==/g, "").trim();
function titleOf(text) {
  return RR.pageOf(plain(text)).title.replace(/^\s*(?:\d+(?:\.\d+)*(?:\s*[·.、．:：]\s*|\s+)|[一二三四五六七八九十百]+[、．.]\s*)/, "").trim();
}
function areaOf(title) {
  const t = titleOf(title);
  return INTRO.test(t) ? "intro" : CORE.test(t) ? "core" : AFTER.test(t) ? "after" : null;
}
const wrapper = title => INTRO.test(titleOf(title)) || CORE.test(titleOf(title)) || AFTER.test(titleOf(title));
function sourceHash(text) {
  let h = 2166136261;
  for (const c of normalize(text)) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619); }
  return `fnv1a-${(h >>> 0).toString(16).padStart(8, "0")}`;
}
function planPath(notePath) {
  const parts = String(notePath || "").replace(/\\/g, "/").split("/");
  const name = parts.pop() || "未命名.md", course = parts.pop() || "未分类";
  if ([course, name].some(x => x === "." || x === "..")) throw Error("无效的课堂笔记路径");
  return `${PLAN_ROOT}/${course}/${name.replace(/\.md$/i, "")}.json`;
}
function checkKeys(value, allowed, where) {
  if (!OBJECT(value)) throw Error(`${where} 必须是对象`);
  const extra = Object.keys(value).find(k => !allowed.includes(k));
  if (extra) throw Error(`${where} 不支持字段「${extra}」`);
}
function textField(value, where) {
  if (typeof value !== "string" || !value.trim()) throw Error(`${where} 必须是非空文字`);
  return value.trim();
}
function validateAnchor(anchor, where, step = false) {
  checkKeys(anchor, step ? ["heading", "label", "occurrence"] : ["heading", "occurrence"], where);
  textField(anchor.heading, `${where}.heading`);
  if (step) textField(anchor.label, `${where}.label`);
  if (anchor.occurrence !== undefined && (!Number.isInteger(anchor.occurrence) || anchor.occurrence < 1)) throw Error(`${where}.occurrence 必须是从 1 开始的整数`);
}
function parseConfig(value, {path = ""} = {}) {
  if (value === undefined || value === null || value === "") return null;
  let cfg;
  try { cfg = typeof value === "string" ? JSON.parse(value.replace(/^\uFEFF/, "")) : value; } catch (error) { throw Error(`研读编排 JSON 无效：${error.message}`); }
  checkKeys(cfg, ["version", "source", "sourceHash", "question", "mode", "acts", "steps"], "研读编排");
  if (cfg.version !== VERSION) throw Error(`研读编排 version 必须为 ${VERSION}`);
  if (cfg.source !== undefined) { textField(cfg.source, "source"); if (path && cfg.source !== path) throw Error(`编排 source 与当前笔记不符：${cfg.source}`); }
  for (const k of ["sourceHash", "question"]) if (cfg[k] !== undefined) textField(cfg[k], k);
  if (cfg.mode !== undefined && !["learn", "original"].includes(cfg.mode)) throw Error("mode 只能是 learn 或 original");
  for (const k of ["acts", "steps"]) if (cfg[k] !== undefined && !Array.isArray(cfg[k])) throw Error(`${k} 必须是数组`);
  for (const [i, a] of (cfg.acts || []).entries()) {
    checkKeys(a, ["anchor", "title", "intro", "summary", "widget"], `acts[${i}]`); validateAnchor(a.anchor, `acts[${i}].anchor`);
    for (const k of ["title", "intro", "summary"]) if (a[k] !== undefined) textField(a[k], `acts[${i}].${k}`);
    if (a.widget !== undefined && a.widget !== null) a.widget = SW.parseWidgetConfig(a.widget, `acts[${i}].widget`);
  }
  for (const [i, s] of (cfg.steps || []).entries()) {
    checkKeys(s, ["anchor", "mode"], `steps[${i}]`); validateAnchor(s.anchor, `steps[${i}].anchor`, true);
    if (!["read", "reveal"].includes(s.mode)) throw Error(`steps[${i}].mode 只能是 read 或 reveal`);
  }
  return cfg;
}
function resolve(candidates, anchor, where) {
  if (!candidates.length) throw Error(`${where} 锚点失效：${anchor.heading}${anchor.label ? ` / ${anchor.label}` : ""}`);
  if (candidates.length > 1 && anchor.occurrence === undefined) throw Error(`${where} 锚点不唯一，请声明 occurrence：${anchor.heading}`);
  const hit = candidates[(anchor.occurrence || 1) - 1];
  if (!hit) throw Error(`${where} occurrence 超出匹配范围：${anchor.heading}`);
  return hit;
}

/** 使用阅读器识别的块保护公式、代码、引用及 frontmatter；只提升孤立的编号标题。 */
function outlineOf(text) {
  const src = normalize(text), lines = src.split("\n"), doc = RR.scan(src);
  const headings = doc.headings.map(h => ({line: h.line, level: h.level, title: h.heading, virtual: false}));
  const numbered = /^(?:\*\*)?((?:[一二三四五六七八九十百]+[、．.]|第[一二三四五六七八九十百\d]+[章节]|\d+(?:\.\d+)*[.、．)]\s+)\s*[^。！？!?\n]{1,60}?)(?:\*\*)?\s*$/;
  const possible = [];
  for (const b of doc.blocks) {
    if (!["para", "list"].includes(b.type)) continue;
    for (let i = b.start; i <= b.end; i++) {
      const line = lines[i].trim();
      if (i !== b.start || i !== b.end || !line || /[$`<>]|^>/.test(line)) continue;
      const m = numbered.exec(line);
      if (m && (!line.startsWith("**") || line.endsWith("**"))) possible.push({line: i, title: plain(m[1])});
    }
  }
  // 一个孤立的编号很可能是正文，至少出现两处才按旧式章节标记处理。
  if (possible.length >= 2) for (const h of possible) {
    const parent = doc.headings.filter(x => x.line < h.line).at(-1);
    headings.push({...h, level: Math.min(6, (parent?.level || 1) + 1), virtual: true});
  }
  headings.sort((a, b) => a.line - b.line);
  const stack = [];
  for (const h of headings) {
    while (stack.length && stack.at(-1).level >= h.level) stack.pop();
    h.parent = stack.at(-1) || null; h.children = []; h.end = lines.length;
    h.parent?.children.push(h); stack.push(h);
  }
  for (let i = 0; i < headings.length; i++) for (let j = i + 1; j < headings.length; j++) if (headings[j].level <= headings[i].level) { headings[i].end = headings[j].line; break; }
  return {doc, headings, lines};
}
const within = (h, line) => h.line <= line && line < h.end;
const position = s => s.raw.start >= 0 ? s.raw.start : -1;
function inheritedArea(h) {
  for (let p = h; p; p = p.parent) { const area = areaOf(p.title); if (area) return area; }
  // 旧笔记的独立「总结／来源」可作收束；核心讲解里的「易错」仍留在原位置。
  for (let p = h; p; p = p.parent) if (p.level <= 2 && AFTER_LEAF.test(titleOf(p.title))) return "after";
  return "core";
}
// 首学先讲解，再用笔记里已有的自查检验；不要求先猜未学过的定义、推导和例题。
const defaultLearnMode = s => s.act === "reveal" && !["question", "recall", "pitfall"].includes(s.raw.role) ? "read" : s.act;

function compileNarrative(note, route, {text, config = null} = {}) {
  if (typeof text !== "string") throw Error("叙事解析需要原笔记 text");
  const cfg = parseConfig(config, {path: note.path}), {doc, headings, lines} = outlineOf(text), diagnostics = [];
  const directives = SW.scanNoteDirectives(doc, lines);
  const diagnose = (code, message, line = null, severity = "warning") => diagnostics.push({code, severity, message, ...(line === null ? {} : {line})});
  if (note.coverage.missing.length || note.coverage.double.length) throw Error(`笔记覆盖检查未通过：漏 ${note.coverage.missing.length} 处、重复 ${note.coverage.double.length} 处`);
  if (cfg?.sourceHash && cfg.sourceHash !== sourceHash(text)) diagnose("SOURCE_CHANGED", "笔记内容已变化，请复核编排中的引入与小结");
  const selected = new Set(), overrides = new Map();
  const protectedHead = h => EXAMPLE.test(titleOf(h.title)) || route.steps.some(s => s.group.kind === "example" && s.group.line === h.line);
  function select(h) {
    if (h.level === 1) { h.children.forEach(select); return; }
    if (inheritedArea(h) !== "core") return;
    if (wrapper(h.title) && h.children.length) { h.children.forEach(select); return; }
    selected.add(h);
    const count = route.steps.filter(s => within(h, position(s))).length;
    if (count > LONG_ACT && h.children.length >= 2 && !protectedHead(h)) {
      h.children.forEach(select);
      diagnose("SPLIT_LONG_SECTION", `按下级标题细分「${h.title}」，保留原文先后`, h.line, "info");
    }
  }
  headings.filter(h => !h.parent).forEach(select);
  for (const [i, a] of (cfg?.acts || []).entries()) {
    const h = resolve(headings.filter(h => titleOf(h.title) === titleOf(a.anchor.heading)), a.anchor, `acts[${i}]`);
    if (inheritedArea(h) !== "core" || h.level === 1) throw Error(`acts[${i}] 只能指向课堂核心的小节标题`);
    if (overrides.has(h)) throw Error(`同一幕被重复编排：${h.title}`);
    if (route.steps.some(s => s.raw.ranges?.some(([start, end]) => start < h.line && h.line <= end))) throw Error(`acts[${i}] 标题位于不可分割的步骤内，请选择题目或代码外的标题：${h.title}`);
    selected.add(h); overrides.set(h, a);
  }
  const boundaries = [...selected].sort((a, b) => a.line - b.line);
  const owner = s => boundaries.filter(h => within(h, position(s))).at(-1) || null;
  const fallback = {line: headings.find(h => h.level === 1)?.line ?? 0, title: note.meta.title || "课堂内容", virtual: true};
  const copies = route.steps.map(s => {
    const at = position(s);
    if (at < 0 || ["recall", "conclusions"].includes(s.raw.role)) return {...s};
    const h = owner(s), containing = headings.filter(x => within(x, at)).at(-1);
    let area = containing ? inheritedArea(containing) : s.group.area;
    let a = h;
    if (!a && area !== "intro" && area !== "after" && !["links", "summary", "meta"].includes(s.raw.role)) {
      if (!headings.some(x => x.level > 1) || s.group.area !== "head") { a = fallback; area = "core"; }
    }
    const page = a ? RR.pageOf(a.title) : null;
    const act = a ? {line: a.line, title: overrides.get(a)?.title || page.title, page: page.page || s.group.act?.page || "", pageFrom: s.group.pageFrom || ""} : s.group.act;
    const group = {...s.group, area: a ? "core" : area, act};
    const mode = cfg?.mode === "original" ? s.act : defaultLearnMode(s);
    return {...s, group, act: mode};
  });
  const modeOverrides = new Set();
  for (const [i, c] of (cfg?.steps || []).entries()) {
    const matches = copies.filter(s => [s.group.title, owner(s)?.title, s.group.act?.title].some(t => titleOf(t) === titleOf(c.anchor.heading)) && plain(s.raw.label || s.parts.head) === plain(c.anchor.label));
    const hit = resolve(matches, c.anchor, `steps[${i}]`);
    if (modeOverrides.has(hit.id)) throw Error(`同一步被重复编排：${c.anchor.label}`);
    if (["check", "ask"].includes(hit.act)) throw Error(`不能用展示策略覆盖自查判定：${c.anchor.label}`);
    modeOverrides.add(hit.id); hit.act = c.mode;
  }
  const byId = new Map(copies.map(s => [s.id, s]));
  const narrativeRoute = {...route, steps: copies, byId, stations: route.stations.map(st => ({...st, steps: st.steps.map(s => byId.get(s.id))}))};
  const flow = SF.buildFlow(narrativeRoute);
  for (const a of flow.acts) {
    if (a.kind !== "core") continue;
    const h = boundaries.find(h => h.line === a.line), custom = overrides.get(h);
    const nextBoundary = boundaries.find(b => b.line > a.line);
    const endLine = Math.min(h ? h.end : lines.length, nextBoundary ? nextBoundary.line : lines.length);
    const commentWidget = directives.find(d => d.line >= a.line && d.line < endLine) || null;
    a.anchor = h ? {heading: h.title, occurrence: headings.filter(x => titleOf(x.title) === titleOf(h.title) && x.line <= h.line).length} : null;
    if (custom?.intro) a.intro = custom.intro;
    if (custom?.summary) a.summary = custom.summary;
    a.widget = SW.resolveActWidget(a, {customWidget: custom?.widget || null, commentWidget});
    if (a.items.length > LONG_ACT) diagnose("LONG_ACT", `「${a.title}」有 ${a.items.length} 步，建议人工核对幕边界`, a.line);
    if (!SF.conclusionsOf(a).length && !a.summary) diagnose("NO_EXPLICIT_SUMMARY", `「${a.title}」没有显式小结，可先复用正文中的结果再决定是否补写`, a.line, "info");
  }
  if (cfg?.question) flow.question = {kind: "ask", text: cfg.question.trim(), from: "研读编排"};
  if (flow.question?.kind !== "ask") diagnose("NO_LEARNING_QUESTION", flow.question ? "本课目前使用摘要，尚未提供明确的学习主问题" : "本课没有可识别的学习主问题或摘要");
  for (const h of boundaries.filter(h => h.virtual)) diagnose("LEGACY_HEADING", `将旧式编号「${h.title}」作为幕边界，原文未改写`, h.line, "info");
  for (const s of copies) {
    if (s.parts.body.length > 1600) diagnose("LONG_STEP", `「${s.parts.head}」正文较长，保留整步，请核对阅读粒度`, s.line);
    if (/^\s*```[\s\S]*?\n/m.test(s.parts.body) && s.parts.body.split("\n").length > 20) diagnose("LONG_CODE", `「${s.parts.head}」含长代码，请核对概念与实现是否需分层`, s.line);
  }
  const ids = [...flow.items.map(it => it.id), ...flow.materials.map(s => s.id)];
  if (new Set(ids).size !== route.steps.length || ids.length !== route.steps.length || route.steps.some(s => !ids.includes(s.id))) throw Error("叙事流程出现步骤丢失或重复，已停止解析");
  const stats = {steps: flow.items.length, materials: flow.materials.length, acts: flow.acts.length, coreActs: flow.acts.filter(a => a.kind === "core").length, readOnFirstLearn: copies.filter((s, i) => s.act === "read" && route.steps[i].act !== "read").length, warnings: diagnostics.filter(d => d.severity === "warning").length};
  return {version: VERSION, note, route, narrativeRoute, flow, diagnostics, stats, source: {path: note.path, hash: sourceHash(text), lines: lines.length}};
}
function parseStudyFlow(text, options = {}) {
  const note = NS.parseNote(text, options), route = SM.buildRoute(note);
  return compileNarrative(note, route, {...options, text});
}
/** JSON 中移除模型的循环引用，保留完整步骤正文及其原文行段；导出文件只作为派生产物。 */
function toLesson(parsed) {
  const step = s => ({id: s.id, section: s.group.title, kind: s.raw.role || "text", mode: s.act, label: s.parts.head, markdown: s.parts.body, originalMarkdown: s.raw.markdown,
    source: {ranges: s.raw.ranges, line: s.line, ...(s.raw.from ? {from: s.raw.from} : {}), page: s.raw.page || "", pageFrom: s.raw.pageFrom || "", cites: s.raw.cites || []},
    figures: s.figures, ...(s.raw.refs ? {refs: s.raw.refs} : {}), ...(s.raw.question !== undefined ? {question: s.raw.question, answer: s.raw.answer || ""} : {}), ...(s.fields ? {fields: s.fields} : {})});
  return {version: VERSION, source: parsed.source, meta: parsed.note.meta, head: {links: parsed.route.head.links?.markdown || "", summary: parsed.route.head.summary?.markdown || ""}, question: parsed.flow.question, stats: parsed.stats, diagnostics: parsed.diagnostics, coverage: parsed.note.coverage,
    materials: parsed.flow.materials.map(step), acts: parsed.flow.acts.map(a => ({key: a.key, kind: a.kind, title: a.title, anchor: a.anchor || null, page: a.page, intro: a.intro || "", summary: a.summary || "", ...(a.widget ? {widget: a.widget} : {}), steps: a.items.map(it => step(it.step))}))};
}
module.exports = {VERSION, PLAN_ROOT, LONG_ACT, sourceHash, planPath, parseConfig, outlineOf, compileNarrative, parseStudyFlow, toLesson};
