const assert=require('node:assert/strict'),Module=require('node:module');
const original=Module._load;Module._load=function(name){if(name==='obsidian')return {Plugin:class{},ItemView:class{},Modal:class{},Notice:class{},parseYaml:JSON.parse};return original.apply(this,arguments);};
const W=require('../l-os-workbench/main'),Focus=require('../l-os-focus/main'),core=require('../shared/timer-core');
// 复盘页 7.4 拿掉之后，反馈、「明天第一件」、「流转至次日」三件在 7.6 随行动模块重构一起删了（没有调用方）。
// 这里留下仍在用的两样：每日小结幂等且不碰手写内容；专注切换写盘失败时整体回滚。
(async()=>{
 const key='2026-09-14',files=new Map(),tasks=[{id:'a',text:'A',path:'02 项目/P.md',scheduled:key,done:false},{id:'b',text:'B',path:'00 工作台/今日任务.md',scheduled:key,done:true,doneDate:key}];
 const p=Object.create(W.prototype);p.queue=Promise.resolve();p.timerCore=core;p.data={timer:core.initial(),sessions:[]};
 const make=path=>{if(!files.has(path))files.set(path,{path,extension:'md',basename:path.split('/').pop(),text:'---\n{}\n---\n原有手写内容\n',fm:{}});return files.get(path);};
 p.app={vault:{getAbstractFileByPath:path=>files.get(path),getMarkdownFiles:()=>[],cachedRead:async f=>f.text,process:async(f,fn)=>f.text=fn(f.text)},metadataCache:{getFileCache:f=>({frontmatter:f.fm})}};
 p.daily=async t=>make('05 日记/'+require('../l-os-workbench/console-model').dayKey(t)+'.md');
 p.captureOwner=()=>({index:{all:async()=>tasks}});
 const f=await p.daily(new Date(key+'T12:00:00').getTime());
 await p.syncDailySummary(new Date(key+'T12:00:00').getTime());assert.match(f.text,/原有手写内容/);assert.match(f.text,/cw-daily-summary/);
 const before=f.text;await p.syncDailySummary(new Date(key+'T12:00:00').getTime());assert.equal(f.text,before);
 assert.equal((await p.dailyAudit(key)).pending.length,1);
 const focus=Object.create(Focus.prototype);focus.operations=Promise.resolve();focus.app={workspace:{trigger(){}}};focus.data={timer:core.start(core.initial({taskId:'a'}),'A',1500),sessions:[],settings:{focusMinutes:25}};focus.save=async()=>{throw Error('disk full');};const initial=JSON.stringify(focus.data);await assert.rejects(focus.dispatch('switch',{taskId:'b',task:'B'}));assert.equal(JSON.stringify(focus.data),initial);
 focus.save=async()=>{};await focus.dispatch('switch',{taskId:'b',task:'B',project:'P'});assert.equal(focus.data.timer.taskId,'b');assert.equal(focus.data.timer.switches.length,1);
 console.log('每日小结与切换集成通过： idempotent summary, handwritten content preserved, switch rollback.');
})().catch(e=>{console.error(e);process.exitCode=1;});
