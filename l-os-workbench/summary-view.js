"use strict";
const {el, btn} = require('../shared/dom');
const {Notice, renderMath, finishRenderMath} = require('obsidian');
const {isSummaryNote, summaryEntry, filterSummaries} = require('./summary-notes');

// 后台任务和计时器不改变目录；只有笔记或课程资料变化时才重画。
function summaryRevision(view) {
  const {app} = view.plugin;
  const notes = (app.vault.getFiles?.() || []).filter(isSummaryNote).map(file => [
    file.path, file.stat?.mtime, file.stat?.size,
    app.metadataCache?.getFileCache?.(file)?.frontmatter?.date,
    app.metadataCache?.getFileCache?.(file)?.frontmatter?.time
  ]).sort((a,b) => a[0].localeCompare(b[0]));
  const courses = (view.plugin.courseCatalog?.() || []).map(c => [c.id,c.title]);
  return JSON.stringify([notes,courses]);
}

const WEEKDAYS = '日一二三四五六';
function dayParts(date) {
  if (!date) return null;
  const [, month, day] = date.split('-').map(Number);
  return {day, month, weekday:WEEKDAYS[new Date(date + 'T12:00:00Z').getUTCDay()]};
}
// 摘要只做行内排版：**粗体**、`代码`、$公式$。不走整套 Markdown 渲染，目录重画时没有 MathJax 重排。
function inlineMarkdown(root, text) {
  let at = 0, math = false;
  for (const match of text.matchAll(/\$([^$\n]+?)\$|\*\*(.+?)\*\*|`([^`]+)`/g)) {
    if (match.index > at) root.append(text.slice(at, match.index));
    if (match[1] != null) {
      let node = null;
      try { node = renderMath?.(match[1], false); } catch { node = null; }
      if (node) { root.append(node); math = true; }
      else el(root,'span','os-summary-math',match[1]);
    } else if (match[2] != null) math = inlineMarkdown(el(root,'strong'), match[2]) || math;
    else el(root,'code','',match[3]);
    at = match.index + match[0].length;
  }
  root.append(text.slice(at));
  return math;
}

async function renderSummaries(view) {
  const app = view.plugin.app, generation = view.generation;
  const state = view.summaryState ||= {query:'',course:'',date:'',path:'',mobileDetail:false};
  const panel = view.panel(view.content,'总结笔记','','os-fill os-summary-panel');
  panel.head.hidden = true;
  const toolbar = el(panel.panel,'div','os-summary-toolbar');panel.panel.insertBefore(toolbar,panel.body);
  const search = el(toolbar,'input','os-input');search.type='search';search.placeholder='搜索笔记、摘要和正文';search.value=state.query;search.setAttribute('aria-label','搜索总结笔记');
  const date = el(toolbar,'input','os-input');date.type='date';date.value=state.date;date.setAttribute('aria-label','筛选日期');date.title='留空显示全部日期';
  const action = (root,label,fn,cls='') => btn(root,label,fn,`os-button ${cls}`,error=>new Notice(error.message));
  // 只有真的筛过才出现，平时工具条就是一个搜索框加一个日期。
  const clear = action(toolbar,'清除筛选',()=>{state.query='';state.date='';search.value='';date.value='';draw();},'os-quiet os-summary-clear');
  panel.body.classList.add('os-summary-body');
  const list = el(panel.body,'div','os-summary-list');list.dataset.scroll='summary-list';list.tabIndex=0;list.setAttribute('aria-label','课程列表');
  const directory = el(panel.body,'article','os-summary-detail');directory.dataset.scroll='summary-detail';directory.tabIndex=0;directory.setAttribute('aria-label','课堂笔记目录');
  el(list,'p','os-muted','正在读取笔记…');
  const alive = () => !view.closed && view.generation===generation;
  let entries = [];

  function openNote(entry, notes) {
    state.path=entry.path;
    for(const item of notes.querySelectorAll('[data-path]'))item.classList.toggle('is-active',item.dataset.path===entry.path);
    return view.plugin.open(entry.path);
  }

  function draw() {
    if(!alive())return;
    clear.hidden=!(state.query || state.date);
    const filtered=filterSummaries(entries,{query:state.query,date:state.date});
    const groups=new Map();
    for(const entry of filtered) {
      if(!groups.has(entry.code))groups.set(entry.code,{title:entry.course,notes:[]});
      groups.get(entry.code).notes.push(entry);
    }
    const courses=[...groups].sort((a,b)=>a[1].title.localeCompare(b[1].title,'zh-CN'));
    if(!groups.has(state.course)) {
      state.course=courses[0]?.[0] || '';
      state.path='';
      state.mobileDetail=false;
    }
    panel.body.classList.toggle('has-selection',state.mobileDetail && !!state.course);
    view.pageStatusEl.textContent=`${courses.length} 门课程 · ${filtered.length} / ${entries.length} 篇课堂笔记`;

    list.replaceChildren();
    el(list,'h3','os-summary-list-title','课程');
    for(const [code,group] of courses) {
      const row=action(list,'',()=>{
        state.course=code;state.path='';state.mobileDetail=true;
        directory.scrollTop=0;draw();
      },'os-summary-course');
      row.dataset.course=code;
      row.classList.toggle('is-active',code===state.course);
      row.setAttribute('aria-pressed',String(code===state.course));
      el(row,'strong','',group.title);
      const latest=dayParts(group.notes.map(n=>n.date).filter(Boolean).pop());
      el(row,'span','os-summary-course-meta',`${group.notes.length} 篇${latest?` · 最近 ${latest.month} 月 ${latest.day} 日`:''}`);
    }
    if(!courses.length)view.empty(list,entries.length?'没有匹配的课程':'还没有课堂笔记',entries.length?'试试其他关键词，或清除筛选。':'课程文件夹中的 Markdown 笔记会自动显示在这里。');

    directory.replaceChildren();
    if(!state.course) {view.empty(directory,'没有匹配的笔记');return;}
    const group=groups.get(state.course);
    action(directory,'← 返回课程',()=>{state.mobileDetail=false;panel.body.classList.remove('has-selection');},'os-summary-back os-quiet');
    const head=el(directory,'header','os-summary-directory-head');
    el(head,'h2','',group.title);
    const written=group.notes.filter(n=>n.summary).length;
    const bar=el(head,'div','os-summary-directory-bar');
    el(bar,'p','os-summary-directory-meta',`${group.notes.length} 篇课堂笔记${written<group.notes.length?` · ${group.notes.length-written} 篇摘要待补`:''}`);
    // 排序存在插件数据里，换课程、从别处跳进来都保持用户上次选的方向。
    const desc=view.plugin.data.summaryOrder==='desc';
    const order=action(bar,desc?'倒序 · 新 → 旧':'正序 · 旧 → 新',()=>{
      view.plugin.data.summaryOrder=desc?'asc':'desc';
      Promise.resolve(view.plugin.save()).catch(error=>new Notice(error.message));
      directory.scrollTop=0;draw();
    },'os-quiet os-summary-order');
    order.title=desc?'切换为从早到晚':'切换为从晚到早';
    order.setAttribute('aria-label',`按上课时间${desc?'倒序':'正序'}排列，点击切换`);
    // 倒序只翻转有日期的笔记，日期未识别的仍排在最后。
    const ordered=desc?[...group.notes.filter(n=>n.date).reverse(),...group.notes.filter(n=>!n.date)]:group.notes;
    const notes=el(directory,'div','os-summary-notes');
    let math=false;
    for(const entry of ordered) {
      const card=el(notes,'article','os-summary-row');card.dataset.path=entry.path;
      card.classList.toggle('is-active',entry.path===state.path);
      const open=()=>Promise.resolve(openNote(entry,notes)).catch(error=>new Notice(error.message));
      // 整张卡都能点；按钮留给键盘和读屏。
      card.addEventListener('click',event=>{if(!event.target.closest('button,a'))open();});

      const parts=dayParts(entry.date), when=el(card,'div','os-summary-when');
      el(when,'strong','os-summary-day',parts?String(parts.day):'—');
      el(when,'span','os-summary-month',parts?`${parts.month} 月`:'日期未识别');
      if(parts)el(when,'span','os-summary-month',`周${parts.weekday}`);

      const main=el(card,'div','os-summary-main');
      const meta=el(main,'p','os-summary-note-date',[entry.time,entry.room].filter(Boolean).join(' · ') || '上课时间未记录');
      if(entry.status==='predicted')el(meta,'span','os-summary-badge','预习稿');
      const abstract=el(main,'div','os-summary-abstract');
      if(entry.error)el(abstract,'p','os-summary-hint','无法读取：'+entry.error);
      else if(entry.summary)math=inlineMarkdown(el(abstract,'p'),entry.summary) || math;
      else {
        abstract.classList.add('is-empty');
        el(abstract,'p','','摘要待补');
        el(abstract,'p','os-summary-hint','在笔记属性写 summary，或在「课后巩固与总结」下写一句主线。');
      }
      if(entry.topics.length) {
        const topics=el(main,'p','os-summary-topics');
        el(topics,'span','os-summary-topics-label','本节');
        topics.append(entry.topics.slice(0,4).join(' · ')+(entry.topics.length>4?` 等 ${entry.topics.length} 节`:''));
      }
      const read=action(card,'进入阅读',open,'os-summary-open');
      read.setAttribute('aria-label',`进入阅读：${parts?`${parts.month} 月 ${parts.day} 日`:entry.title}`);
    }
    if(math)Promise.resolve(finishRenderMath?.()).catch(()=>{});
    const selected=notes.querySelector('.is-active');
    if(selected)requestAnimationFrame(()=>{if(alive() && selected.isConnected)selected.scrollIntoView({block:'nearest'});});
  }

  try {
    const files=view.snapshot.files.filter(isSummaryNote);
    entries=await Promise.all(files.map(async file=>{
      let text='',error='';try{text=await app.vault.cachedRead(file);}catch(e){error=e.message;}
      return {...summaryEntry(file,app.metadataCache?.getFileCache?.(file)?.frontmatter||{},text,view.plugin.courseCatalog?.()||[]),error};
    }));
    if(!alive())return;
    search.oninput=()=>{state.query=search.value;list.scrollTop=0;directory.scrollTop=0;draw();};
    date.onchange=()=>{state.date=date.value;list.scrollTop=0;directory.scrollTop=0;draw();};
    draw();
  } catch(error) {if(alive()){list.replaceChildren();view.empty(list,'加载失败',error.message);}}
}
module.exports = {renderSummaries, summaryRevision};
