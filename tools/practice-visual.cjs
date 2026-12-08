const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
// 练习页（7.8.0）：两个练习页——项目里真的数学分析 II 成品（4 MB，没接协议），和一份按协议报进度的夹具（静力学）。
// 查：左栏课程默认折叠、受限 iframe 里页面跑得起来、令牌换成工作台的、深浅色热切换、答题后记录写进库里、
// 后台刷新不重载页面、链接交给 Obsidian、收起列表、铺满（7.8.1）、窄屏、课程主页和今日页 / 学习进展读到进度。
// 能单独跑（PRACTICE_ONLY=1），也接在 HUB_ONLY 那一串后面跑。
const FIXTURE=`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><style>
:root{--os-bg:#F2F2F7;--os-paper:#FBFBFD;--os-ink:#1C1C1E;--os-body:#3A3A3C;--os-accent:#0062CC;--os-accent-ink:#fff;--os-line:#B4B4BB;--sans:system-ui}
body{margin:0;background:var(--os-bg);color:var(--os-body);font:15px/1.6 var(--sans)}
.card{margin:28px;padding:22px 26px;background:var(--os-paper);border-radius:14px;box-shadow:0 0 0 .5px var(--os-line)}
h1{margin:0 0 8px;color:var(--os-ink);font-size:22px}button{font:inherit;padding:6px 14px;border:0;border-radius:999px;background:var(--os-accent);color:var(--os-accent-ink)}
a{color:var(--os-accent)}</style></head><body><div class="card"><h1>支座反力 · 限时练</h1><p id="n"></p>
<button id="ans">答一题（答错）</button> <a id="pdf" href="obsidian://open?vault=x&amp;file=%E8%AF%BE%E7%A8%8B%E6%96%87%E4%BB%B6%2Fa.pdf">原卷</a> <button id="exp">导出记录</button></div>
<script>
const KEY='fixture-v1',store=JSON.parse(localStorage.getItem(KEY)||'{"n":0}');
const day=()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')};
const report=()=>window.LOS&&LOS.report({title:'静力学限时练',units:[{id:'U1',title:'支座反力',total:3,attempted:store.n,correct:0,wrong:store.n,level:store.n?'learn':null,last:store.n?Date.now():null},{id:'U2',title:'桁架',total:2}],days:store.n?{[day()]:store.n}:{}});
const paint=()=>{document.getElementById('n').textContent='答过 '+store.n+' 题';};
document.getElementById('ans').onclick=()=>{store.n++;localStorage.setItem(KEY,JSON.stringify(store));paint();report();};
document.getElementById('exp').onclick=()=>{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(store)]));a.download='fixture.json';a.click();};
paint();report();
</script></body></html>`;

