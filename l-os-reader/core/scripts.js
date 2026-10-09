"use strict";

/**
 * 朗读稿：库里 `03 知识库/语音讲稿/` 下的 Markdown，一门课一个文件夹。
 *
 * 只读 `<!-- narration:start -->` 和 `<!-- narration:end -->` 之间的正文，去掉标题井号；
 * frontmatter、篇首说明、来源链接和参考资料留在稿件里给人看，不念。
 * 这套约定来自 background-reader 0.2.0（讲稿先按它写了第一篇），这里原样沿用。
 */

const SCRIPT_FOLDER = "03 知识库/语音讲稿/";
const START = "<!-- narration:start -->", END = "<!-- narration:end -->";

const isScript = path => typeof path === "string" && path.startsWith(SCRIPT_FOLDER) && /\.md$/i.test(path);

function narration(markdown) {
  const text = String(markdown).replace(/\r\n/g, "\n");
  const a = text.indexOf(START), b = text.indexOf(END);
  if (a < 0 || b <= a || text.indexOf(START, a + START.length) !== -1 || text.indexOf(END, b + END.length) !== -1) {
    throw new Error("缺少唯一且成对的 narration:start / narration:end 标记");
  }
  const body = text.slice(a + START.length, b).replace(/^#{1,6}\s+/gm, "").trim();
  if (!body) throw new Error("标记之间没有正文");
  return body;
}

/** 文件夹名「057274 静力学与结构力学」→ {code, name}；直接放在讲稿目录下的归「其他」。 */
function courseOf(path) {
  const rest = path.slice(SCRIPT_FOLDER.length).split("/");
  if (rest.length < 2) return { key: "", code: "", name: "其他" };
  const folder = rest[0], m = folder.match(/^(\d{6})\s+(.+)$/);
  return { key: folder, code: m ? m[1] : "", name: m ? m[2] : folder };
}

const collator = new Intl.Collator("zh-CN", { numeric: true });
/** 先按课程文件夹，再按文件名（「静力学 2」排在「静力学 10」前面）。「其他」排最后。 */
function compareScripts(a, b) {
  const ca = courseOf(a.path), cb = courseOf(b.path);
  if (ca.key !== cb.key) return !ca.key ? 1 : !cb.key ? -1 : collator.compare(ca.key, cb.key);
  return collator.compare(a.path, b.path);
}

/**
 * 接着读的下一篇：同一门课里排在 path 后面、能读的第一篇。没有就是 null。
 * 不跨课：朗读稿按课分开列，静力学读完自己跳进电工学，会让人以为点错了。
 */
function nextScript(list, path) {
  const at = list.findIndex(s => s.path === path);
  if (at < 0) return null;
  const course = courseOf(path).key;
  return list.slice(at + 1).find(s => courseOf(s.path).key === course && !s.error && s.parts > 0) || null;
}

module.exports = { SCRIPT_FOLDER, isScript, narration, courseOf, compareScripts, nextScript };
