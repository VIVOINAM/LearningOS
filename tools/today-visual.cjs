const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const legibility=require('./legibility.cjs');
// 今日页（今日页重构方案，7.5.5）：此刻按时刻挑一件事、今天的课、还欠什么、专注栏，跳出去再「← 今日」回来。
// 接在 learn-visual.cjs 之后（HUB_ONLY=1 那一趟），沿用它和 learning-hub-visual.cjs 的夹具：
// 静力学三篇课堂笔记、四份图谱、带「需巩固」的掌握度、W39 题库（静力学答完）。
// 时间用 page.clock 固定在 9/30 周三到 10/4 周日之间的几个时刻；课表是仓库里那篇真的课表。
// 课堂账本按固定的「今天」用真账本模型重算。笔记状态是这里编的，不抄库里的笔记。
module.exports=async function todayChecks(page,out){
  const shots=path.join(out,'today-after');fs.mkdirSync(shots,{recursive:true});
  await page.setViewportSize({width:1440,height:900});await page.evaluate(()=>document.body.className='');
  await page.evaluate(()=>{
    const p=v.plugin;
    window.todayOld={ledger:p.classLedger,open:p.open,note:p.openClassNote,start:p.startTaskFocus,tasks:fixtureTasks.map(t=>({t,due:t.due,done:t.done}))};
    // 9/30 周三三节课：电工学写满、流体力学 1.4 页、静力学空壳；9/29 化工也是空壳。
    const written={'2026-09-30/086552':30,'2026-09-30/089257':1.4,'2026-09-30/057274':'shell','2026-09-29/060112':'shell','2026-09-24/057274':12,'2026-09-24/086552':8};
    p.classLedger=async(now=new Date())=>{
      const today=previewModel.dayKey(now.getTime());
      const ledger=classLedgerModel.buildLedger({timetable:window.timetableData,today,since:'2026-09-29',note:(course,key)=>{
        const w=written[`${key}/${course.id}`],path=`03 知识库/我的课程/2026-27/课堂笔记/${course.id}/${key}.md`;
        if(w===undefined)return{path,exists:false,shell:false,pages:null};
        return w==='shell'?{path,exists:true,shell:true,pages:0}:{path,exists:true,shell:false,pages:w};
      }});
      for(const row of ledger.next.rows)row.last={key:'2026-09-24',path:`笔记/上次/${row.course.id}.md`};
      return ledger;
    };
    p.open=async path=>{window.openedPath=path;};
    // WeBeep 同步：库里有 .webeep/sync.py 和同步记录（最上面一节 9/30 19:29，两条公告）。
    const vault=p.app.vault;window.todayOld.adapter=vault.adapter;
    vault.adapter={...(vault.adapter||{}),getBasePath:()=>'D:/库',exists:async f=>f==='课程文件/.webeep/sync.py'||f==='课程文件/WeBeep 同步记录.md',
      read:async()=>['# WeBeep 同步记录','','## 2026-09-30 19:29','','检查了 472 个文件：新增 5，更新 1。','','**新公告**','- a · b · [c](d)','- e · f · [g](h)','','## 2026-09-28 19:32','','检查了 467 个文件：新增 1。',''].join(String.fromCharCode(10))};
    p.openClassNote=async c=>{window.openedClassNote=c.title;};
    p.startTaskFocus=async t=>{window.startedTask=t.id;};
    // 夹具里 85 条假任务（行动页量密度用的）先全标成完成，只留学习页那条静力学作业，后天截止——
    // 真实库里的待办就是一两条。结束时原样还原。
    for(const t of fixtureTasks){if(t.id==='learn-hw')t.due='2026-10-02';else t.done=true;}
  });
  const at=async iso=>{await page.clock.setFixedTime(new Date(iso));await page.evaluate(()=>v.setTab('today'));await page.evaluate(()=>v.refresh(true));await page.waitForTimeout(120);};
  const now=()=>page.evaluate(()=>{const n=document.querySelector('.os-today-now');return {
    kind:[...n.classList].find(c=>/^is-(class|task|soon|exam|quiz|notes|idle)$/.test(c)),
    kicker:n.querySelector('.os-today-now-kicker')?.textContent||'',title:n.querySelector('.os-today-now-title')?.textContent||'',
    action:n.querySelector('.os-today-now-action')?.textContent||'',primaries:n.querySelectorAll('.os-primary').length};});
  const back=async()=>{assert.equal(await page.locator('.os-course-return').isVisible(),true,'跳过去的那一页页头该有「← 今日」');
    assert.equal(await page.locator('.os-course-return').textContent(),'← 今日');
    await page.locator('.os-course-return').click();await page.waitForTimeout(100);
    assert.equal(await page.evaluate(()=>v.tab),'today','「← 今日」回今日页');};

  // ---- 1 周三 12:40：正在上电工学 ----
  await at('2026-09-30T12:40:00');
  let card=await now();
  assert.deepEqual([card.kind,card.kicker,card.title,card.action,card.primaries],['is-class','正在上','电工学','记今天的笔记',1],JSON.stringify(card));
  assert.match(await page.locator('.os-page-status').textContent(),/9月30日 周三 · 第 3 周 · 3 门课 · 正在上 电工学/);
  assert.ok(!(await page.locator('.os-page-status').textContent()).includes('留给重要的事'),'口号拿掉了');
  const classes=page.locator('.os-today-block.is-classes .os-today-row');
  assert.equal(await classes.count(),3,'周三三节课');
  assert.match(await classes.nth(0).innerText(),/进行中 · 还剩 95 分/);
  assert.match(await classes.nth(0).innerText(),/已总结/);
  assert.match(await page.locator('.os-today-block.is-classes .os-today-nextline').innerText(),/下次 周四 10\/1/);
  await page.locator('.os-today-now-action').click();await page.waitForTimeout(60);
  assert.equal(await page.evaluate(()=>window.openedClassNote),'电工学','此刻的按钮打开这节课今天的笔记');
  // 点课行打开笔记，点课名进课程主页（那边页头「← 今日」）
  await classes.nth(1).click({position:{x:6,y:6}});await page.waitForTimeout(60);
  assert.equal(await page.evaluate(()=>window.openedClassNote),'流体力学与化工基础');
  await classes.nth(0).locator('.os-today-course').click();await page.waitForTimeout(120);
  assert.equal(await page.evaluate(()=>[v.tab,v.learnState.course].join()),'courses,086552','课名进这门课的课程主页');
  await back();
  // 专注：每分钟刷新一次此刻，表盘不重建
  {
    const before=await page.evaluate(()=>{window.keptDial=v.dialEl;return document.querySelector('.os-today-now-meta').textContent;});
    await page.clock.setFixedTime(new Date('2026-09-30T12:41:00'));await page.evaluate(()=>v.tick());await page.waitForTimeout(150);
    const after=await page.evaluate(()=>({meta:document.querySelector('.os-today-now-meta').textContent,same:window.keptDial===v.dialEl&&v.dialEl.isConnected}));
    assert.match(before,/还剩 95 分/);assert.match(after.meta,/还剩 94 分/,'分钟变了，此刻跟着走');
    assert.equal(after.same,true,'每分钟刷新不重建专注表盘');
    assert.equal(await page.locator('.os-today-bound').textContent(),'自由专注');
  }
  // 还欠什么：作业行和行动页同一种行，点了去行动页打开那张卡
  {
    const debts=page.locator('.os-today-block.is-debts');
    assert.ok(await debts.locator('.os-trow').count()>=1,'作业进「还欠什么」');
    assert.match(await debts.innerText(),/笔记[\s\S]*9\/29 化工过程计算[\s\S]*空壳/,'上一个上课日没写完的笔记');
    const more=await page.evaluate(()=>{const box=document.querySelector('.os-today-block.is-debts .os-today-block-body');const hidden=[...box.children].filter(e=>e.hidden&&e.dataset.item).length;const label=document.querySelector('.os-today-block.is-debts .os-today-more-count');return {hidden,text:label.hidden?'':label.textContent};});
    assert.equal(more.text,more.hidden?`还有 ${more.hidden} 项`:'',`放不下的行收起来，块头写几项：${JSON.stringify(more)}`);
    const first=debts.locator('.os-trow').first(),key=await first.getAttribute('data-key');
    await first.click();await page.waitForTimeout(120);
    assert.deepEqual(await page.evaluate(()=>[v.tab,v.actionState.list,v.actionState.selected]),['tasks','all',key],'点作业行去行动页、打开那张卡');
    await back();
  }
  // 巩固：需巩固的概念一枚一枚，点了打开知识地图上那张概念卡
  if(await page.locator('.os-today-chip').count()){
    await page.locator('.os-today-chip').first().click();await page.waitForTimeout(150);
    assert.equal(await page.evaluate(()=>v.tab),'knowledge');
    assert.ok(await page.evaluate(()=>v.mapState.key),'概念卡已选好');
    await back();
  }
  // 继续：最近一篇课堂笔记和最近的 PDF
  await page.locator('.os-today-block.is-continue .os-today-row').first().click({position:{x:6,y:6}});await page.waitForTimeout(60);
  assert.match(await page.evaluate(()=>window.openedPath||''),/课堂笔记|\.md$/,'继续那一行打开课堂笔记');
  // 可读性：今日页锚点，八种背景 × 两套主题
  {
    const {bad,worst}=legibility.report(await legibility.measure(page,{anchors:legibility.TODAY_ANCHORS,minAnchors:16}));
    assert.deepEqual(bad.map(r=>`${r.theme}/${r.backdrop}/${r.name} ${r.value.toFixed(2)}`),[],'今日页可读性（有课的日子）');
    console.log(`今日页可读性（上课中）：最难的一处 ${worst.name} = ${worst.value.toFixed(2)}`);
  }

  // ---- 2 周四 11:00：下一节 75 分钟后，翻上次笔记 ----
  await at('2026-10-01T11:00:00');
  card=await now();
  assert.deepEqual([card.kind,card.kicker,card.action],['is-soon','下一节 · 1 小时 15 分后','翻上次笔记'],JSON.stringify(card));
  await page.locator('.os-today-now-action').click();await page.waitForTimeout(60);
  assert.match(await page.evaluate(()=>window.openedPath),/057274|静力学/,'翻的是这门课上一次的笔记');
  // 同一时刻，作业今天截止：此刻换成作业，按钮带着这条任务开始专注
  await page.evaluate(()=>{fixtureTasks.find(t=>t.id==='learn-hw').due='2026-10-01';});await at('2026-10-01T11:00:00');
  card=await now();
  assert.deepEqual([card.kind,card.kicker,card.action],['is-task','作业 · 今天截止','开始专注'],JSON.stringify(card));
  await page.locator('.os-today-now-action').click();await page.waitForTimeout(60);
  assert.equal(await page.evaluate(()=>window.startedTask),'learn-hw');
  await page.evaluate(()=>{fixtureTasks.find(t=>t.id==='learn-hw').due='2026-10-02';});

  // ---- 3 周三 19:10：课上完了，笔记还没写完 ----
  // 挑选顺序里自测（第 5 条）排在笔记（第 6 条）前面，夹具的 W39 没答完；这一刻先把题库拿掉。
  await page.evaluate(()=>{const vault=v.plugin.app.vault;window.todayFiles=vault.getFiles;vault.getFiles=()=>window.todayFiles().filter(f=>!f.path.includes('周五自测'));});
  await at('2026-09-30T19:10:00');
  card=await now();
  assert.deepEqual([card.kind,card.kicker,card.title,card.action],['is-notes','今天 3 门课，2 篇还没总结','流体力学与化工基础','接着写'],JSON.stringify(card));
  assert.match(await page.locator('.os-page-status').textContent(),/今天的课上完了 · 下一节 明天/);
  await page.evaluate(()=>{v.plugin.app.vault.getFiles=window.todayFiles;});

  // ---- 4 周五 10:00：自测提到前面；没课的日子「今天的课」换成下一个上课日 ----
  await at('2026-10-02T10:00:00');
  card=await now();
  assert.equal(card.kind,'is-quiz',JSON.stringify(card));
  assert.equal(card.action,'继续自测');
  assert.match(card.title,/^上周 \d+ \/ \d+$/,'题库是 W39，现在是 W40：写「上周」');
  assert.equal(await page.locator('.os-today-block.is-classes h3').textContent(),'下次上课 · 周一 10/5');
  assert.ok(await page.locator('.os-today-block.is-classes .os-today-row').count()>=3,'下一个上课日的课每门一行');
  assert.match(await page.locator('.os-today-block.is-classes').innerText(),/翻上次 →/);
  assert.match(await page.locator('.os-today-block.is-debts').innerText(),/等 agent：[\s\S]*本周自测还没出题/,'周五还没有本周题库：提醒叫 agent 出题');
  {
    const {bad}=legibility.report(await legibility.measure(page,{anchors:legibility.TODAY_ANCHORS,minAnchors:14}));
    assert.deepEqual(bad.map(r=>`${r.theme}/${r.backdrop}/${r.name} ${r.value.toFixed(2)}`),[],'今日页可读性（没课的日子）');
  }
  await page.locator('.os-today-now-action').click();await page.waitForTimeout(150);
  assert.equal(await page.evaluate(()=>v.tab),'quiz');
  assert.ok(await page.evaluate(()=>v.quizState.course),'落在没答完的那门课');
  await back();

  // ---- 5 周日 16:00：还是没课；自测照旧在前（作业挪到下周，不然它逾期了会排在自测前面） ----
  await page.evaluate(()=>{fixtureTasks.find(t=>t.id==='learn-hw').due='2026-10-09';});
  await at('2026-10-04T16:00:00');
  card=await now();
  assert.equal(card.kind,'is-quiz',JSON.stringify(card));
  assert.match(await page.locator('.os-page-status').textContent(),/10月4日 周日 · .*今天没课 · 下一节 明天 08:15/);

  // ---- 今天：读数一行 + 上次 WeBeep 同步一行（点开同步记录）；不再有小热力图 ----
  await at('2026-09-30T20:00:00');
  await page.evaluate(async()=>{v.webeepBtn.hidden=!(await webeepSync.available(v.plugin.app));});
  assert.equal(await page.locator('.os-today .os-heat-mini').count(),0,'今日页不该再有小热力图');
  assert.equal(await page.locator('.os-today-sync').textContent(),'WeBeep今天 19:29 · 新增 5 · 更新 1 · 公告 2→');
  await page.locator('.os-today-sync').click();await page.waitForTimeout(60);
  assert.equal(await page.evaluate(()=>window.openedPath),'课程文件/WeBeep 同步记录.md');
  assert.equal(await page.locator('.os-header-webeep').isVisible(),true,'库里有 sync.py 时页头该有「同步 WeBeep」');
  assert.equal(await page.locator('.os-header-webeep-label').textContent(),'同步 WeBeep');

  // ---- 版面：三种宽，不横向溢出；1280 以下专注栏挪到此刻下面；650 以下竖排整页滚 ----
  await at('2026-09-30T12:40:00');
  for(const width of [1440,1100,420]){
    await page.setViewportSize({width,height:900});await page.waitForTimeout(200);
    const box=await page.evaluate(()=>{const r=s=>document.querySelector(s).getBoundingClientRect();const root=document.querySelector('.os-root'),t=document.querySelector('.os-today');
      return {overflow:root.scrollWidth>root.clientWidth+1||t.scrollWidth>t.clientWidth+1,now:r('.os-today-now'),side:r('.os-today-side'),pair:r('.os-today-pair'),
        outside:[...document.querySelectorAll('.os-today button, .os-today .os-today-row')].filter(e=>{const a=e.getBoundingClientRect(),b=t.getBoundingClientRect();return a.width&&(a.right>b.right+1||a.left<b.left-1);}).length};});
    // 专注块被挤压时丢的是最底下的「开始专注」（设计系统「表盘尺寸跟高度走」）：按钮要整个落在块里。
    for(const height of [900,720]){
      await page.setViewportSize({width,height});await page.waitForTimeout(150);
      const cta=await page.evaluate(()=>{const b=document.querySelector('.os-today-focus .os-focus-controls .os-primary').getBoundingClientRect(),f=document.querySelector('.os-today-focus').getBoundingClientRect();return {inside:b.top>=f.top-1&&b.bottom<=f.bottom+1&&b.height>30,b:[b.top,b.bottom],f:[f.top,f.bottom]};});
      assert.ok(cta.inside,`${width}x${height}：开始专注被挤出专注块 ${JSON.stringify(cta)}`);
    }
    await page.setViewportSize({width,height:900});await page.waitForTimeout(100);
    assert.equal(box.overflow,false,`${width} 下横向溢出`);assert.equal(box.outside,0,`${width} 下有按钮出框`);
    if(width===1440)assert.ok(box.side.left>=box.pair.right,'宽屏：专注栏在右边');
    for(const height of [900,800])if(width===1440){
      await page.setViewportSize({width,height});await page.waitForTimeout(150);
      const side=await page.evaluate(()=>{const s=document.querySelector('.os-today-side');return {scroll:s.scrollHeight,client:s.clientHeight};});
      assert.ok(side.scroll<=side.client+1,`1440×${height}：右栏三块一屏放下，不滚 ${JSON.stringify(side)}`);
      await page.setViewportSize({width,height:900});await page.waitForTimeout(100);
    }
    // 页头多了「同步 WeBeep」：按钮都还在页头框里。
    assert.ok(await page.evaluate(()=>{const b=document.querySelector('.os-header').getBoundingClientRect();return [...document.querySelectorAll('.os-header-actions button')].filter(e=>!e.hidden&&getComputedStyle(e).display!=='none').every(e=>{const a=e.getBoundingClientRect();return a.left>=b.left-1&&a.right<=b.right+1;});}),`${width}：页头按钮出框`);
    if(width===1100)assert.ok(box.side.top>=box.now.bottom&&box.pair.top>=box.side.bottom,'1100：专注栏在此刻下面、两块上面');
    if(width===420)assert.ok(box.pair.top>=box.now.bottom&&box.side.top>=box.pair.bottom,'420：此刻、课与欠账、专注栏竖排');
    for(const theme of ['light','dark','wallpaper']){
      await page.evaluate(t=>{document.body.className=t==='dark'?'theme-dark':t==='wallpaper'?'os-wallpaper-on':'';
        if(t==='wallpaper')document.body.style.setProperty('--os-wallpaper','linear-gradient(#045295 0%,#8fc7ee 60%,#dff1ff 100%)');else document.body.style.removeProperty('--os-wallpaper');},theme);
      await page.waitForTimeout(150);await page.screenshot({path:path.join(shots,`today-${width}-${theme}.png`)});
    }
  }
  await page.evaluate(()=>{document.body.className='';document.body.style.removeProperty('--os-wallpaper');});
  await page.setViewportSize({width:1440,height:900});

  // 还原夹具
  await page.evaluate(()=>{const p=v.plugin,o=window.todayOld;p.classLedger=o.ledger;p.open=o.open;p.openClassNote=o.note;p.startTaskFocus=o.start;p.app.vault.adapter=o.adapter;v.webeepBtn.hidden=true;for(const {t,due,done} of o.tasks){t.due=due;t.done=done;}});
  console.log('今日页：此刻（上课中 / 快上课 / 作业 / 课后 / 周五 / 周日）、跳转与「← 今日」、每分钟刷新、三种宽度都通过。');
};
