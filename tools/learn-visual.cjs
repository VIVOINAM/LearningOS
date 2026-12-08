const assert=require('node:assert/strict'),path=require('node:path');
const legibility=require('./legibility.cjs');
// 学习页（学习页重构方案）：总览、课程主页、跳出去再回来、书架。接在 learning-hub-visual.cjs 和 quiz-visual.cjs 之后跑，
// 沿用它们的文件夹具（静力学三篇课堂笔记、四份图谱、W39 题库和做完一门静力学的作答）。
// 教材、资料、疑问、作业是这里补的假数据，不抄库里的笔记。
module.exports=async function learnChecks(page,out){
  await page.setViewportSize({width:1600,height:900});await page.evaluate(()=>document.body.className='');
  // Obsidian 的 button 默认 inline-flex + 居中。夹具原来没有这条，列表栏的课名在实机里一行一个位置，这里没看出来。
  await page.addStyleTag({content:'button{display:inline-flex;align-items:center;justify-content:center}'});
  await page.evaluate(async()=>{
    const p=v.plugin,files=p.app.vault.getFiles(),study=v.owner('l-os-study').engine;
    const day=previewModel.dayKey(),shift=n=>{const d=new Date();d.setDate(d.getDate()+n);return previewModel.dayKey(d.getTime());};
    const folder='课程文件/057274 静力学与结构力学';
    const pdf=path=>({path,basename:path.split('/').pop().replace(/\.pdf$/,''),extension:'pdf',stat:{mtime:1}});
    window.learnPdfs=[pdf('book/057274 静力学·上册.pdf'),pdf(folder+'/01 课件/L01.pdf'),pdf(folder+'/01 课件/L02.pdf'),pdf(folder+'/03 真题/2024-02.pdf'),pdf('04 创作/手册/figs/f1.pdf')];
    files.push(...learnPdfs);
    window.learnOld={state:p.courseStateFor};
    p.courseStateFor=c=>c.id==='057274'?{next:'',exam:shift(9),books:['book/057274 静力学·上册.pdf'],folders:[folder]}:window.learnOld.state(c);
    study.data.records['book/057274 静力学·上册.pdf']={position:{page:38},totalPages:210,pagesSeen:12,updatedAt:Date.now(),annotations:[{kind:'question',page:12,note:'二力杆为什么只受轴力'}]};
    p.cachedPages=()=>3;p.queueMeasure=()=>{};
    p.setCourseNext=async(c,value)=>{window.learnNext={id:c.id,value};};
    p.openExamIndex=async c=>{window.learnExam=c.id;};p.openCourseFolder=async c=>{window.learnFolder=c.id;};
    p.addPlan=async(text,target)=>{window.learnPlan={text,target};};
    fixtureTasks.push({id:'learn-hw',index:901,text:'习题 2.1 到 2.4',path:'03 知识库/我的课程/2026-27/课堂笔记/057274 静力学与结构力学/2026-09-24 静力学与结构力学.md',raw:'- [ ] 习题',course:'057274',due:shift(1),done:false,scheduled:''});
    v.learnState=null;p.data.learnCourse='';v.courseReturn=null;
    await v.setTab('courses');
  });

  // ---- 总览：本学期一门课一行，下学期一行字 ----
  assert.equal(await page.locator('.os-learn-lists').isVisible(),true,'宽窗口里列表栏应当在');
  const railFit=await page.evaluate(()=>{const nav=document.querySelector('.os-learn-lists');return {scroll:nav.scrollWidth>nav.clientWidth+1,lefts:[...nav.querySelectorAll('.os-action-list .os-action-list-label')].map(e=>Math.round(e.getBoundingClientRect().left))};});
  assert.ok(!railFit.scroll,'列表栏不许横向滚动');
  // 总览没有圆点，其余课名的左边缘对齐（总览那行比有圆点的行靠左 16px）。
  assert.equal(new Set(railFit.lefts.slice(1)).size,1,`列表栏的课名要贴左对齐：${railFit.lefts}`);
  assert.ok(railFit.lefts[0]<railFit.lefts[1],`「总览」应贴左：${railFit.lefts}`);
  const rows=page.locator('.os-learn-row');
  assert.ok(await rows.count()>=4,`本学期课程行数不对：${await rows.count()}`);
  const statics=rows.filter({hasText:'静力学与结构力学'});
  const text=await statics.innerText();
  assert.match(text,/已总结/,text);
  assert.match(text,/\d+\/\d+ 对/,`静力学自测做完了，总览应写对几题：${text}`);
  assert.match(text,/1 项/,text);
  assert.match(text,/9 天/,text);
  assert.equal(await statics.locator('.os-learn-cell.is-alert').count(),2,'明天截止的作业和两周内的考试都要标出来');
  assert.match(await page.locator('.os-learn-later').innerText(),/下学期：/);
  for(const theme of ['light','dark']){await page.evaluate(t=>document.body.className=t==='dark'?'theme-dark':'',theme);await page.setViewportSize({width:1440,height:900});await page.waitForTimeout(300);await page.screenshot({path:path.join(out,`learn-overview-${theme}-1440.png`)});}
  await page.evaluate(()=>document.body.className='');
  {
    const {bad,worst}=legibility.report(await legibility.measure(page,{anchors:legibility.LEARN_ANCHORS,minAnchors:5}));
    assert.deepEqual(bad.map(r=>`${r.theme}/${r.backdrop}/${r.name} ${r.value.toFixed(2)}`),[],'总览可读性');
    console.log(`学习页总览可读性：最难的一处 ${worst.name} = ${worst.value.toFixed(2)}`);
  }

  // ---- 7.11.0 知识地图并进学习：侧栏没有这一项；总览右上角「知识地图 ›」进去是学习底下的二级页，「← 学习」回总览 ----
  assert.equal(await page.locator('.os-nav-button',{hasText:'知识地图'}).count(),0,'知识地图不占侧栏');
  await page.locator('.os-learn-bar .os-learn-map').click();await page.waitForTimeout(80);
  assert.deepEqual(await page.evaluate(()=>[v.tab,v.mapState.course,document.querySelector('.os-nav-button.is-active .os-nav-label')?.textContent,v.returnEl.hidden,v.returnEl.textContent]),['knowledge','','学习',false,'← 学习'],'总览进地图：全部课程、左栏亮学习、页头「← 学习」');
  await page.screenshot({path:path.join(out,'learn-map-from-overview-light-1440.png')});
  await page.locator('.os-course-return').click();await page.waitForTimeout(80);
  assert.deepEqual(await page.evaluate(()=>[v.tab,v.learnState.course]),['courses',''],'「← 学习」回到总览');

  // ---- 课程主页：五块 ----
  await statics.click();await page.waitForTimeout(60);
  assert.equal(await page.evaluate(()=>[v.tab,v.learnState.course,v.plugin.data.learnCourse].join()),'courses,057274,057274');
  assert.equal(await page.locator('.os-learn-block').count(),5);
  assert.equal(await page.locator('.os-learn-note').count(),3,'三篇静力学笔记');
  assert.match(await page.locator('.os-learn-legend').innerText(),/能应用 \d+/);
  assert.match(await page.locator('.os-learn-quiz').innerText(),/首次作答 \d+ \/ \d+ 对/);
  assert.equal(await page.locator('.os-learn-tasks .os-trow').count(),1);
  assert.deepEqual(await page.locator('.os-learn-folder:not(.is-open)').evaluateAll(es=>es.map(e=>e.firstChild.textContent)),['01 课件','03 真题'],'插图目录不列，教材不重复算进资料');
  assert.match(await page.locator('.os-learn-book').innerText(),/读到 p\.38 \/ 210/);
  assert.match(await page.locator('.os-learn-block.is-wide').innerText(),/二力杆为什么只受轴力/);
  assert.match(await page.locator('.os-learn-facts').innerText(),/考试 .* 还有 9 天/);
  const home=await page.locator('.os-learn-id').innerText();
  assert.match(home,/057274 · 第 1 学期 · 10 学分 · Bruggi Matteo/,home);
  // 课程主页右上角「知识地图 ›」：开这门课的地图，「← 课名」回课程主页。
  await page.locator('.os-learn-bar .os-learn-map').click();await page.waitForTimeout(80);
  assert.deepEqual(await page.evaluate(()=>[v.tab,v.mapState.course,v.returnEl.textContent]),['knowledge','057274','← 静力学与结构力学']);
  await page.locator('.os-course-return').click();await page.waitForTimeout(80);
  assert.deepEqual(await page.evaluate(()=>[v.tab,v.learnState.course]),['courses','057274']);

  // 后台刷新（库里别的文件改了）：内容没变就不重画，节点还是原来那些；手动刷新照样重画。
  {
    const same=await page.evaluate(async()=>{const mark=document.querySelector('.os-learn-block');mark.dataset.probe='1';await v.refresh();return !!document.querySelector('.os-learn-block[data-probe]');});
    assert.ok(same,'内容没变的后台刷新不该整页重画（原来每次都清空重来，实机一直在闪）');
    const redraw=await page.evaluate(async()=>{fixtureTasks.find(t=>t.id==='learn-hw').text='习题 2.1 到 2.5';await v.refresh();return {gone:!document.querySelector('.os-learn-block[data-probe]'),text:document.querySelector('.os-learn-tasks').innerText};});
    assert.ok(redraw.gone&&/2\.5/.test(redraw.text),`待办改了，后台刷新要重画：${JSON.stringify(redraw)}`);
  }
  // 下一步：原地改，回车存
  await page.getByLabel('静力学与结构力学 的下一步',{exact:true}).fill('复习力系简化');
  await page.getByLabel('静力学与结构力学 的下一步',{exact:true}).press('Enter');await page.waitForTimeout(40);
  assert.deepEqual(await page.evaluate(()=>window.learnNext),{id:'057274',value:'复习力系简化'});
  // 作业块的快速添加：课程默认是这门课，日期照行动页识别
  await page.getByLabel('给 静力学与结构力学 加一项',{exact:true}).fill('整理例题 周五');
  await page.getByLabel('给 静力学与结构力学 加一项',{exact:true}).press('Enter');await page.waitForTimeout(60);
  const created=await page.evaluate(()=>window.createdTask);
  assert.equal(created.course,'057274');assert.equal(created.title,'整理例题');assert.match(created.due,/^\d{4}-\d{2}-\d{2}$/);
  // 疑问转为行动
  await page.locator('.os-learn-question').getByRole('button',{name:'转为行动',exact:true}).click();
  assert.deepEqual(await page.evaluate(()=>window.learnPlan),{text:'解决：二力杆为什么只受轴力',target:{path:'book/057274 静力学·上册.pdf',page:12}});
  // 真题那一组进真题索引，课件那一组在书架里展开
  await page.locator('.os-learn-folder').filter({hasText:'03 真题'}).click();
  assert.equal(await page.evaluate(()=>window.learnExam),'057274');

  // ---- 布局：各宽度下不横向溢出；1280 以下列表栏换成下拉 ----
  for(const theme of ['light','dark'])for(const [width,height] of [[1600,900],[1440,900],[1100,720],[760,640],[420,720]]){
    await page.setViewportSize({width,height});await page.evaluate(t=>document.body.className=t==='dark'?'theme-dark':'',theme);await page.waitForTimeout(40);
    const fit=await page.evaluate(()=>{
      const s=document.querySelector('.os-learn-scroll'),r=s.getBoundingClientRect();
      const blocks=[...document.querySelectorAll('.os-learn-block,.os-learn-head')].map(b=>b.getBoundingClientRect());
      const vis=e=>e&&getComputedStyle(e).display!=='none';
      return {overflow:s.scrollWidth>s.clientWidth+1,outside:blocks.filter(b=>b.right>r.right+1||b.left<r.left-1).length,
        rail:vis(document.querySelector('.os-learn-lists')),picker:vis(document.querySelector('.os-learn-bar .os-action-picker')),
        cols:getComputedStyle(document.querySelector('.os-learn-grid')).gridTemplateColumns.split(' ').length,
        scrolls:s.scrollHeight>s.clientHeight+1,
        // 一屏布局里每块只露整行：没被收起的行，底边不许越过内容区底边。
        cut:[...document.querySelectorAll('.os-learn-block-body')].flatMap(b=>{const r=b.getBoundingClientRect();return [...b.children].filter(c=>!c.hidden&&c.getBoundingClientRect().bottom>r.bottom+1).map(c=>c.className);}),
        shown:document.querySelectorAll('.os-learn-note:not([hidden])').length};
    });
    assert.ok(!fit.overflow&&!fit.outside,`${width}x${height} 课程主页横向溢出：${JSON.stringify(fit)}`);
    assert.equal(fit.rail,!fit.picker,`列表栏和下拉只能出一个：${JSON.stringify({width,...fit})}`);
    if(width>=1440)assert.ok(fit.rail,`${width} 下应有列表栏：${JSON.stringify(fit)}`);
    if(width<=760)assert.equal(fit.cols,1,`${width} 下块应当一栏：${JSON.stringify(fit)}`);
    if(width>=1100&&height>=620){
      assert.ok(!fit.scrolls,`${width}x${height} 课程主页应一屏排完、不滚动：${JSON.stringify(fit)}`);
      assert.equal(fit.cols,3,`一屏布局是三列：${JSON.stringify(fit)}`);
      assert.deepEqual(fit.cut,[],`${width}x${height} 有行被拦腰截断`);
      assert.ok(fit.shown>=2,`${width}x${height} 课堂笔记至少露两篇：${JSON.stringify(fit)}`);
    }
    if(width===1440||width===420){await page.evaluate(()=>{document.querySelector('.os-learn-scroll').scrollTop=0;});await page.screenshot({path:path.join(out,`learn-course-${theme}-${width}.png`)});}
  }
  // 量的时候把窗口拉高到整页放得下：锚点落在滚动区外面就截不到它压着的底色。
  await page.setViewportSize({width:1600,height:1600});await page.evaluate(()=>document.body.className='');
  {
    // 静力学什么都有；电工学这份夹具里没有课堂笔记和教材，量的是「空的块」里那几行提示。
    const rows=await legibility.measure(page,{anchors:legibility.LEARN_ANCHORS,minAnchors:9});
    await page.evaluate(async()=>{v.learnState.course='086552';await v.refresh(true);});
    rows.push(...await legibility.measure(page,{anchors:legibility.LEARN_ANCHORS,minAnchors:5}));
    await page.evaluate(async()=>{v.learnState.course='057274';await v.refresh(true);});
    const {bad,worst}=legibility.report(rows);
    assert.ok(new Set(rows.map(r=>r.name)).has('主页 · 提示'),'空块的提示要量到');
    assert.deepEqual(bad.map(r=>`${r.theme}/${r.backdrop}/${r.name} ${r.value.toFixed(2)}`),[],'课程主页可读性');
    console.log(`课程主页可读性：${rows.length} 次取样全部达标，最难的一处 ${worst.theme==='light'?'浅':'深'} / ${worst.backdrop} / ${worst.name} = ${worst.value.toFixed(2)}`);
  }
  await page.setViewportSize({width:1600,height:900});

  // ---- 跳出去，页头「← 课名」回来 ----
  await page.locator('.os-learn-block').filter({hasText:'知识掌握'}).getByRole('button',{name:'知识地图 →',exact:true}).click();await page.waitForTimeout(80);
  assert.equal(await page.evaluate(()=>[v.tab,v.mapState.course].join()),'knowledge,057274');
  const back=page.locator('.os-course-return');
  assert.equal(await back.isVisible(),true);assert.equal(await back.innerText(),'← 静力学与结构力学');
  await back.click();await page.waitForTimeout(60);
  assert.equal(await page.evaluate(()=>[v.tab,v.learnState.course].join()),'courses,057274');
  assert.equal(await back.isVisible(),false,'回到课程主页之后「← 课名」收起');
  for(const [label,tab,check] of [['行动页 →','tasks',()=>v.actionState.list],['周五自测 →','quiz',()=>v.quizState.course],['学习进展','outcomes',()=>v.outcomeState.course]]){
    await page.getByRole('button',{name:label,exact:true}).click();await page.waitForTimeout(80);
    assert.equal(await page.evaluate(()=>v.tab),tab);
    assert.match(String(await page.evaluate(check)),/057274/);
    assert.equal(await back.isVisible(),true,`${tab} 页头应有「← 课名」`);
    // 走侧栏去了别处，这条回来的路就作废
    await page.evaluate(()=>v.setTab('schedule'));await page.evaluate(()=>v.setTab('courses'));
    assert.equal(await page.evaluate(()=>v.courseReturn),null);
  }
  // 总结笔记：点「总结笔记 →」落在这门课
  await page.locator('.os-learn-block').filter({hasText:'课堂笔记'}).locator('.os-learn-more').click();await page.waitForTimeout(80);
  assert.equal(await page.evaluate(()=>[v.tab,v.summaryState.course].join()),'summaries,057274');
  await back.click();await page.waitForTimeout(60);
  // 作业行：点一行进行动页、打开那张卡
  await page.locator('.os-learn-tasks .os-trow').click();await page.waitForTimeout(80);
  assert.equal(await page.evaluate(()=>[v.tab,v.actionState.list,v.actionState.selected].join()),'tasks,course:057274,learn-hw');
  assert.equal(await page.locator('.os-task-card').count(),1);
  await back.click();await page.waitForTimeout(60);

  // ---- 书架 ----
  // 书架选一门课显示这门课的资料索引 md。fixture 的渲染器只写源码，这里换成一个够用的：标题、列表、[[链接]]。
  await page.evaluate(()=>{
    const p=v.plugin,files=p.app.vault.getFiles();
    window.learnShelfOld={render:markdownModule.renderMarkdown,open:p.open,openTextbook:p.openTextbook};
    markdownModule.renderMarkdown=(_app,_owner,target,markdown)=>{
      target.replaceChildren();target.classList.add('markdown-rendered');let list=null;
      const inline=(node,text)=>{let at=0;for(const m of text.matchAll(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g)){node.append(text.slice(at,m.index));const a=document.createElement('a');a.className='internal-link';a.dataset.href=m[1];a.href=m[1];a.textContent=m[2]||m[1];node.append(a);at=m.index+m[0].length;}node.append(text.slice(at));};
      for(const line of markdown.split('\n')){
        const h=/^(#{1,6}) (.*)$/.exec(line),li=/^- (.*)$/.exec(line);
        if(h){list=null;const e=document.createElement('h'+h[1].length);e.textContent=h[2];target.append(e);}
        else if(li){if(!list){list=document.createElement('ul');target.append(list);}const e=document.createElement('li');inline(e,li[1]);list.append(e);}
        else if(line.trim()){list=null;const e=document.createElement('p');inline(e,line);target.append(e);}
      }
      return Promise.resolve();
    };
    window.learnOpened=[];p.open=async path=>{learnOpened.push(['open',path]);};p.openTextbook=async f=>{learnOpened.push(['book',f.path]);};
  });
  // 没有资料索引的课：退回关联文件夹里按子文件夹折叠的 PDF，点进来的那一组展开
  await page.locator('.os-learn-folder').filter({hasText:'01 课件'}).click();await page.waitForTimeout(80);
  assert.equal(await page.evaluate(()=>[v.tab,v.shelfState.course].join()),'books,057274');
  assert.equal(await page.locator('.os-shelf-panel .os-learn-lists').isVisible(),true,'书架和课程页同一个列表栏');
  assert.match(await page.locator('.os-shelf-panel .os-learn-lists .os-action-list.is-active').innerText(),/静力学与结构力学/);
  assert.match(await page.locator('.os-shelf-scroll').innerText(),/还没有资料索引/);
  const open=page.locator('.os-shelf-group[open]');
  assert.equal(await open.count(),1);assert.match(await open.innerText(),/L01[\s\S]*L02/);
  // 有资料索引：原样渲染，点 PDF 进阅读器、点脚本在新标签打开，读过的 PDF 写着读到哪
  await page.evaluate(async()=>{
    const folder='课程文件/057274 静力学与结构力学';
    const content=['---','tags: 资料','---','','# 057274 静力学与结构力学 · 课程资料','','课程笔记：[[03 知识库/我的课程/2026-27/057274 静力学与结构力学|057274 静力学与结构力学]]','','## 本学年 2026-27','','### 01 课件','- [['+folder+'/01 课件/L01.pdf|L01 Statica]]','- [['+folder+'/01 课件/L02.pdf|L02 Vincoli]]',...Array.from({length:30},(_,i)=>'- [['+folder+'/01 课件/L'+(i+3)+'.pdf|L'+(i+3)+' 讲义]]'),'','### 02 习题课','- [['+folder+'/02 习题课/E01_travatura.m|E01_travatura]]','','### 03 真题','- [['+folder+'/03 真题/2024-02.pdf|2024-02 期末]]','','### 自编','- [[book/057274 静力学·上册.pdf]]','','### 外部链接（录播）','- [Registrazioni](https://webeep.polimi.it/x)','','## 往年 2025-26（5 个文件）','','### 01 课件','- [['+folder+'/往年 2025-26/01 课件/L01.pdf|往年讲义 L01]]','','## 我的整理（自制，不来自 WeBeep）','','- 受力分析小结'].join('\n');
    const md=(path,text)=>({path,basename:path.split('/').pop().replace(/\.[^.]+$/,''),extension:path.split('.').pop(),stat:{mtime:2,size:text.length},content:text});
    window.learnIndex=[md(folder+'/057274 资料索引.md',content),md(folder+'/02 习题课/E01_travatura.m','% m')];
    v.plugin.app.vault.getFiles().push(...learnIndex);
    v.shelfState={course:'057274',later:false,open:[],anchor:'03 真题'};await v.refresh(true);
  });
  await page.waitForTimeout(80);
  const shelfMd=page.locator('.os-shelf-md');
  assert.equal(await shelfMd.count(),1,'有资料索引就显示索引');
  const shelfText=await page.locator('.os-shelf-scroll').innerText();
  assert.doesNotMatch(shelfText,/课程资料|tags:/,'索引的一级标题和属性区不重复显示');
  assert.match(shelfText,/教材[\s\S]*静力学·上册[\s\S]*待解疑问[\s\S]*二力杆[\s\S]*01 课件[\s\S]*L01 Statica[\s\S]*E01_travatura[\s\S]*Registrazioni/,shelfText);
  assert.match(await shelfMd.locator('li').filter({hasText:'静力学·上册'}).innerText(),/读到 p\.38 \/ 210/,'读过的 PDF 后面写读到哪');
  assert.doesNotMatch(shelfText,/往年讲义/,'只显示最新学年');
  assert.match(shelfText,/只显示最新学年。往年 2025-26（5 个文件）在索引里[\s\S]*我的整理[\s\S]*受力分析小结/,'不带学年的节照常显示，往年提一句');
  const anchorTop=await page.evaluate(()=>{const h=[...document.querySelectorAll('.os-shelf-md h3')].find(e=>e.textContent==='03 真题');const s=document.querySelector('.os-shelf-scroll');const top=h.getBoundingClientRect().top-s.getBoundingClientRect().top;return s.scrollTop>0&&s.scrollTop>=s.scrollHeight-s.clientHeight-2&&top>0?0:s.scrollTop>0?top:-99;});
  assert.ok(anchorTop>=-2&&anchorTop<60,`从课程主页点进来要滚到那一节（滚到底也算）：${anchorTop}`);
  assert.equal(await page.evaluate(()=>v.shelfState.anchor),'','滚过去之后 anchor 清掉');
  await shelfMd.getByText('L01 Statica',{exact:true}).click();
  await shelfMd.getByText('E01_travatura',{exact:true}).click();await page.waitForTimeout(60);
  assert.deepEqual(await page.evaluate(()=>learnOpened),[['book','课程文件/057274 静力学与结构力学/01 课件/L01.pdf'],['open','课程文件/057274 静力学与结构力学/02 习题课/E01_travatura.m']]);
  assert.equal(await page.evaluate(()=>v.tab),'books','点链接不离开书架');
  await page.getByRole('button',{name:'编辑索引 ↗',exact:true}).click();await page.waitForTimeout(40);
  assert.deepEqual(await page.evaluate(()=>learnOpened.at(-1)),['open','课程文件/057274 静力学与结构力学/057274 资料索引.md']);
  {
    await page.setViewportSize({width:1600,height:1600});await page.evaluate(()=>{document.body.className='';document.querySelector('.os-shelf-scroll').scrollTop=0;});
    const {bad,worst}=legibility.report(await legibility.measure(page,{anchors:legibility.LEARN_ANCHORS,minAnchors:4}));
    assert.deepEqual(bad.map(r=>`${r.theme}/${r.backdrop}/${r.name} ${r.value.toFixed(2)} ${r.bg} ${r.ink}`),[],'书架可读性');
    console.log(`书架可读性：最难的一处 ${worst.name} = ${worst.value.toFixed(2)}`);
  }
  for(const theme of ['light','dark']){await page.evaluate(t=>document.body.className=t==='dark'?'theme-dark':'',theme);await page.setViewportSize({width:1440,height:900});await page.waitForTimeout(300);await page.evaluate(()=>{document.querySelector('.os-shelf-scroll').scrollTop=0;});await page.screenshot({path:path.join(out,`shelf-${theme}-1440.png`)});}
  await page.evaluate(()=>document.body.className='');
  // 窄窗口：列表栏收成下拉，不横向溢出
  for(const width of [1100,760,420]){
    await page.setViewportSize({width,height:860});await page.waitForTimeout(160);
    const fit=await page.evaluate(()=>{const s=document.querySelector('.os-shelf-scroll');return {over:document.documentElement.scrollWidth>innerWidth+1||s.scrollWidth>s.clientWidth+1,picker:getComputedStyle(document.querySelector('.os-shelf-panel .os-action-picker')).display!=='none',rail:getComputedStyle(document.querySelector('.os-shelf-panel .os-learn-lists')).display!=='none'};});
    assert.ok(!fit.over,`书架 ${width} 宽横向溢出`);assert.ok(fit.picker!==fit.rail,`书架 ${width} 宽：列表栏和下拉只出一个`);
    if(width===420)await page.screenshot({path:path.join(out,'shelf-light-420.png')});
  }
  await page.setViewportSize({width:1440,height:900});await page.waitForTimeout(120);
  // 总览：待解疑问、最近读过，各门课的资料索引一枚一个入口；搜索退回全库 PDF
  await page.locator('.os-shelf-panel .os-action-list').filter({hasText:'总览'}).click();await page.waitForTimeout(80);
  assert.equal(await page.evaluate(()=>v.shelfState.course),'');
  assert.match(await page.locator('.os-shelf-section').first().innerText(),/待解疑问[\s\S]*二力杆/);
  await page.locator('.os-shelf-scroll .os-learn-folder').filter({hasText:'静力学与结构力学'}).click();await page.waitForTimeout(80);
  assert.equal(await page.evaluate(()=>v.shelfState.course),'057274','总览里点一门课进它的资料索引');
  await page.locator('.os-shelf-panel .os-action-list').filter({hasText:'总览'}).click();await page.waitForTimeout(80);
  assert.ok(!(await page.locator('.os-shelf-scroll').innerText()).includes('f1'),'插图目录里的 PDF 不上书架');
  await page.getByLabel('搜索全库 PDF（文件名或文件夹）',{exact:true}).fill('figs');await page.waitForTimeout(160);
  assert.match(await page.locator('.os-shelf-scroll').innerText(),/f1/,'搜索时插图目录照样找得到');
  await page.getByLabel('搜索全库 PDF（文件名或文件夹）',{exact:true}).fill('');await page.waitForTimeout(160);
  await page.screenshot({path:path.join(out,'shelf-overview-light-1440.png')});
  // 书架右上角也有「知识地图 ›」（7.11.0）：选着静力学就开静力学的地图，「← 书架」回书架、还停在静力学。
  await page.locator('.os-shelf-scroll .os-learn-folder').filter({hasText:'静力学与结构力学'}).click();await page.waitForTimeout(80);
  await page.locator('.os-learn-bar .os-learn-map').click();await page.waitForTimeout(80);
  assert.deepEqual(await page.evaluate(()=>[v.tab,v.mapState.course,v.returnEl.textContent]),['knowledge','057274','← 书架']);
  await page.locator('.os-course-return').click();await page.waitForTimeout(80);
  assert.deepEqual(await page.evaluate(()=>[v.tab,v.shelfState.course]),['books','057274'],'「← 书架」回书架、停在那门课');
  await page.evaluate(()=>{const p=v.plugin,files=p.app.vault.getFiles();for(const f of learnIndex)files.splice(files.indexOf(f),1);markdownModule.renderMarkdown=learnShelfOld.render;p.open=learnShelfOld.open;p.openTextbook=learnShelfOld.openTextbook;});
  // 旧的「待解疑问」分段：落到书架
  await page.evaluate(()=>v.setTab('questions'));
  assert.equal(await page.evaluate(()=>v.tab),'books');

  await page.setViewportSize({width:1440,height:900});await page.evaluate(()=>{document.body.className='';v.plugin.courseStateFor=window.learnOld.state;});
};
