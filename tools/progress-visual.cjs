const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const legibility=require('./legibility.cjs');
// 学习进展（学习进展重构方案 · 7.5.6）：总览、一门课的时间线、笔记卡、跳出去再回来。
// 接在 today-visual.cjs 之后跑，沿用前面几趟的文件夹具（静力学三篇课堂笔记、四份图谱、W39 题库和作答、掌握度）。
// 静力学那份「阶段总结」运行时从库里读（不抄进源码）；另补一份更早的合成精简笔记、一篇 9/29 的空课堂笔记。
module.exports=async function progressChecks(page,out){
  const vault=path.resolve(__dirname,'../..');
  const stageRel='03 知识库/学习成果/057274 静力学与结构力学/阶段总结 截至 09-26.md';
  const stageBody=fs.readFileSync(path.join(vault,stageRel),'utf8');
  const fm={};
  for(const line of stageBody.split(/\r?\n/).slice(1)){if(line==='---')break;const at=line.indexOf(':');if(at<0)continue;const raw=line.slice(at+1).trim();try{fm[line.slice(0,at)]=JSON.parse(raw);}catch{fm[line.slice(0,at)]=raw;}}
  assert.equal(fm.type,'learning-outcome');
  await page.setViewportSize({width:1440,height:900});await page.evaluate(()=>document.body.className='');
  const NOTE='03 知识库/我的课程/2026-27/课堂笔记/057274 静力学与结构力学/2026-09-29 静力学与结构力学.md';
  const EARLY='03 知识库/学习成果/057274 静力学与结构力学/阶段总结 截至 09-19.md';
  await page.evaluate(async({stageRel,stageBody,fm,NOTE,EARLY})=>{
    const p=v.plugin,files=p.app.vault.getFiles();
    const file=(path,body,extra={})=>({path,body,basename:path.split('/').pop().replace(/\.md$/,''),extension:'md',stat:{mtime:Date.parse('2026-09-27T10:00:00Z'),size:body.length},...extra});
    const early='---\ntype: learning-outcome\n---\n# 阶段总结 · 截至 9 月 19 日\n\n（夹具）开头一段。\n\n### 一、甲\n- 要点一\n\n### 二、乙\n完。\n';
    window.progressAdded=[
      file(stageRel,stageBody,{fm}),
      file(EARLY,early,{fm:{type:'learning-outcome',title:'阶段总结 · 截至 9 月 19 日',course:'057274',kind:'stage',asof:'2026-09-19',cue:'（夹具）第一周讲了哪两件事？'}}),
      file(NOTE,'# 9/29\n\n（夹具）\n',{stat:{mtime:Date.parse('2026-09-29T20:00:00Z'),size:20}}),
    ];
    files.push(...progressAdded);hubFiles.push(...progressAdded);
    // 先看「一条自测记录都没有」：掌握度文件暂时清空，最后还原。
    const m=hubFiles.find(f=>f.path==='03 知识库/知识地图/掌握度.json');window.progressMastery=m.body;m.body='{"version":1,"records":[]}';
    v.outcomeState=null;v.courseReturn=null;await v.showOutcomes();
  },{stageRel,stageBody,fm,NOTE,EARLY});
  // 一屏排完：这些容器竖向都不溢出（不出滚动条）。
  const fitsScreen=async(sels,label)=>{for(const sel of sels){const d=await page.locator(sel).first().evaluate(e=>({h:e.clientHeight,s:e.scrollHeight}));assert.ok(d.s<=d.h+1,`${label}：${sel} 要滚动 ${JSON.stringify(d)}`);}};
  const noOverflow=async(sel,label)=>{const d=await page.locator(sel).first().evaluate(e=>({w:e.clientWidth,s:e.scrollWidth}));assert.ok(d.s<=d.w+1,`${label} 横向溢出 ${JSON.stringify(d)}`);};

  // ---- 总览：学期条、没有自测记录的提示只说一次、进度表、每周趋势 ----
  assert.match(await page.locator('.os-nav-button.is-active').innerText(),/学习进展/);
  assert.equal(await page.locator('.os-progress-strip .os-progress-stat').count(),5);
  assert.match(await page.locator('.os-progress-strip').innerText(),/共 15 周/);
  assert.match(await page.locator('.os-page-status').innerText(),/共 15 周 · \d 门课在学 · 还没有自测记录/);
  assert.equal(await page.locator('.os-progress-notice').count(),1,'没有自测记录：整页只提示一次');
  assert.match(await page.locator('.os-progress-notice').innerText(),/还没有自测记录/);
  const statics=page.locator('.os-progress-row[data-course="057274"]');
  assert.equal(await statics.locator('.os-progress-outline i').count(),10,'大纲一章一格');
  assert.equal(await statics.locator('.os-progress-outline i.is-learned').count(),4);
  assert.match(await statics.locator('.os-progress-cell.is-outcome').innerText(),/截至 9\/26[\s\S]*之后 1 次课未收/);
  assert.match(await statics.locator('.os-progress-cell.is-next').innerText(),/1 次课待收 · 等 agent/);
  assert.match(await page.locator('.os-progress-notice-go').innerText(),/^做( W\d+ |本周)自测$/);
  assert.match(await statics.innerText(),/测过 0 \/ 20/);
  assert.equal(await page.locator('.os-progress-row').count(),4,'有图谱或笔记的四门课各一行');
  assert.equal(await page.locator('.os-progress-trend-row:not(.is-axis)').count(),4);
  assert.equal(await page.locator('.os-progress-trend-row:not(.is-axis)').first().locator('.os-progress-week').count(),15);
  assert.equal(await page.locator('.os-progress.has-card').count(),0,'总览不自动开卡');
  await noOverflow('.os-progress-scroll','总览');
  await fitsScreen(['.os-progress-scroll'],'总览 1440×900');
  // 悬停只出一个提示：一行不带 aria-label，格子带；整页没有 title（原生提示会和 Obsidian 的叠在一起）；
  // 读屏用的 aria-label（面板、列表栏）靠 --no-tooltip 不出提示。
  assert.equal(await page.locator('.os-progress-trend-row[aria-label]').count(),0);
  assert.ok(await page.locator('.os-progress-week[aria-label]').count()>=60);
  assert.equal(await page.locator('.os-progress [title]').count(),0,'学习进展里不用 title');
  const noTip=sel=>page.locator(sel).first().evaluate(e=>getComputedStyle(e).getPropertyValue('--no-tooltip').trim());
  assert.equal(await noTip('.os-progress'),'true');assert.equal(await noTip('.os-progress-row'),'true');
  assert.equal(await noTip('.os-progress-week'),'false');assert.equal(await noTip('.os-progress-outline'),'false');
  // 间隔复习暂时收起：没有分段，旧 id 落到学习进展
  assert.equal(await page.locator('.os-sections').isVisible(),false,'学习进展只有一段，分段那排不显示');
  await page.evaluate(async()=>{await v.setTab('recall');});
  assert.equal(await page.evaluate(()=>v.tab),'outcomes');
  await page.screenshot({path:path.join(out,'progress-overview-empty.png')});
  await page.setViewportSize({width:1280,height:800});await page.waitForTimeout(60);
  await fitsScreen(['.os-progress-scroll'],'总览 1280×800');
  await page.setViewportSize({width:1440,height:900});await page.waitForTimeout(60);
  const overviewRows=await legibility.measure(page,{anchors:legibility.PROGRESS_ANCHORS,minAnchors:10});
  const report=(rows,label)=>{const {bad,worst}=legibility.report(rows);
    if(bad.length)assert.fail(`可读性闸门（${label}）：${rows.length} 次取样里 ${bad.length} 处低于 ${legibility.MIN}\n`+bad.slice(0,20).map(r=>`  ${r.theme==='light'?'浅':'深'} / ${r.backdrop} / ${r.name}（${r.on}） 底 ${r.bg} 字 ${r.ink} = ${r.value.toFixed(2)}`).join('\n'));
    console.log(`可读性（${label}）：${rows.length} 次取样全部达标，最难的一处 ${worst.theme==='light'?'浅':'深'} / ${worst.backdrop} / ${worst.name} = ${worst.value.toFixed(2)}`);};
  report(overviewRows,'学习进展 · 总览');

  // ---- 从总览点精简笔记：右边开卡，先给提示，要点收着 ----
  await statics.locator('.os-progress-outcome-link').click();
  await page.waitForSelector('.os-progress.has-card');
  assert.equal(await page.evaluate(()=>v.tab),'outcomes','点精简笔记不离开总览');
  assert.equal(await page.locator('.os-progress-card-title').innerText(),fm.title);
  assert.equal(await page.locator('.os-progress-points').isVisible(),false,'先想一想：要点收着');
  assert.match(await page.locator('.os-progress-card .os-card-conflict').innerText(),/之后又上了 1 次课（9\/29）/);
  await page.getByRole('button',{name:'想好了，看要点',exact:true}).click();
  assert.ok(await page.locator('.os-progress-section').count()>=2,'要点按小节切开');
  assert.equal(await page.locator('.os-progress-section').first().getAttribute('open'),'','第一节默认展开');
  assert.equal(await page.locator('.os-progress-section').nth(1).getAttribute('open'),null,'其余小节收着');
  assert.equal(await page.locator('.os-progress-reveal').innerText(),'收起要点');
  await page.screenshot({path:path.join(out,'progress-card.png')});
  report(await legibility.measure(page,{anchors:legibility.PROGRESS_CARD_ANCHORS,minAnchors:8}),'学习进展 · 笔记卡');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.os-progress.has-card').count(),0,'Esc 关卡');
  assert.equal(await page.evaluate(()=>v.outcomeState.path),'');

  // ---- 有了自测记录：进一门课，时间线、里程碑、等 agent、下一步 ----
  await page.evaluate(async()=>{hubFiles.find(f=>f.path==='03 知识库/知识地图/掌握度.json').body=progressMastery;await v.refresh(true);});
  assert.equal(await page.locator('.os-progress-notice').count(),0);
  await statics.click();await page.waitForSelector('.os-progress-line');
  assert.equal(await page.evaluate(()=>v.outcomeState.course),'057274');
  assert.equal(await page.locator('.os-progress.has-card').count(),0,'不自动开卡：浮层会盖住时间线');
  assert.deepEqual(await page.locator('.os-progress-outcome .os-progress-outcome-main strong').allInnerTexts(),[fm.title,'阶段总结 · 截至 9 月 19 日'],'新的在上');
  assert.equal(await page.locator('.os-progress-chapter').count(),4);
  assert.equal(await page.locator('.os-progress-concept').count(),20);
  // 里程碑插在它截至的那天：9/19 在第三章（9/21 起）前面，9/26 在最后。
  const order=await page.locator('.os-progress-chapters>li').evaluateAll(ls=>ls.map(l=>l.classList.contains('os-progress-stone')?'◆':'章').join(''));
  assert.equal(order,'章章◆章章◆');
  const line=await page.locator('.os-progress-summary').innerText();
  assert.match(line,/9\/29 的课还没收进精简笔记 · 等 agent/);
  assert.match(line,/9\/29 的笔记还没整理进概念图谱 · 等 agent/);
  assert.match(await page.locator('.os-progress-planned>summary').innerText(),/还没讲 · 6 章/);
  assert.ok(await page.locator('.os-progress-concept.is-review').count()>=1);
  assert.match(await page.locator('.os-progress-go .os-progress-next').innerText(),/^补强：/);
  await noOverflow('.os-progress-scroll','课程');
  await fitsScreen(['.os-progress-scroll','.os-progress-side','.os-progress-line'],'一门课 1440×900');
  await page.screenshot({path:path.join(out,'progress-course-1440.png')});
  // 点一份：卡片从右边盖上来；看过要点的，再开还是展开的
  await page.locator('.os-progress-outcome').first().click();await page.waitForTimeout(350);
  assert.equal(await page.locator('.os-progress-card-title').innerText(),fm.title);
  assert.equal(await page.locator('.os-progress-points').isVisible(),true,'看过要点的笔记再开还是展开的');
  assert.equal(await page.locator('.os-progress-card-host').evaluate(e=>getComputedStyle(e).position),'absolute','宽窗口里笔记卡也是浮层');
  await page.screenshot({path:path.join(out,'progress-course-card-1440.png')});
  await page.evaluate(()=>v.closeTaskCard());
  // 这一页会滚：量之前把窗口拉高，时间线末尾的锚点也在视口里。
  await page.setViewportSize({width:1440,height:2400});await page.waitForTimeout(60);
  report(await legibility.measure(page,{anchors:legibility.PROGRESS_COURSE_ANCHORS,minAnchors:12}),'学习进展 · 一门课');
  await page.setViewportSize({width:1440,height:900});

  // ---- 笔记卡：切到另一份、加入复习、到期了开始回忆 ----
  await page.locator('.os-progress-outcome').nth(1).click();
  assert.equal(await page.locator('.os-progress-card-title').innerText(),'阶段总结 · 截至 9 月 19 日');
  assert.match(await page.locator('.os-progress-card>.os-card-note').innerText(),/截至 9\/19/);
  await page.locator('.os-progress-others .os-progress-other').first().click();
  assert.equal(await page.locator('.os-progress-card-title').innerText(),fm.title,'卡底「其他精简笔记」切得过去');
  await page.locator('.os-progress-card').getByRole('button',{name:'加入复习',exact:true}).click();
  await page.waitForFunction(p=>hubQueue.some(c=>c.key===p),stageRel);
  await page.locator('.os-progress-card').getByRole('button',{name:'复习到期 · 开始回忆',exact:true}).click();
  assert.equal(await page.evaluate(()=>hubReview),stageRel);
  await page.evaluate(p=>{hubQueue.splice(hubQueue.findIndex(c=>c.key===p),1);},stageRel);

  // ---- 跳出去再回来：概念进知识地图，页头「← 学习进展」回到这门课 ----
  await page.evaluate(()=>v.closeTaskCard());
  await page.locator('.os-progress-concept').first().click();
  assert.equal(await page.evaluate(()=>v.tab),'knowledge');
  assert.equal(await page.evaluate(()=>v.mapState.course),'057274');
  const back=page.locator('.os-course-return');
  assert.equal(await back.innerText(),'← 学习进展');
  await back.click();await page.waitForTimeout(60);
  assert.deepEqual(await page.evaluate(()=>[v.tab,v.outcomeState.course]),['outcomes','057274']);
  // 下一步「补强」同样落到知识地图那张概念卡
  await page.locator('.os-progress-go .os-progress-next').click();
  assert.equal(await page.evaluate(()=>v.tab),'knowledge');
  assert.ok(await page.evaluate(()=>v.mapState.key),'补强落到那个概念');
  // 别处点一份精简笔记（概念卡的记忆线索、复习页的查看关联内容）：落到那门课，卡片打开
  await page.evaluate(async p=>{await v.setTab('today');v.outcomeState.course='';await v.showOutcomes('',p);},EARLY);
  assert.deepEqual(await page.evaluate(()=>[v.tab,v.outcomeState.course]),['outcomes','057274']);
  assert.equal(await page.locator('.os-progress-card-title').innerText(),'阶段总结 · 截至 9 月 19 日');
  // 没有精简笔记的课：说明谁来写，不自动开卡
  await page.evaluate(async()=>{v.outcomeState.course='060112';v.outcomeState.path='';await v.refresh(true);});
  assert.match(await page.locator('.os-progress-notes').innerText(),/还没有精简笔记[\s\S]*agent/);
  assert.equal(await page.locator('.os-progress.has-card').count(),0);

  // ---- 宽度 × 深浅色：不横向溢出；1280 以下列表栏收成下拉、笔记卡变浮层 ----
  for(const theme of ['light','dark'])for(const width of [1440,1100,760,420]){
    await page.setViewportSize({width,height:900});await page.evaluate(t=>document.body.className=t==='dark'?'theme-dark':'',theme);
    for(const view of ['overview','course']){
      await page.evaluate(async c=>{Object.assign(v.outcomeState,{course:c,path:''});await v.refresh(true);},view==='course'?'057274':'');
      await noOverflow('.os-progress-scroll',`${theme} ${width} ${view}`);
      assert.equal(await page.locator('.os-progress .os-action-lists').isVisible(),width>=1280,`${width}：列表栏`);
      assert.equal(await page.locator('.os-progress .os-action-picker').isVisible(),width<1280,`${width}：下拉`);
      if(view==='course'){
        assert.equal(await page.locator('.os-progress.has-card').count(),0,`${width}：不自动开卡`);
        await page.locator('.os-progress-outcome').first().click();await page.waitForTimeout(350);// 等浮层滑入的动画走完
        const pos=await page.locator('.os-progress-card-host').evaluate(e=>getComputedStyle(e).position);
        assert.equal(pos,'absolute',`${width}：笔记卡是浮层`);
        await noOverflow('.os-progress-card-host',`${theme} ${width} 笔记卡`);
      }
      if(width===1440||width===420||(width===760&&view==='course'))await page.screenshot({path:path.join(out,`progress-${view}-${theme}-${width}.png`)});
    }
  }
  await page.setViewportSize({width:1440,height:900});await page.evaluate(()=>document.body.className='');

  // 还原夹具
  await page.evaluate(()=>{
    const drop=list=>{for(const f of progressAdded){const i=list.indexOf(f);if(i>=0)list.splice(i,1);}};
    drop(v.plugin.app.vault.getFiles());drop(hubFiles);
    v.outcomeState=null;v.courseReturn=null;
  });
  console.log('学习进展：总览、提示只说一次、笔记卡（先想后看、Esc、切换、复习）、时间线与里程碑、等 agent、跳出去再回来、四种宽度都通过。');
};
