"use strict";
// line：打开后滚到这一行（任务卡的「在原处打开」）。走 setViewState 的第二个参数 eState，Obsidian 的笔记视图认 {line}。
async function openReading(app,path,{line}={}) {
  const file=app.vault.getAbstractFileByPath(path);
  if(file?.extension!=='md')return app.workspace.openLinkText(path,'','tab');
  const leaf=app.workspace.getLeavesOfType('markdown').find(l=>l.view?.file?.path===path)||app.workspace.getLeaf('tab');
  await leaf.setViewState({type:'markdown',state:{file:path,mode:'preview'},active:true},Number.isInteger(line)?{line}:undefined);
  await app.workspace.revealLeaf(leaf);return leaf;
}
module.exports={openReading};
