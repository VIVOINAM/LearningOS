const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
// 图文卡页（7.7.0，7.7.1 改成随机两张 + 按课程看全部）：用库里那组真卡（静力学 10-08）和真 SVG。
// 另放一门「测试课」，一张带脚本、事件属性和 <style> 的恶意图，验证内联前清干净了——
// <style> 内联后是全局的，漏一个就能把整个工作台藏掉。
module.exports=async function cardsChecks(page,out){
  const vault=path.resolve(__dirname,'../..');
  const dir='03 知识库/图文卡/057274 静力学与结构力学';
  const deck=`${dir}/2026-10-08 内力图与平衡微分方程.md`;
  const assets=fs.readdirSync(path.join(vault,dir,'_assets/2026-10-08')).filter(n=>n.endsWith('.svg')).map(n=>`${dir}/_assets/2026-10-08/${n}`);
  const file=(p,content)=>({path:p,name:p.split('/').pop(),basename:p.split('/').pop().replace(/\.[^.]+$/,''),extension:p.split('.').pop(),content,stat:{mtime:1,size:content.length}});
  const fixtures=[deck,...assets].map(p=>file(p,fs.readFileSync(path.join(vault,p),'utf8')));
  fixtures.push(file('03 知识库/我的课程/2026-27/课堂笔记/057274 静力学与结构力学/2026-10-08 静力学与结构力学.md','# 10-08'));
  fixtures.push(file('03 知识库/图文卡/999999 测试课/2026-10-01 恶意图.md','---\ntype: visual-cards\n---\n# 恶意图\n\n## 坏图\n\n![坏](_assets/x.svg)\n\n> 不该执行任何东西\n\n参考：某书 §1，[在线](https://example.com/a)；[坏链](javascript:alert(1))\n'));
  fixtures.push(file('03 知识库/图文卡/999999 测试课/_assets/x.svg','<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 240" onload="window.pwned=1"><style>.os-root{display:none!important}</style><script>window.pwned=2</script><a href="https://example.com"><rect class="vc-ld-f" width="40" height="40"/></a><line class="vc-ld" x1="0" y1="0" x2="400" y2="240" onclick="window.pwned=3"/></svg>'));
  await page.setViewportSize({width:1440,height:900});await page.evaluate(()=>document.body.className='');
  await page.evaluate(async fx=>{
    const p=v.plugin,files=p.app.vault.getFiles();files.push(...fx);window.cardFixtures=fx;
    window.cardOriginalCache=p.app.metadataCache.getFileCache;
    p.app.metadataCache.getFileCache=f=>f.path.endsWith('内力图与平衡微分方程.md')?{frontmatter:{type:'visual-cards',course:'057274',date:'2026-10-08',topic:'内力图与平衡微分方程',source:'[[2026-10-08 静力学与结构力学]]'}}:fx.includes(f)?{frontmatter:{}}:window.cardOriginalCache(f);
    p.app.metadataCache.getFirstLinkpathDest=t=>files.find(f=>f.path===t||f.basename===t)||null;
    p.app.vault.getAbstractFileByPath=t=>files.find(f=>f.path===t)||null;
    p.app.workspace.openLinkText=async t=>{window.openedLink=t;};
    p.data.cardCourse='';p.data.cardDeck='旧字段';p.data.cardQuiz=false;v.cardState=null;
    await v.setTab('cards');
  },fixtures);
  const svgs=n=>page.waitForFunction(n=>document.querySelectorAll('.os-vc-fig svg').length===n,n);
  const drawn=()=>page.locator('.os-vc-card').evaluateAll(cs=>cs.map(c=>c.dataset.key));
  // 侧栏：图文卡占了行动的位置，行动不再出现在侧栏，Alt+2 归图文卡。
  const nav=await page.locator('.os-nav-button .os-nav-label').allInnerTexts();
  assert.equal(nav[1],'图文卡');assert.ok(!nav.includes('行动'));
  assert.equal(await page.locator('.os-nav-button.is-active .os-nav-label').innerText(),'图文卡');
  assert.equal(await page.evaluate(()=>v.pageStatusEl.textContent),'2 门课程 · 7 张卡');
  // 左栏：「随机两张」在最上面且默认选中；「全部图文卡」按课程一行，写张数，不写日期。
  assert.deepEqual(await page.locator('.os-vc-entry strong').allInnerTexts(),['随机两张','测试课','静力学与结构力学']);
  assert.deepEqual(await page.locator('.os-vc-entry-meta').allInnerTexts(),['从 7 张里抽','1 张','6 张']);
  assert.equal(await page.locator('.os-vc-group').innerText(),'全部图文卡');
  assert.doesNotMatch(await page.locator('.os-vc-list').innerText(),/\d+ 月|\d{4}-\d{2}/);
  assert.ok(await page.locator('.os-vc-entry').first().evaluate(e=>e.classList.contains('is-active')));
  // 随机两张：两张不同的卡，角上写课程。
  await svgs(2);
  const first=await drawn();
  assert.equal(first.length,2);assert.notEqual(first[0],first[1]);
  assert.equal(await page.locator('.os-vc-course-tag').count(),4);// 正反面各一个
  assert.equal(await page.locator('.os-vc-head h2').innerText(),'随机两张');
  // 7.7.3：两张正好铺满右侧——卡片底边贴着详情区底部（只差内边距），图跟着卡放大。
  const fill=async()=>page.evaluate(()=>{const d=document.querySelector('.os-vc-detail').getBoundingClientRect(),g=document.querySelector('.os-vc-grid').getBoundingClientRect(),c=document.querySelector('.os-vc-card').getBoundingClientRect(),f=document.querySelector('.os-vc-fig svg').getBoundingClientRect();
    return {gap:d.bottom-g.bottom,card:c.height,fig:f.height,scroll:document.querySelector('.os-vc-detail').scrollHeight-document.querySelector('.os-vc-detail').clientHeight};});
  let fit=await fill();
  assert.ok(fit.gap>=0&&fit.gap<=40&&fit.scroll<=1&&fit.card>=560&&fit.fig>=300,JSON.stringify(fit));
  await page.screenshot({path:path.join(out,'cards-random-1440.png')});
  // 后台刷新不换：正在看的两张留着，翻过的面也留着。
  await page.locator('.os-vc-card').first().click();
  await page.evaluate(()=>v.refresh());
  assert.deepEqual(await drawn(),first);
  assert.ok(await page.locator('.os-vc-card').first().evaluate(e=>e.classList.contains('is-flipped')));
  // 换两张：7 张里先抽上一轮没出现过的，所以和上一组不重叠；新抽的卡都是正面。
  await page.getByRole('button',{name:'换两张',exact:true}).click();
  await svgs(2);
  const second=await drawn();
  assert.equal(second.length,2);assert.ok(second.every(k=>!first.includes(k)),JSON.stringify({first,second}));
  assert.equal(await page.locator('.os-vc-card.is-flipped').count(),0);
  // 按课程看全部：静力学 6 张，一页两张、按学的顺序编号，不写日期。
  await page.locator('.os-vc-entry').filter({hasText:'静力学与结构力学'}).click();
  await svgs(2);
  assert.equal(await page.evaluate(()=>v.plugin.data.cardCourse),'057274');
  assert.equal(await page.evaluate(()=>'cardDeck' in v.plugin.data),false);
  assert.equal(await page.locator('.os-vc-head h2').innerText(),'静力学与结构力学');
  assert.equal(await page.getByRole('button',{name:'换两张',exact:true}).count(),0);
  assert.deepEqual(await page.locator('.os-vc-front .os-vc-no').allInnerTexts(),['01','02']);
  assert.deepEqual(await page.locator('.os-vc-front .os-vc-line').allInnerTexts(),['载荷升一次，剪力、弯矩各升一次','力偶：剪力不跳，弯矩跳']);
  assert.equal(await page.locator('.os-vc-pageno').innerText(),'1 / 3');
  assert.equal(await page.locator('.os-vc-page-dot').count(),3);
  fit=await fill();
  assert.ok(fit.gap>=0&&fit.gap<=40&&fit.scroll<=1&&fit.card>=520,JSON.stringify(fit));
  assert.equal(await page.locator('.os-vc-warn').count(),0);
  // 卡图内联、自带的 <style> 去掉了，颜色来自页面：浅色主题下载荷蓝是 #2563eb。
  assert.equal(await page.locator('.os-vc-fig style').count(),0);
  assert.equal(await page.locator('.os-vc-fig .vc-ld').first().evaluate(e=>getComputedStyle(e).stroke),'rgb(37, 99, 235)');
  await page.screenshot({path:path.join(out,'cards-course-1440.png')});
  // 翻面：背面是一句话、为什么、出处和编辑；出处打开课堂笔记并跳到小节，编辑打开卡组笔记。
  const card=page.locator('.os-vc-card').nth(1);
  await card.click();
  assert.ok(await card.evaluate(e=>e.classList.contains('is-flipped')));
  assert.match(await card.locator('.os-vc-why').innerText(),/只剩矩平衡/);
  await card.screenshot({path:path.join(out,'cards-back.png')});
  await card.locator('.os-vc-src-link').first().click();
  assert.match(await page.evaluate(()=>window.openedPath),/课堂笔记\/057274 静力学与结构力学\/2026-10-08 静力学与结构力学\.md$/);
  assert.match(await page.evaluate(()=>window.openedLink),/#例题 1 · 跨中集中力偶使弯矩跳变/);
  await card.locator('.os-vc-edit').click();
  assert.equal(await page.evaluate(()=>window.openedLink),deck);
  assert.ok(await card.evaluate(e=>e.classList.contains('is-flipped')),'点出处、编辑不该把卡翻回去');
  // 卡组改了才重画，重画后翻面状态还在。
  await page.evaluate(async()=>{cardFixtures[0].stat={mtime:2,size:1};await v.refresh();});
  await svgs(2);
  assert.ok(await page.locator('.os-vc-card').nth(1).evaluate(e=>e.classList.contains('is-flipped')));
  // 键盘：回车翻面；「全部翻回」。
  await page.locator('.os-vc-card').nth(0).focus();await page.keyboard.press('Enter');
  assert.equal(await page.locator('.os-vc-card.is-flipped').count(),2);
  await page.getByRole('button',{name:'全部翻回',exact:true}).click();
  assert.equal(await page.locator('.os-vc-card.is-flipped').count(),0);
  // 遮住文字自测：记在插件数据里，正面那句话模糊。
  await page.getByRole('button',{name:'遮住文字自测',exact:true}).click();
  assert.equal(await page.evaluate(()=>v.plugin.data.cardQuiz),true);
  assert.match(await page.locator('.os-vc-front .os-vc-line').first().evaluate(e=>getComputedStyle(e).filter),/blur/);
  await page.getByRole('button',{name:'显示文字',exact:true}).click();
  assert.equal(await page.evaluate(()=>v.plugin.data.cardQuiz),false);
  // 翻页（7.7.3）：滚轮一下翻一页，滑入 + 居中页码；连着滚（惯性）只翻一页；翻到头弹一下并提示。
  const nos=()=>page.locator('.os-vc-front .os-vc-no').allInnerTexts();
  const box=await page.locator('.os-vc-grid').boundingBox();
  await page.mouse.move(box.x+box.width/2,box.y+box.height/2);
  await page.mouse.wheel(0,-120);
  await page.waitForSelector('.os-vc-hud');
  assert.equal(await page.locator('.os-vc-hud').innerText(),'已是第一页');
  assert.ok(await page.locator('.os-vc-grid').evaluate(e=>e.classList.contains('is-edge-top')));
  await page.waitForTimeout(700);
  for(let i=0;i<6;i++){await page.mouse.wheel(0,60);await page.waitForTimeout(30);}
  await svgs(2);
  assert.deepEqual(await nos(),['03','04']);
  assert.equal(await page.locator('.os-vc-hud').innerText(),'2 / 3');
  assert.ok(await page.locator('.os-vc-grid').evaluate(e=>e.classList.contains('is-enter-next')));
  assert.equal(await page.locator('.os-vc-pageno').innerText(),'2 / 3');
  assert.deepEqual(await page.locator('.os-vc-page-dot').evaluateAll(ds=>ds.map(d=>d.classList.contains('is-active'))),[false,true,false]);
  await page.waitForTimeout(120);
  await page.screenshot({path:path.join(out,'cards-page-turn.png')});
  await page.waitForTimeout(700);
  await page.mouse.wheel(0,120);await page.waitForTimeout(80);
  assert.deepEqual(await nos(),['05','06']);
  await page.waitForTimeout(700);
  await page.mouse.wheel(0,120);await page.waitForTimeout(80);
  assert.equal(await page.locator('.os-vc-hud').innerText(),'已是最后一页');
  assert.ok(await page.getByRole('button',{name:'下一页'}).isDisabled());
  // 键盘和页码条也能翻；回到第一页给后面用。
  await page.locator('.os-vc-detail').focus();await page.keyboard.press('PageUp');
  assert.deepEqual(await nos(),['03','04']);
  await page.locator('.os-vc-page-dot').first().click();
  assert.deepEqual(await nos(),['01','02']);
  // 深色：同一张图换一套颜色。
  await page.evaluate(()=>document.body.className='theme-dark');
  assert.equal(await page.locator('.os-vc-fig .vc-ld').first().evaluate(e=>getComputedStyle(e).stroke),'rgb(96, 165, 250)');
  await page.locator('.os-vc-entry').first().click();await svgs(2);
  await page.waitForTimeout(400);// 按钮背景有过渡，切主题后立刻拍会拍到半截的浅色
  await page.screenshot({path:path.join(out,'cards-random-dark-1440.png')});
  // 窄屏：随机两张在 900 以下一栏；420 先列入口，点进去一栏一张，不横向溢出。
  await page.evaluate(()=>document.body.className='');
  for(const width of [1100,800,420]){
    await page.setViewportSize({width,height:900});await page.waitForTimeout(60);
    if(width===420){
      if(await page.getByRole('button',{name:'← 全部图文卡',exact:true}).isVisible())await page.getByRole('button',{name:'← 全部图文卡',exact:true}).click();
      assert.ok(await page.locator('.os-vc-list').isVisible());
      await page.locator('.os-vc-entry').first().click();await svgs(2);
    }
    const s=await page.locator('.os-vc-detail').evaluate(e=>({scroll:e.scrollWidth,width:e.clientWidth,visible:getComputedStyle(e).display!=='none'}));
    assert.ok(s.visible&&s.scroll<=s.width+1,JSON.stringify({width,s}));
    const cols=await page.locator('.os-vc-grid').evaluate(e=>getComputedStyle(e).gridTemplateColumns.split(' ').length);
    if(width<=800)assert.equal(cols,1,`${width} 宽时随机两张应一栏`);
    await page.screenshot({path:path.join(out,`cards-random-${width}.png`)});
  }
  await page.setViewportSize({width:1440,height:900});await page.waitForTimeout(60);
  // 恶意图：脚本、事件属性、外链、<style> 全部去掉，图形本身还在。
  await page.locator('.os-vc-entry').filter({hasText:'测试课'}).click();
  await svgs(1);
  const bad=await page.evaluate(()=>{const s=document.querySelector('.os-vc-fig svg');return {pwned:window.pwned,style:s.querySelectorAll('style,script,a').length,on:[s,...s.querySelectorAll('*')].some(n=>[...n.attributes].some(a=>/^on/i.test(a.name))),shapes:s.querySelectorAll('line').length};});
  assert.deepEqual(bad,{pwned:undefined,style:0,on:false,shapes:1});
  assert.notEqual(await page.evaluate(()=>getComputedStyle(document.querySelector('.os-root')).display),'none');
  // 参考（7.7.2）：背面出处上面一行，https 外链做成链接，javascript: 只留文字。
  await page.locator('.os-vc-card').first().click();
  assert.equal(await page.locator('.os-vc-ref').innerText(),'参考：某书 §1，在线；坏链');
  assert.deepEqual(await page.locator('.os-vc-ref a').evaluateAll(as=>as.map(a=>a.getAttribute('href'))),['https://example.com/a']);
  await page.locator('.os-vc-card').first().screenshot({path:path.join(out,'cards-back-ref.png')});
  // 收尾：拿掉夹具，删掉的卡不留在列表里。
  await page.evaluate(async()=>{
    const p=v.plugin,files=p.app.vault.getFiles();for(const f of cardFixtures){const at=files.indexOf(f);if(at>=0)files.splice(at,1);}
    await v.refresh(true);if(document.querySelectorAll('.os-vc-card').length||document.querySelectorAll('.os-vc-entry').length!==1)throw Error('删除后存在过期卡片');
    p.app.metadataCache.getFileCache=cardOriginalCache;p.data.cardCourse='';
    await v.setTab('today');
  });
};
