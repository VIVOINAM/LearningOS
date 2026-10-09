"use strict";
const {Modal,Notice}=require('obsidian');
const model=require('./core/capture-model');
const QA=require('./core/quick-add');
const {el}=require('../shared/dom');

/**
 * 极简捕获框：一栏标题，下面是认出来的课程、日期、优先级（行动模块重构方案 · 五）。
 * 原来是十五个字段的「完整编辑」；编辑已有任务现在只在工作台的任务卡里。
 *
 * 课程表向工作台要（getPlugin('l-os-workbench')?.courseCatalog()）：capture 自己不认识课程，
 * 工作台停用时只认日期和优先级。options.scheduled 默认今天——命令叫「添加今日任务」。
 */
class TaskModal extends Modal {
 constructor(plugin,options={}){super(plugin.app);this.p=plugin;this.options=options;this.skip=[];}
 courses(){try{return this.p.app.plugins?.getPlugin?.('l-os-workbench')?.courseCatalog?.()||[];}catch{return [];}}
 onOpen(){
  const o=this.options,root=this.contentEl,courses=this.courses(),today=model.day();root.replaceChildren();root.classList.add('los-task-modal','los-quick-modal');
  el(root,'h2','','添加任务');
  const form=el(root,'form','los-task-form');
  const title=el(form,'input','los-quick-title');title.type='text';title.value=o.title||'';title.placeholder='比如：周五前交静力学作业 !';title.setAttribute('aria-label','任务');title.maxLength=500;
  const preview=el(form,'div','los-quick-preview');preview.setAttribute('aria-live','polite');
  el(form,'p','los-form-hint','认得出课程、日期（明天、周五、下周一、10-3）和优先级（! 重要，!! 紧急）；点药丸可以不认。');
  const parse=()=>QA.parse(title.value,{courses,today,skip:this.skip});
  const name=id=>{const c=courses.find(x=>x.id===id);return c?QA.shortName(c.title)||c.title:id;};
  const paint=()=>{
   preview.replaceChildren();const parsed=parse();
   for(const part of parsed.parts){
    const label=part.kind==='course'?name(part.value):part.kind==='due'?`截止 ${Number(part.value.slice(5,7))}/${Number(part.value.slice(8))}`:part.label;
    const chip=el(preview,'button','los-quick-chip',`${label} ×`);chip.type='button';
    chip.setAttribute('aria-label',`不要把「${part.text}」识别成${part.kind==='course'?'课程':part.kind==='due'?'截止日':'优先级'}`);
    chip.onclick=()=>{this.skip=[...new Set([...this.skip,part.kind])];paint();title.focus();};
   }
   preview.hidden=!parsed.parts.length;
  };
  title.addEventListener('input',()=>{if(!title.value.trim())this.skip=[];paint();});
  const status=el(form,'p','los-form-status');status.setAttribute('role','status');
  const footer=el(form,'div','los-form-actions'),cancel=el(footer,'button','','取消');cancel.type='button';cancel.onclick=()=>this.close();
  const save=el(footer,'button','mod-cta','添加');save.type='submit';
  form.onsubmit=async e=>{
   e.preventDefault();if(save.disabled)return;
   const parsed=parse();if(!parsed.title){status.textContent='还差任务本身';return;}
   save.disabled=true;status.textContent='保存中…';
   try{
    await this.p.createTask({title:parsed.title,course:parsed.course,due:parsed.due,priority_level:parsed.priority_level||'P3',project:o.project||'',scheduled:o.scheduled||today});
    this.close();o.onSaved?.();
   }catch(error){status.textContent=error.message;new Notice(error.message);save.disabled=false;}
  };
  paint();title.focus();
 }
 onClose(){this.contentEl.empty?.();}
}
module.exports={TaskModal};
