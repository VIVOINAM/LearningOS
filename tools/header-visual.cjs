const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
// 页头天气胶囊（7.6.4）：天气和地名那一行小字不许被截成「大致晴朗 · 米…」。
// 夹具原来只有「多云 · 米兰」、而且「同步 WeBeep」按钮藏着——7.5.7 多了这颗按钮之后，
// 右上角那一组被 flex-basis 46% 卡住，天气胶囊被挤窄截断，这里一直量不到。
// 现在用最长的天气（「雷阵雨伴冰雹」）、把 WeBeep 按钮放出来，在几种宽度、几个页面上量。
module.exports=async function headerChecks(page,out){
  const shots=path.join(out,'header');fs.mkdirSync(shots,{recursive:true});
  const before=await page.evaluate(()=>{const w=window.widgets.data.weather;return {code:w.cache?.code,webeep:v.webeepBtn.hidden,tab:v.tab};});
  await page.evaluate(async()=>{
    const w=window.widgets.data.weather;w.cache={...(w.cache||{temp:22,at:Date.now()}),code:96,at:Date.now()};
    window.widgets.repaint?.();v.webeepBtn.hidden=false;
  });
  const results=[];
  for(const tab of ['today','reader','tasks'])for(const [width,height] of [[1920,1080],[1600,900],[1440,900],[1366,768],[1280,720],[1100,720],[900,700],[801,700]]){
    await page.setViewportSize({width,height});
    await page.evaluate(t=>v.setTab(t),tab);await page.waitForTimeout(120);
    const m=await page.evaluate(()=>{
      const vis=e=>e&&!e.hidden&&getComputedStyle(e).display!=='none';
      const host=document.querySelector('.os-widgets-header'),header=document.querySelector('.os-header').getBoundingClientRect();
      if(!vis(host))return {shown:false};
      const meta=host.querySelector('.ow-wx-meta'),temp=host.querySelector('.ow-wx-temp'),card=host.querySelector('.ow-card');
      const acts=[...document.querySelectorAll('.os-header-actions button')].filter(vis).map(e=>e.getBoundingClientRect());
      const c=card.getBoundingClientRect(),title=document.querySelector('.os-heading h1');
      return {shown:true,text:meta.textContent,
        metaCut:meta.scrollWidth>meta.clientWidth+1,tempCut:temp.scrollWidth>temp.clientWidth+1,
        cardCut:host.scrollWidth>host.clientWidth+1,
        inHeader:c.left>=header.left-1&&c.right<=header.right+1&&c.top>=header.top-1&&c.bottom<=header.bottom+1,
        actionsIn:acts.every(a=>a.right<=header.right+1&&a.left>=header.left-1),
        overlaps:acts.some(a=>a.left<c.right-1&&a.right>c.left+1),
        titleCut:title.scrollWidth>title.clientWidth+1};
    });
    results.push({tab,width,height,...m});
  }
  // 全部量完再一起报：一次看清是哪几种宽度坏了，而不是修一个冒一个。
  const bad=[];
  for(const r of results){
    const where=`${r.tab} ${r.width}×${r.height}`;
    if(!r.shown){if(r.width>800)bad.push(`${where}：页头天气不该消失`);continue;}
    if(r.text!=='雷阵雨伴冰雹 · 米兰')bad.push(`${where}：天气文字是「${r.text}」`);
    if(r.metaCut||r.tempCut||r.cardCut)bad.push(`${where}：页头天气被截断`);
    if(!r.inHeader||!r.actionsIn||r.overlaps)bad.push(`${where}：页头挂件和右上角按钮挤在一起或出框`);
    if(r.titleCut)bad.push(`${where}：页标题被挤得截断`);
  }
  assert.deepEqual(bad,[],'页头');
  await page.setViewportSize({width:1366,height:768});await page.evaluate(()=>v.setTab('today'));await page.waitForTimeout(120);
  const museum=page.getByRole('button',{name:'历史陈列博物馆',exact:true});
  const dateBox=await page.locator('.os-page-status').boundingBox();
  const museumBox=await museum.boundingBox();
  assert.ok(dateBox&&museumBox&&museumBox.x>=dateBox.x+dateBox.width&&museumBox.y<dateBox.y+dateBox.height,'博物馆入口在今日页日期旁');
  await museum.press('Enter');
  assert.equal(await page.evaluate(()=>window.openedPath),'00 工作台/历史陈列博物馆.md');
  await page.locator('.os-header').screenshot({path:path.join(shots,'header-1366-today.png')});
  await page.setViewportSize({width:1100,height:720});await page.waitForTimeout(120);
  await page.locator('.os-header').screenshot({path:path.join(shots,'header-1100-today.png')});
  await page.setViewportSize({width:420,height:580});
  await museum.click();
  await page.evaluate(()=>v.setTab('tasks'));
  assert.equal(await museum.isVisible(),false,'博物馆入口只在今日页显示');
  await page.evaluate(b=>{const w=window.widgets.data.weather;if(b.code===undefined)delete w.cache;else w.cache.code=b.code;window.widgets.repaint?.();v.webeepBtn.hidden=b.webeep;return v.setTab(b.tab);},before);
  await page.setViewportSize({width:1440,height:900});
  console.log(`页头天气：最长天气「雷阵雨伴冰雹 · 米兰」、WeBeep 按钮在，${results.filter(r=>r.shown).length} 种页面×尺寸都没截断、没挤出按钮。`);
};
