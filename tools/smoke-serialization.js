"use strict";
const assert=require('node:assert/strict'),Module=require('node:module');
const original=Module._load;
Module._load=function(name){if(name==='obsidian')return {Plugin:class{},ItemView:class{},Modal:class{},Notice:class{},parseYaml:text=>Object.fromEntries(text.split('\n').filter(s=>s.includes(':')).map(s=>{const i=s.indexOf(':');return [s.slice(0,i).trim(),s.slice(i+1).trim()];}))};return original.apply(this,arguments);};
const {openReading}=require('../shared/open-reading'),Workbench=require('../l-os-workbench/main');
(async()=>{
 // 今日要务（FocusSelection）7.6 随行动模块重构退场；这里留下打开笔记与返回工作台两段。
 let state,created=0,revealed=0;
 const leaf={view:{file:{path:'a.md'}},setViewState:async s=>{state=s;}};
 const navigation={vault:{getAbstractFileByPath:()=>({extension:'md'})},workspace:{getLeavesOfType:()=>[leaf],getLeaf:()=>{created++;return leaf;},revealLeaf:async()=>{revealed++;}}};
 await openReading(navigation,'a.md');assert.equal(created,0);assert.equal(state.state.mode,'preview');assert.equal(revealed,1);
 const dashboard={getViewType:()=> 'l-os-workbench'},source={view:{file:{path:'a.md'},getViewType:()=> 'markdown'},detach(){this.detached=(this.detached||0)+1;}};
 let release;const pending=new Promise(r=>release=r);
 const home={app:{workspace:{activeLeaf:source}},views:new Set([{flushEdits:async()=>{},setTab:async t=>assert.equal(t,'today')}]),data:{timer:{status:'idle'}},readingFlow:{dismiss(){}},study:{checkpoint:async()=>{}},activate:async()=>pending,refresh:async()=>{}};
 const first=Workbench.prototype.returnHome.call(home),second=Workbench.prototype.returnHome.call(home);assert.equal(first,second);release();await first;assert.equal(source.detached,1);
 const other={view:{file:{path:'old.md'},getViewType:()=> 'markdown'},detach(){throw Error('must not close switched page');}};
 home.app.workspace.activeLeaf=other;home.activate=async()=>{other.view.file={path:'new.md'};};await Workbench.prototype.returnHome.call(home);
 home.app.workspace.activeLeaf={view:dashboard,detach(){throw Error('must not close dashboard');}};home.activate=async()=>{};await Workbench.prototype.returnHome.call(home);
 home.app.workspace.activeLeaf=source;home.activate=async()=>{throw Error('activation failed');};await assert.rejects(Workbench.prototype.returnHome.call(home));assert.equal(source.detached,1);
 console.log('串行化与回滚集成通过： reading leaf reuse, return deduplication/source isolation/failure preservation.');
})().catch(e=>{console.error(e);process.exitCode=1;});
