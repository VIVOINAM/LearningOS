"use strict";

// Index the existing notes in every academic year; attachments never enter the list.
function isSummaryNote(file) {
  return file.extension === 'md' && /^03 知识库\/我的课程\/[^/]+\/课堂笔记\/[^/]+\/.+\.md$/i.test(file.path)
    && !file.path.split('/').includes('_assets');
}
function validDate(value) {
  const text = value instanceof Date ? value.toISOString().slice(0,10) : String(value || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return '';
  const date = new Date(text + 'T12:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0,10) === text ? text : '';
}
function noteBody(text) {
  return String(text || '').replace(/^﻿?---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, '');
}
function summaryEntry(file, frontmatter = {}, text = '', courses = []) {
  const folder = file.path.split('/')[4];
  const code = folder.match(/^(\d+)\s/)?.[1] || folder;
  const course = courses.find(c => c.id === code)?.title || folder.replace(/^\d+\s+/, '');
  const date = validDate(frontmatter.date) || validDate(file.basename.match(/^(\d{4}-\d{2}-\d{2})/)?.[1]);
  const time = String(frontmatter.time || '').trim();
  const startTime = time.match(/(?:^|\D)((?:[01]\d|2[0-3]):[0-5]\d)/)?.[1] || '';
  const body = noteBody(text);
  const summary = inlineText(frontmatter.summary || frontmatter['摘要'] || '') || abstractLine(body) || closingSummary(body);
  return {file, path:file.path, title:file.basename, code, course, date, time, startTime, body, summary,
    topics:noteTopics(body), room:String(frontmatter.room || '').trim(), status:String(frontmatter.status || '').trim(),
    search:`${file.basename} ${course} ${code} ${body}`.toLocaleLowerCase()};
}
// 摘要里保留 **粗体**、`代码` 和 $公式$ 记号，交给视图做行内排版；链接只留文字，图片与注释去掉。
function inlineText(text) {
  return String(text || '').replace(/<!--[^]*?-->/g,'').replace(/!\[\[[^\]]*\]\]|!\[[^\]]*\]\([^)]*\)/g,'')
    .replace(/\[\[([^\]|]+)\|?([^\]]*)\]\]/g,(_,target,label)=>label||target.split('/').pop())
    .replace(/\[([^\]]+)\]\([^)]*\)/g,'$1').replace(/<[^>]+>/g,'').replace(/\s+/g,' ').trim();
}
// 正文里已有「**摘要。** ……」「摘要：……」这样的段落时直接用它。
function abstractLine(body) {
  const line = String(body || '').split(/\r?\n/).find(l => /^\s*(?:\*\*)?摘要(?:\*\*[。：:]|[。：:](?:\*\*)?)/.test(l));
  return line ? inlineText(line.replace(/^\s*(?:\*\*)?摘要[。：:]?(?:\*\*)?[。：:]?\s*/,'')) : '';
}
const CLOSING = /^##\s+(课后巩固与总结|课后总结|总结|小结|本课小结|本节小结)\s*$/;
const LEAD = /主线|一句话|核心|要点|概括/;
const isProse = block => !/^\s*(?:[-*+]\s|[>|#!]|\d+[.)、]\s|```|\$\$|\[\^)/.test(block);
const listText = block => block.split('\n').filter(l => /^\s*(?:[-*+]|\d+[.)、])\s/.test(l))
  .map(l => l.replace(/^\s*(?:[-*+]|\d+[.)、])\s+(?:\[.\]\s+)?/,'').replace(/[。；;]\s*$/,'')).join('；') + '。';
// 没有摘要时从「课后总结」取一段：先找「主线 / 一句话」小节，再退到小节标题之前的导语。
// 导语以冒号结尾时把紧随的列表并进来，否则只有「可以压缩成三条：」这半句。取不到就留空，由视图显示待补位。
function closingSummary(body) {
  const lines = String(body || '').replace(/\r\n?/g,'\n').split('\n');
  const start = lines.findIndex(l => CLOSING.test(l.trim()));
  if (start < 0) return '';
  const end = lines.findIndex((l,i) => i > start && /^#{1,2}\s/.test(l));
  const sections = [{heading:'',blocks:[]}];
  let block = [];
  const flush = () => { if (block.length) sections[sections.length-1].blocks.push(block.join('\n')); block = []; };
  for (const line of lines.slice(start+1, end < 0 ? undefined : end)) {
    const heading = line.match(/^#{3,6}\s+(.*)$/);
    if (heading) { flush(); sections.push({heading:heading[1],blocks:[]}); }
    else if (!line.trim()) flush();
    else block.push(line);
  }
  flush();
  const pick = blocks => {
    const at = blocks.findIndex(isProse);
    if (at < 0) return '';
    const text = blocks[at].replace(/\n/g,' ');
    const list = /[：:]\s*$/.test(text) && blocks[at+1] && !isProse(blocks[at+1]) ? listText(blocks[at+1]) : '';
    return inlineText(list ? `${text}${list}` : text);
  };
  const lead = sections.find(s => LEAD.test(s.heading));
  return (lead && pick(lead.blocks)) || pick(sections[0].blocks);
}
// 目录卡上的「本节」：取正文一级小节；笔记只有「课前衔接与导入 / 课堂核心笔记 / 课后巩固与总结」（或旧版「课堂记录 / 课后总结」）等大节时，改取课堂核心笔记下的小节。
// 导读、材料、速查、自测这类框架性小节不算内容。
const FRAME = /^(课前衔接与导入|课堂核心笔记|课堂记录|课后巩固与总结|课后总结|总结|小结|本课小结|本节小结|课前预习|预习)$/;
const SETUP = /依据|材料与代码|在课程里的位置|在练什么|一条主线|分别讲了什么|今天讲了什么|摘要|阅读地图|课后巩固与总结|课后总结|下次课|自测|速查|术语对照|来源与对照/;
function noteTopics(body) {
  const heads = [...String(body || '').matchAll(/^(#{2,3})\s+(.+?)\s*#*\s*$/gm)].map(m => ({level:m[1].length,text:m[2]}));
  const clean = text => inlineText(text).replace(/[*`$]/g,'').replace(/^[\d.．]+\s*(?:[·.．、]\s*)?/,'')
    .replace(/\s*[（(][^）)]*[）)]\s*$/,'').trim();
  let picked = heads.filter(h => h.level === 2 && !FRAME.test(clean(h.text)));
  if (picked.length < 2) {
    const record = heads.findIndex(h => h.level === 2 && (clean(h.text) === '课堂核心笔记' || clean(h.text) === '课堂记录'));
    if (record >= 0) {
      const after = heads.slice(record+1);
      const stop = after.findIndex(h => h.level === 2);
      picked = (stop < 0 ? after : after.slice(0,stop)).filter(h => h.level === 3);
    }
  }
  return [...new Set(picked.map(h => clean(h.text)).filter(t => t && !SETUP.test(t)))];
}
function filterSummaries(entries, {query='', course='', date=''} = {}) {
  const q = query.trim().toLocaleLowerCase();
  return entries.filter(e => (!course || e.code === course) && (!date || e.date === date) && (!q || e.search.includes(q)))
    .sort((a,b) => (a.date ? (b.date ? a.date.localeCompare(b.date) : -1) : (b.date ? 1 : 0))
      || (a.startTime ? (b.startTime ? a.startTime.localeCompare(b.startTime) : -1) : (b.startTime ? 1 : 0))
      || a.course.localeCompare(b.course,'zh-CN') || a.path.localeCompare(b.path));
}
module.exports = {isSummaryNote, validDate, noteBody, summaryEntry, filterSummaries, closingSummary, noteTopics};
