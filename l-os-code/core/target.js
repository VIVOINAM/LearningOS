"use strict";

/**
 * 链接里的行号：`x.m#L12`、`x.m#L12-L20`、`x.m#L12-20`。纯函数，不碰 DOM，测试直接跑。
 *
 * Obsidian 打开库内链接时，把 # 后面那段当 subpath 交给视图（setEphemeralState({subpath})）：
 * Markdown 拿它找标题，PDF 拿 #page=3 翻页，这里拿 #L行 停在那几行。练习页里的 .m 链接（obsidian://…&file=…%23L79）走的就是这条路。
 * 返回 {from, to}（从 1 数、闭区间、from ≤ to）；认不出（#标题、#page=3、空）就是 null。超出文件末尾由视图截到最后一行。
 */
function lineTarget(subpath) {
  const m = /^#?L(\d+)(?:-L?(\d+))?$/i.exec(String(subpath == null ? "" : subpath).trim());
  if (!m) return null;
  const a = Number(m[1]), b = m[2] ? Number(m[2]) : a;
  if (a < 1 || b < 1) return null;
  return { from: Math.min(a, b), to: Math.max(a, b) };
}

module.exports = { lineTarget };