module.exports=async function practiceChecks(page,out){
  const done=path.resolve(__dirname,'../../../项目/052475 数学分析II应试模板/成品');
  const real=fs.existsSync(done)?fs.readdirSync(done).filter(n=>/\.html$/.test(n)).sort().pop():'';
  const htmls={};
  if(real)htmls['数学分析II应试模板']=fs.readFileSync(path.join(done,real),'utf8');
  htmls['静力学限时练']=FIXTURE;
  const entries=[...(real?[{project:'052475 数学分析II应试模板',name:real,abs:'X:/项目/052475/成品/'+real,mtime:2,size:htmls['数学分析II应试模板'].length}]:[]),
    {project:'057274 静力学限时练',name:'静力学限时练-v1-2026-10-11.html',abs:'X:/项目/057274/成品/静力学限时练-v1-2026-10-11.html',mtime:1,size:FIXTURE.length}];
  await page.setViewportSize({width:1440,height:900});await page.evaluate(()=>document.body.className='');
  await page.evaluate(async({htmls,entries})=>{
    v.containerEl ||= v.contentEl.parentElement;
    const nav = document.createElement('div'); nav.className = 'view-header-nav-buttons';
    nav.style.cssText = 'position:fixed;left:0;top:0;z-index:9999';
    nav.innerHTML = '<div class="clickable-icon is-disabled" aria-label="Navigate back" aria-disabled="true">←</div><div class="clickable-icon">→</div>';
    v.containerEl.prepend(nav);
    window.nativeBackClicks = 0;
    nav.firstElementChild.addEventListener('click', () => window.nativeBackClicks++);
    const p=v.plugin,files=p.app.vault.getFiles();
    // HUB_ONLY 那一串已经把库换成可写的夹具；单独跑时自己换。
    if(!window.hubFiles){
      window.hubFiles=[];const folders=new Set();
      p.app.vault.read=async f=>f.body??'';
      p.app.vault.getAbstractFileByPath=path=>files.find(f=>f.path===path)||(folders.has(path)?{}:null);
      p.app.vault.createFolder=async path=>folders.add(path);
      p.app.vault.create=async(path,body)=>{const f={path,body,extension:path.split('.').pop(),basename:path.split('/').pop().replace(/\.[^.]+$/,''),stat:{mtime:Date.now(),size:body.length}};files.push(f);hubFiles.push(f);return f;};
      p.app.vault.process=async(f,fn)=>{f.body=fn(f.body);f.stat={mtime:Date.now(),size:f.body.length};return f.body;};
    }
    p.app.vault.modify=async(f,body)=>{f.body=body;};
    p.app.workspace.openLinkText=async(target,source,leaf)=>{window.practiceOpened={target,leaf};};
    // 记下 css-change 的监听，测深浅色热切换时手动触发。
    window.wsHandlers={};p.app.workspace.on=(name,fn)=>{(wsHandlers[name]||=[]).push(fn);return {name,fn};};p.app.workspace.offref=ref=>{const l=wsHandlers[ref?.name]||[];const i=l.indexOf(ref.fn);if(i>=0)l.splice(i,1);};
    const pages=practiceModel.pickPages(entries);
    practiceStore.scanPages=async()=>pages;
    practiceStore.roots=()=>['X:/项目'];
    practiceStore.readHtml=async(_p,page)=>htmls[page.title];
    practiceStore.readCodeConf=async()=>null; // 夹具的 require 桩没有 node:fs；这里的练习页也都不带 .code.json。写码题走 code-editor-check.cjs。
    p.data.practiceKey='';delete p.data.practiceWide;p.data.practiceFull=false;v.practiceState=null;
    await v.setTab('practice');
  },{htmls,entries});
  // 载入失败时 mountPage 也加 is-ready，iframe 还留着，但停在没沙盒化的 about:blank（2026-11-04 夹具缺 formula-input 就这样，后面的断言才炸）。
  // 所以这里连 srcdoc 一起查：没拼出页面就当场说出错在哪。
  const ready=async()=>{await page.waitForSelector('.os-pr-frame.is-ready iframe',{timeout:30000});
    const st=await page.evaluate(()=>{const f=document.querySelector('.os-pr-iframe');return {srcdoc:f.srcdoc.length,text:document.querySelector('.os-pr-frame').innerText.slice(0,200)};});
    assert.ok(st.srcdoc>0,`iframe 没拼出页面：${JSON.stringify(st)}`);};
  const inner=()=>page.frames().find(f=>f!==page.mainFrame()&&f.parentFrame()===page.mainFrame());
  const record=key=>page.evaluate(k=>{const f=hubFiles.find(f=>f.path===`03 知识库/练习/${k}.json`);return f?JSON.parse(f.body):null;},key);

  // ---- 列表收不收：没点过就看列表放出来后屏幕还剩多宽，不够 940 就收（练习页桌面版式要 900，页面滚动条也占在里面） ----
  const layout=()=>page.evaluate(()=>({wide:document.querySelector('.os-pr-body').classList.contains('is-wide'),body:document.querySelector('.os-pr-body').clientWidth,frame:document.querySelector('.os-pr-frame')?.clientWidth||0}));
  let lay=await layout();
  if(lay.wide)assert.ok(lay.frame-221<940,`收起了，可放出列表后其实够宽：${JSON.stringify(lay)}`);
  else assert.ok(lay.frame>=940,`并排时屏幕至少 940：${JSON.stringify(lay)}`);
  await page.setViewportSize({width:1700,height:900});await page.waitForTimeout(100);
  lay=await layout();
  assert.ok(!lay.wide&&lay.frame>=940,`1700 宽并排放列表：${JSON.stringify(lay)}`);
  await page.setViewportSize({width:1333,height:687});await page.waitForTimeout(100);
  lay=await layout();
  assert.ok(lay.wide&&lay.frame>=900,`1333 宽自动收起列表、屏幕留够 900：${JSON.stringify(lay)}`);
  await page.screenshot({path:path.join(out,'practice-1333.png')});
  // 下面要点左栏：用 1700 宽，列表自动放出来。
  await page.setViewportSize({width:1700,height:900});await page.waitForTimeout(100);

  // ---- 侧栏和左栏：练习占周五自测的位置；按课程分组 ----
  assert.equal(await page.locator('.os-nav-button.is-active .os-nav-label').innerText(),'练习');
  const groups=await page.locator('.os-pr-group-title').allInnerTexts();
  const expectedGroups=['数学分析 I 与几何','数学分析 II','化工工程热物理基础','静力学与结构力学','电工学','流体力学与化工基础','工业实验','化工过程计算'];
  assert.deepEqual(groups,expectedGroups);
  assert.deepEqual(await page.locator('.os-pr-entry strong').allTextContents(),[...(real?['数学分析II应试模板']:[]),'静力学限时练']);
  assert.equal(await page.locator('.os-pr-course[open]').count(),0,'课程默认全部折叠');
  assert.equal(await page.locator('.os-pr-entry:visible').count(),0,'折叠后只显示课程入口');
  assert.equal(await page.locator('.os-pr-course.is-active').count(),1,'收起后仍标出当前课程');
  assert.deepEqual(await page.locator('.os-pr-group-count').allTextContents(),['待添加',real?'1':'待添加','待添加','1','待添加','待添加','待添加','待添加']);
  assert.match(await page.evaluate(()=>v.pageStatusEl.textContent),/^\d 个练习页/);
  await page.screenshot({path:path.join(out,'practice-courses-collapsed-1700.png')});
  const placeholder=page.locator('.os-pr-course[data-course="060110"]');
  await placeholder.locator('summary').click();
  assert.match(await placeholder.locator('.os-pr-placeholder').innerText(),/暂无练习/);
  assert.equal(await placeholder.locator('.os-pr-entry').count(),0,'占位不伪造可打开的练习页');
  await placeholder.locator('summary').click();
  if(process.env.PRACTICE_PLACEHOLDERS_ONLY==='1'){
    assert.deepEqual(await page.locator('.os-pr-switch optgroup').evaluateAll(xs=>xs.map(x=>x.label)),[...(real?['数学分析 II']:[]),'静力学与结构力学']);
    await checkEmptyCatalog();
    console.log('练习页占位：八门课顺序、已有题组归类、铺满换页顺序、空课程展开、全空目录、深浅色与窄屏全部通过。');
    return;
  }

  // ---- 真的成品：受限 iframe，颜色和字体换成工作台的 ----
  if(real){
    await ready();
    const sandbox=await page.locator('.os-pr-iframe').getAttribute('sandbox');
    assert.equal(sandbox,'allow-scripts allow-modals allow-forms','不给 allow-same-origin');
    await page.waitForTimeout(600);
    const look=await page.evaluate(()=>{const f=document.querySelector('.os-pr-iframe');return {doc:!!f.contentDocument,bg:getComputedStyle(document.querySelector('.os-pr-frame')).backgroundColor};});
    assert.equal(look.doc,false,'页面和工作台不同源：读不到 contentDocument');
    const innerBg=await inner().evaluate(()=>getComputedStyle(document.body).backgroundColor);
    assert.equal(innerBg,look.bg,'页面的 --os-bg 换成了工作台的');
    assert.ok(await inner().locator('a[href^="#/"]').count()>5,'页面自己的导航画出来了');
    // 点页面自己的 # 链接：只换 hash，不整页跳走（srcdoc 的相对地址按外面那一页解析，7.8.0 第一版点了就白屏）。
    const before=await page.locator('.os-pr-iframe').elementHandle();
    for(const target of ['#/strategy','#/T1','#/overview']){
      await inner().locator(`a[href="${target}"]`).first().click();
      await page.waitForTimeout(250);
      const st=await inner().evaluate(()=>({url:location.href,hash:location.hash,text:document.body.innerText.length,los:!!window.LOS}));
      assert.equal(st.url,'about:srcdoc'+target,JSON.stringify(st));
      assert.ok(st.text>200&&st.los,`点 ${target} 之后页面还在、桥接还在：${JSON.stringify(st)}`);
    }
    assert.ok(await page.evaluate(f=>f.isConnected,before));
    await page.screenshot({path:path.join(out,'practice-real-1700.png')});
    const head=await page.locator('.os-pr-stats').innerText();
    assert.match(head,/还没有进度/,'没接协议：页头说还没有进度');
  }

  // ---- 协议夹具：进度和存档写进库里，左栏、页头当场更新 ----
  const fixtureCourse=()=>page.locator('.os-pr-course').filter({hasText:'静力学限时练'});
  await fixtureCourse().locator('summary').click();
  await page.waitForFunction(()=>v.practiceState.expandedCourses.has('057274'));
  await page.locator('.os-pr-entry').filter({hasText:'静力学限时练'}).click();
  await ready();
  assert.equal(await fixtureCourse().getAttribute('open'),'','换题组保留展开状态');
  await page.waitForFunction(()=>hubFiles.some(f=>f.path==='03 知识库/练习/静力学限时练.json'&&f.body.includes('"report":{')),null,{timeout:5000});
  let doc=await record('静力学限时练');
  assert.equal(doc.course,'057274');
  assert.deepEqual(doc.report.units.map(u=>[u.id,u.total,u.attempted]),[['U1',3,0],['U2',2,0]]);
  const iframe=await page.locator('.os-pr-iframe').elementHandle();
  // 原生折叠入口支持键盘；收起和展开不打断当前练习。
  await fixtureCourse().locator('summary').focus();await page.keyboard.press('Enter');
  await page.waitForFunction(()=>!v.practiceState.expandedCourses.has('057274'));
  assert.equal(await page.locator('.os-pr-entry:visible').count(),0);
  await page.keyboard.press('Space');
  await page.waitForFunction(()=>v.practiceState.expandedCourses.has('057274'));
  assert.ok(await page.evaluate(f=>f.isConnected,iframe),'折叠课程不重载 iframe');
  await inner().locator('#ans').click();
  await page.waitForFunction(()=>document.querySelector('.os-pr-stats')?.innerText.includes('错题 1'),null,{timeout:5000});
  doc=await record('静力学限时练');
  assert.deepEqual(JSON.parse(doc.store['fixture-v1']),{n:1},'页面存档原样进库');
  assert.equal(doc.report.units[0].wrong,1);
  assert.match(await page.locator('.os-pr-entry.is-active .os-pr-entry-meta').innerText(),/练过 1\/5 · 错题 1/);
  assert.match(await page.locator('.os-pr-stats').innerText(),/练过 1\/5[\s\S]*错题 1[\s\S]*待练 1/);
  assert.equal(await page.locator('.os-pr-overline').innerText(),'静力学与结构力学 · v1 · 2026-10-11');
  // 后台刷新（库里刚写了文件）不重载页面：iframe 还是那一个，页面里的计数还在。
  await page.evaluate(()=>v.refresh());
  assert.ok(await page.evaluate(f=>f.isConnected,iframe),'后台刷新不该换掉 iframe');
  assert.equal(await inner().locator('#n').innerText(),'答过 1 题');
  // 链接交给 Obsidian，下载存进库里。
  await inner().locator('#pdf').click();
  await page.waitForFunction(()=>window.practiceOpened,null,{timeout:3000});
  assert.deepEqual(await page.evaluate(()=>practiceOpened),{target:'课程文件/a.pdf',leaf:true});
  await inner().locator('#exp').click();
  await page.waitForFunction(()=>hubFiles.some(f=>f.path==='03 知识库/练习/导出/fixture.json'),null,{timeout:3000});
  assert.equal(await page.evaluate(()=>window.lastNotice),'已导出到 03 知识库/练习/导出/fixture.json');
  await page.screenshot({path:path.join(out,'practice-fixture-1700.png')});

  // ---- 深色：不重载，令牌热替换 ----
  const before=await inner().evaluate(()=>getComputedStyle(document.body).backgroundColor);
  await page.evaluate(()=>{document.body.classList.add('theme-dark');for(const fn of wsHandlers['css-change']||[])fn();});
  await page.waitForTimeout(200);
  const after=await inner().evaluate(()=>getComputedStyle(document.body).backgroundColor);
  assert.notEqual(after,before,'深色令牌没换进去');
  assert.equal(after,await page.evaluate(()=>getComputedStyle(document.querySelector('.os-pr-frame')).backgroundColor));
  assert.equal(await inner().locator('#n').innerText(),'答过 1 题','换主题不重载页面');
  assert.equal(await page.locator('.os-pr-stalled').count(),0,'桥接报了 ready：不该出「脚本没有运行」');
  await page.screenshot({path:path.join(out,'practice-dark-1700.png')});
  await page.evaluate(()=>{document.body.classList.remove('theme-dark');for(const fn of wsHandlers['css-change']||[])fn();});

  // ---- 收起列表：屏幕变宽，设置记住 ----
  await page.evaluate(async()=>{v.plugin.data.practiceWide=false;await v.refresh(true);});await ready();
  const w0=await page.locator('.os-pr-frame').evaluate(e=>e.getBoundingClientRect().width);
  await page.getByRole('button',{name:'收起列表'}).click();
  await page.waitForTimeout(50);
  const w1=await page.locator('.os-pr-frame').evaluate(e=>e.getBoundingClientRect().width);
  assert.ok(w1>w0+150,`收起列表后屏幕应变宽：${w0} → ${w1}`);
  assert.equal(await page.evaluate(()=>v.plugin.data.practiceWide),true);
  await page.getByRole('button',{name:'展开列表'}).click();

  // ---- 铺满（7.8.1）：没点过「退出铺满」就是铺满。屏幕盖住整个工作台，顶上一条细栏，底下让出 Obsidian 状态栏那么高；
  //      切换只换样式、不重载页面；Esc 退出（焦点在页面里也算：桥接把页面没用掉的 Esc 转出来）；细栏的下拉换页；换到别的页就收起。 ----
  await page.setViewportSize({width:1415,height:786});
  await page.evaluate(()=>{const sb=document.createElement('div');sb.className='status-bar fixture-status';sb.style.cssText='position:fixed;right:0;bottom:0;width:260px;height:30px;background:#ccc;z-index:50';document.body.append(sb);});
  await page.evaluate(async()=>{delete v.plugin.data.practiceFull;await v.refresh(true);});await ready();
  const full=()=>page.evaluate(()=>{
    const q=s=>document.querySelector(s),box=s=>q(s).getBoundingClientRect(),root=q('.os-root'),r=box('.os-root'),f=box('.os-pr-frame'),h=box('.os-pr-head'),t=box('.os-pr-tools'),sb=box('.fixture-status');
    return {on:root.classList.contains('is-pr-full'),rail:getComputedStyle(q('.os-rail')).display,header:getComputedStyle(q('.os-header')).display,list:getComputedStyle(q('.os-pr-list')).display,
      inset:[f.left-r.left,r.right-f.right].map(Math.round),frame:[f.width,f.height].map(Math.round),root:[r.width,r.height].map(Math.round),
      bar:{top:Math.round(h.top-r.top),gap:Math.round(f.top-h.bottom),height:Math.round(h.height)},foot:Math.round(r.bottom-f.bottom),status:Math.round(sb.height),
      toolsRight:Math.round(t.right),rootRight:Math.round(r.right),switcher:q('.os-pr-switch').value,exit:getComputedStyle(q('.os-pr-exit')).display,
      exitBox:(()=>{const e=box('.os-pr-exit');return {left:Math.round(e.left),right:Math.round(e.right),top:Math.round(e.top-r.top)};})(),headRight:Math.round(h.right)};
  });
  let fl=await full();
  assert.ok(fl.on,`没点过退出铺满：默认铺满 ${JSON.stringify(fl)}`);
  assert.deepEqual([fl.rail,fl.header,fl.list],['none','none','none'],'左栏、页头、练习列表都让出来');
  assert.deepEqual(fl.inset,[0,0],`屏幕贴着工作台的左右两边：${JSON.stringify(fl)}`);
  assert.equal(fl.frame[0],fl.root[0],'屏幕和工作台一样宽');
  assert.ok(fl.bar.top===0&&fl.bar.gap===0&&fl.bar.height>=34&&fl.bar.height<=40,`细栏在顶上一行，屏幕紧贴在它下面：${JSON.stringify(fl.bar)}`);
  assert.equal(fl.foot,fl.status,`屏幕底下让出状态栏那么高，不多不少：${JSON.stringify(fl)}`);
  assert.equal(fl.bar.height+fl.frame[1]+fl.foot,fl.root[1],'屏幕吃掉细栏和状态栏以外的全部高度');
  assert.ok(fl.toolsRight<=fl.exitBox.left,`工具在退出按钮左边：${JSON.stringify(fl)}`);
  assert.ok(fl.exitBox.right<=fl.rootRight&&fl.headRight-fl.exitBox.right<=12&&fl.exitBox.top<10,`退出铺满在右上角：${JSON.stringify(fl.exitBox)}`);
  assert.equal(fl.switcher,'静力学限时练','下拉停在这一页');
  assert.notEqual(fl.exit,'none');
  await page.screenshot({path:path.join(out,'practice-full-1415.png')});
  // 退出、再铺满：只换样式，iframe 还是那一个，页面里的东西还在（页面里记个号，重载了就没了）。
  const frameEl=await page.locator('.os-pr-iframe').elementHandle();
  await inner().evaluate(()=>{window.__stillHere=1;});
  await page.getByRole('button',{name:'退出铺满'}).click();
  fl=await full();
  assert.ok(!fl.on&&fl.rail!=='none'&&fl.exit==='none','退出铺满：工作台回来，细栏的退出按钮藏起来');
  assert.equal(await page.evaluate(()=>v.plugin.data.practiceFull),false,'退出记住');
  assert.equal(await page.evaluate(()=>v.exitPracticeFull()),false,'没铺满时 Esc 不接手');
  await page.getByRole('button',{name:'铺满',exact:true}).click();
  assert.ok((await full()).on);
  assert.equal(await page.evaluate(()=>v.plugin.data.practiceFull),true);
  assert.ok(await page.evaluate(f=>f.isConnected,frameEl),'切换铺满不换 iframe');
  assert.equal(await inner().evaluate(()=>window.__stillHere),1,'切换铺满不重载页面');
  await page.locator('.os-pr-back-exit').click();
  assert.ok(!(await full()).on, '标题栏返回退出铺满');
  assert.equal(await page.evaluate(()=>nativeBackClicks), 0, '退出铺满不触发历史导航');
  assert.equal(await inner().evaluate(()=>window.__stillHere),1, '返回退出不重载题目');
  assert.equal(await page.locator('.view-header-nav-buttons .clickable-icon').first().getAttribute('aria-disabled'), 'true');
  await page.locator('.view-header-nav-buttons .clickable-icon').first().dispatchEvent('click');
  assert.equal(await page.evaluate(()=>nativeBackClicks), 1, '普通状态恢复宿主导航');
  await page.evaluate(()=>v.togglePracticeFull());
  await page.locator('.os-pr-back-exit').focus();
  await page.keyboard.press('Enter');
  assert.ok(!(await full()).on, '键盘返回退出铺满');
  await page.evaluate(()=>v.togglePracticeFull());
  // 焦点在页面里按 Esc：桥接转出来，退出铺满。
  await inner().locator('#n').click();
  await page.keyboard.press('Escape');
  await page.waitForFunction(()=>!document.querySelector('.os-root').classList.contains('is-pr-full'),null,{timeout:3000});
  assert.equal(await inner().evaluate(()=>window.__stillHere),1);
  // 工作台里的 Esc（main.js 的按键作用域）调的是这个。
  await page.evaluate(()=>v.togglePracticeFull());
  assert.equal(await page.evaluate(()=>v.exitPracticeFull()),true);
  assert.ok(!(await full()).on);
  await page.evaluate(()=>v.togglePracticeFull());
  // 细栏的下拉换页：还是铺满。
  if(real){
    await page.locator('.os-pr-switch').selectOption('数学分析II应试模板');
    await page.waitForFunction(()=>v.practiceState?.key==='数学分析II应试模板'&&document.querySelector('.os-pr-switch')?.value==='数学分析II应试模板',null,{timeout:5000});
    await ready();
    assert.ok((await full()).on,'换页以后还是铺满');
    await page.locator('.os-pr-switch').selectOption('静力学限时练');
    await page.waitForFunction(()=>v.practiceState?.key==='静力学限时练',null,{timeout:5000});await ready();
  }
  // 真的互动题组（项目里静力学的最新成品，标题最长）：铺满时页面走它的一屏版式，整页不滚——工作台的铺满和题组的版式接得上。
  const kitDir=path.resolve(__dirname,'../../../互动题组/057274 静力学互动题组/成品');
  const kitName=fs.existsSync(kitDir)?fs.readdirSync(kitDir).filter(n=>/\.html$/.test(n)).sort().pop():'';
  if(kitName){
    const kitHtml=fs.readFileSync(path.join(kitDir,kitName),'utf8');
    await page.evaluate(async({kitHtml,kitName})=>{
      const extra=practiceModel.pickPages([{project:'057274 静力学互动题组',name:kitName,abs:'X:/项目/057274/成品/'+kitName,mtime:3,size:kitHtml.length}]);
      window.kitKey=extra[0].key;window.kitScan=practiceStore.scanPages;window.kitRead=practiceStore.readHtml;
      practiceStore.scanPages=async(...a)=>[...(await kitScan(...a)),...extra];
      practiceStore.readHtml=async(pl,pg)=>pg.key===kitKey?kitHtml:kitRead(pl,pg);
      v.practiceState.key=kitKey;await v.refresh(true);
    },{kitHtml,kitName});
    await ready();await page.waitForTimeout(900);
    // 只查外壳无关的：各课外壳各自独立、换代也换类名（原来查 .zt-cols 三栏，静力 v2 改 .st-main 后就断了）。各课自己的版式由各课内核的量尺管。
    const fit=await inner().evaluate(()=>({scroll:document.documentElement.scrollHeight-innerHeight,size:[innerWidth,innerHeight],text:document.body.innerText.length,los:!!window.LOS}));
    assert.ok(fit.text>200&&fit.los,`题组页面画出来了：${JSON.stringify(fit)}`);
    assert.equal(fit.scroll,0,`铺满时题组整页不滚：${JSON.stringify(fit)}`);
    assert.ok((await full()).on);
    // 换页下拉：名字长（页面报过「静力学与结构力学 · 约束与反力：撤荷载、撤支座」，超过第一版 300px 的上限）也整个露出来。
    // 题组 v2 的标题短了，真页面撑不到这个长度，所以把这个长名字写进选项里量。
    await page.evaluate(async()=>{await v.refresh(true);});await ready();await page.waitForTimeout(900);
    const pick=await page.evaluate(()=>{const s=document.querySelector('.os-pr-switch');s.selectedOptions[0].textContent='静力学与结构力学 · 约束与反力：撤荷载、撤支座';const cs=getComputedStyle(s),probe=document.createElement('span');
      probe.style.cssText=`position:absolute;visibility:hidden;white-space:nowrap;font:${cs.font}`;probe.textContent=s.selectedOptions[0].textContent;document.body.append(probe);
      const need=probe.getBoundingClientRect().width;probe.remove();
      return {text:s.selectedOptions[0].textContent,need:Math.ceil(need),room:Math.floor(s.clientWidth-parseFloat(cs.paddingLeft)-parseFloat(cs.paddingRight))};});
    assert.ok(pick.need>260,`这个长名字比第一版留给字的 260px（300 减左右内边距）还长：${JSON.stringify(pick)}`);
    assert.ok(pick.room+1>=pick.need,`换页下拉放得下整个名字（差 1px 以内算取整误差）：${JSON.stringify(pick)}`);
    await page.screenshot({path:path.join(out,'practice-full-kit-1415.png')});
    await page.evaluate(async()=>{practiceStore.scanPages=kitScan;practiceStore.readHtml=kitRead;v.practiceState.key='静力学限时练';v.plugin.data.practiceKey='静力学限时练';await v.refresh(true);});await ready();
  }
  // 换到别的页收起，回来又铺满。
  await page.evaluate(()=>v.setTab('today'));
  assert.equal(await page.evaluate(()=>document.querySelector('.os-root').classList.contains('is-pr-full')),false,'换到今日页：不铺满');
  await page.evaluate(()=>v.setTab('practice'));await ready();
  assert.ok((await full()).on,'回到练习页：还是铺满');
  // 状态栏不压着工作台（比如工作台分屏在左边）：屏幕一直到底。
  await page.evaluate(()=>document.querySelector('.fixture-status').remove());await page.setViewportSize({width:1416,height:786});await page.waitForTimeout(150);
  assert.equal(await page.evaluate(()=>{const r=document.querySelector('.os-root').getBoundingClientRect(),f=document.querySelector('.os-pr-frame').getBoundingClientRect();return Math.round(r.bottom-f.bottom);}),0,'没有状态栏压着：屏幕到底');
  await page.evaluate(async()=>{v.plugin.data.practiceFull=false;await v.refresh(true);});await ready();

  // ---- 窄屏：列表和页面二选一 ----
  await page.setViewportSize({width:600,height:860});await page.evaluate(()=>v.refresh(true));await ready();
  assert.equal(await page.locator('.os-pr-list').isVisible(),false,'选中了页面：窄屏只显示页面');
  await page.getByRole('button',{name:'← 全部练习'}).click();
  assert.equal(await page.locator('.os-pr-list').isVisible(),true);
  await page.screenshot({path:path.join(out,'practice-600.png')});
  await page.setViewportSize({width:1440,height:900});

  // ---- 课程主页：练习块；点进去回得来 ----
  await page.evaluate(async()=>{v.learnState={course:'057274',later:false};await v.setTab('courses');});
  const block=page.locator('.os-learn-block.is-practice');
  await block.waitFor();
  assert.match(await block.innerText(),/静力学限时练[\s\S]*练过 1\/5 · 错题 1[\s\S]*待练 1/);
  await page.screenshot({path:path.join(out,'practice-course-home-1440.png')});
  await block.locator('.os-learn-practice').click();
  await ready();
  assert.equal(await page.evaluate(()=>[v.tab,v.practiceState.key].join(' ')),'practice 静力学限时练');
  assert.match(await page.locator('.os-course-return').innerText(),/静力学/);

  // ---- 今日页：还欠什么里有这一页；学习进展：页头和下一步 ----
  await page.evaluate(()=>v.setTab('today'));
  const debt=await page.evaluate(()=>v.todayPrep.data.debts.filter(r=>r.kind==='practice').map(r=>[r.text,r.pill[0]]));
  assert.deepEqual(debt.find(r=>r[0]==='静力学限时练'),['静力学限时练','错题 1']);
  await page.evaluate(async()=>{v.outcomeState={course:'057274',path:''};await v.setTab('outcomes');});
  const prog=await page.evaluate(()=>{const c=v.progressPrep.byId.get('057274');return {practice:c.practice,next:c.next};});
  assert.equal(prog.practice.wrong,1);
  if(prog.next?.kind==='practice')assert.equal(prog.next.label,'重做错题 1');
  assert.match(await page.locator('.os-learn-facts').innerText(),/练习 1\/5 · 错题 1/);
  await checkEmptyCatalog();
  console.log('练习页：八门课顺序、空课程占位、受限 iframe、令牌、深浅色、存档与进度、链接与导出、收起列表、铺满、窄屏、课程主页 / 今日页 / 学习进展联动全部通过。');

  async function checkEmptyCatalog(){
  // 没有任何成品时仍显示八门课；覆盖上次收起列表、铺满和手机详情的遗留状态。
  await page.evaluate(async()=>{
    practiceStore.scanPages=async()=>[];
    v.plugin.data.practiceWide=true;v.plugin.data.practiceFull=true;
    v.practiceState.mobileDetail=true;
    // 接在学习进展那段后面跑时当前不在练习页：先切回来，否则刷新的是别的页。
    if(v.tab==='practice')await v.refresh(true);else await v.setTab('practice');
  });
  assert.deepEqual(await page.locator('.os-pr-group-title').allTextContents(),expectedGroups);
  assert.deepEqual(await page.locator('.os-pr-group-count').allTextContents(),Array(8).fill('待添加'));
  assert.equal(await page.locator('.os-pr-iframe').count(),0);
  assert.equal(await page.locator('.os-pr-list').isVisible(),true);
  await page.locator('.os-pr-course[data-course="060110"] summary').click();
  await page.screenshot({path:path.join(out,'practice-placeholders-1440.png')});
  await page.evaluate(()=>document.body.classList.add('theme-dark'));
  await page.screenshot({path:path.join(out,'practice-placeholders-dark-1440.png')});
  await page.setViewportSize({width:600,height:860});
  assert.equal(await page.locator('.os-pr-list').isVisible(),true,'窄屏无成品时显示课程占位');
  assert.equal(await page.locator('.os-pr-entry').count(),0);
  await page.screenshot({path:path.join(out,'practice-placeholders-600.png')});
  }
};
