const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const legibility=require('./legibility.cjs');
// 朗读页（7.6.0）：左栏「课表」下面的「朗读」，页面是 l-os-reader 的 renderPanel 画的。
// 插件走真的 main.js / panel.js / core/player.js，只把 Obsidian 外壳和系统语音换成桩：
// speak 只记下交过去的句子，onend 由这里手动触发，等于「这一句读完了」。
// 朗读稿（7.6.2）：库里那篇真的讲稿，加两篇夹具——一篇三句的短稿、一篇缺标记读不了的。
module.exports=async function readerChecks(page,out){
  const root=path.resolve(__dirname,'..'),src=f=>fs.readFileSync(path.join(root,'l-os-reader',f),'utf8');
  const DIR='03 知识库/语音讲稿/',realName='057274 静力学与结构力学/静力学 01 · 先看受力，再算平衡.md';
  const scriptFiles=[
    {path:DIR+realName,content:fs.readFileSync(path.join(root,'..',DIR,realName),'utf8')},
    {path:DIR+'057274 静力学与结构力学/静力学 02 · 力偶.md',fm:{title:'静力学 02 · 力偶'},content:'# 静力学 02\n\n说明不念。\n\n<!-- narration:start -->\n## 力偶。\n短稿第二句。短稿第三句。\n<!-- narration:end -->\n\n- [[来源]]'},
    {path:DIR+'086552 电工学/电工 01 · 基尔霍夫.md',content:'# 还没写标记\n\n正文。'},
  ].map((f,i)=>({...f,basename:f.path.split('/').pop().replace(/\.md$/,''),extension:'md',stat:{mtime:1000+i}}));
  const shots=path.join(out,'reader');fs.mkdirSync(shots,{recursive:true});
  await page.setViewportSize({width:1440,height:900});await page.evaluate(()=>document.body.className='');
  await page.addStyleTag({content:src('styles.css')});
  await page.evaluate(()=>{
    window.spoken=[];
    const voices=[{name:'Microsoft Xiaoxiao',lang:'zh-CN',localService:true,voiceURI:'xiaoxiao'},{name:'Google 普通话',lang:'zh-CN',localService:false,voiceURI:'google'}];
    Object.defineProperty(window,'speechSynthesis',{configurable:true,value:{getVoices:()=>voices,speak:u=>window.spoken.push(u),cancel(){},addEventListener(){},removeEventListener(){}}});
    Object.defineProperty(window,'SpeechSynthesisUtterance',{configurable:true,value:class{constructor(text){this.text=text;}}});
    window.readerObsidian={
      Plugin:class{constructor(){this.app=window.readerApp;}async loadData(){return window.readerData||null;}async saveData(d){window.readerData=JSON.parse(JSON.stringify(d));}registerView(){}registerEvent(){}addCommand(c){(window.readerCommands||=[]).push(c);}register(fn){(window.readerCleanups||=[]).push(fn);}},
      ItemView:class{},Notice:class{constructor(t){window.lastNotice=t;}},
      setIcon(e,name){e.dataset.icon=name;const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 24 24');e.append(svg);},
    };
  });
  await page.evaluate(files=>{
    window.readerFiles=files;const handlers=window.readerHandlers={};
    window.readerApp={plugins:v.plugin.app.plugins,metadataCache:{getFileCache:f=>({frontmatter:f.fm||{}})},
      vault:{getMarkdownFiles:()=>readerFiles,cachedRead:async f=>f.content,on:(name,fn)=>{(handlers[name]||=[]).push(fn);return{name};}},
      workspace:{onLayoutReady:fn=>fn(),openLinkText:p=>{window.openedScript=p;},getLeavesOfType:()=>[],detachLeavesOfType(){}}};
    window.fireVault=(name,file,old)=>{for(const fn of handlers[name]||[])fn(file,old);};
  },scriptFiles);
  await page.addScriptTag({content:`window.readerScripts=(()=>{const module={exports:{}};${src('core/scripts.js')};return module.exports;})();`});
  await page.addScriptTag({content:`window.readerPlayer=(()=>{const module={exports:{}};${src('core/player.js')};return module.exports;})();`});
  await page.addScriptTag({content:`window.readerPanel=(()=>{const module={exports:{}};const require=n=>n==='obsidian'?window.readerObsidian:n.includes('shared/dom')?window.domModule:window.readerPlayer;${src('panel.js')};return module.exports;})();`});
  await page.addScriptTag({content:`window.LOSReader=(()=>{const module={exports:{}};const require=n=>n==='obsidian'?window.readerObsidian:n.includes('panel')?window.readerPanel:n.includes('scripts')?window.readerScripts:window.readerPlayer;${src('main.js')};return module.exports;})();`});
  await page.evaluate(async()=>{
    window.reader=new LOSReader();await reader.onload();await new Promise(r=>setTimeout(r,50));
    const plugins=v.plugin.app.plugins,get=plugins.getPlugin;window.readerGet=get;
    plugins.getPlugin=id=>id==='l-os-reader'?window.reader:get(id);
    await v.setTab('reader');
  });
  const kicker=()=>page.locator('.osr-kicker').innerText();
  const rows=()=>page.evaluate(()=>[...document.querySelectorAll('.osr-script')].map(r=>[r.querySelector('.osr-script-title').textContent,r.querySelector('.osr-script-state').textContent]));
  const row=title=>page.locator('.osr-script',{hasText:title});
  const tab=name=>page.locator('.osr-tabs button',{hasText:name});
  const chip=name=>page.locator('.osr-course',{hasText:name});
  const onend=()=>page.evaluate(()=>spoken.at(-1).onend());

  // ---- 入口：左栏最后一项，在课表下面；不再有功能区图标 ----
  {
    const nav=await page.evaluate(()=>[...document.querySelectorAll('.os-nav-button')].map(b=>[b.title,b.classList.contains('is-active')]));
    assert.deepEqual(nav.slice(-2).map(([t])=>t),['课表','朗读'],'朗读在左栏课表下面');
    assert.equal(nav.at(-1)[1],true,'朗读页时左栏「朗读」是选中项');
    assert.equal(await page.locator('.os-heading h1').textContent(),'背景朗读');
    assert.equal(await page.locator('.os-page-status').textContent(),'3 篇朗读稿');
    assert.ok(await page.evaluate(()=>readerCommands.some(c=>c.id==='open')&&readerCommands.some(c=>c.id==='toggle')),'命令还在');
  }
  // ---- 空：播放按不动，大字是提示 ----
  assert.equal(await page.locator('.osr-play').isDisabled(),true);
  assert.equal(await page.locator('.osr-seek').getAttribute('aria-disabled'),'true','没内容时进度条拖不动');
  assert.equal(await kicker(),'还没有内容');
  assert.ok(await page.locator('.osr-line.is-placeholder').count());
  // 朗读稿按课分开：上面一排课程，一次只列一门课；读不了的那篇写原因
  assert.deepEqual(await page.evaluate(()=>[...document.querySelectorAll('.osr-course')].map(c=>[c.firstChild.textContent,c.lastChild.textContent,c.classList.contains('is-active')])),[['静力学与结构力学','2',true],['电工学','1',false]]);
  assert.deepEqual(await rows(),[['静力学 01 · 先看受力，再算平衡','没听过'],['静力学 02 · 力偶','没听过']]);
  await chip('电工学').click();
  assert.deepEqual(await rows(),[['电工 01 · 基尔霍夫','读不了']]);
  assert.match(await row('电工 01').locator('.osr-script-meta').textContent(),/narration/);
  await chip('静力学').click();
  assert.equal(await tab('朗读稿').textContent(),'朗读稿 3');
  assert.equal(await page.locator('.osr-source-title').textContent(),'还没选朗读稿');
  await page.screenshot({path:path.join(shots,'reader-empty-1440.png')});

  // ---- 填内容：句数、时长、页头跟着变，自动保存 ----
  const text='第一句，先把背景朗读放到工作台里。第二句，课表下面就是它！第三句：语速和音量在下一句生效。\n第四句是新的一段；第五句结束。';
  await tab('手动文本').click();
  assert.equal(await page.locator('.osr-list').isVisible(),false,'手动文本分段里不显示列表');
  await page.locator('.osr-textarea').fill(text);
  assert.equal(await page.locator('.osr-source-title').textContent(),'手动文本');
  assert.match(await page.locator('.osr-count').textContent(),/^5 句 · (不到 1 分钟|约 \d+ 分钟)$/);
  assert.match(await page.locator('.os-page-status').textContent(),/^手动文本 · 5 句 · /,'页头状态行跟着内容走');
  assert.equal(await page.evaluate(async()=>{await reader.saving;return readerData.text;}),text,'文本存进插件数据');
  assert.equal(await kicker(),'待播放 · 共 5 句');

  // ---- 播放：交给系统语音的是第一句；后台刷新不拆面板 ----
  await page.locator('.osr-play').click();
  assert.equal(await kicker(),'正在朗读 · 第 1 / 5 句');
  assert.equal(await page.locator('.osr-play').getAttribute('aria-label'),'暂停');
  assert.equal(await page.evaluate(()=>spoken.at(-1).text),'第一句，先把背景朗读放到工作台里。');
  assert.equal(await page.evaluate(()=>spoken.at(-1).voice?.voiceURI),'xiaoxiao','默认取本机中文音色');
  assert.ok(await page.locator('.osr.is-playing').count());
  assert.match(await page.locator('.osr-next').textContent(),/^下一句 · 第二句/);
  {
    const kept=await page.evaluate(async()=>{const box=document.querySelector('.osr-textarea');await v.refresh();await v.refresh();return box===document.querySelector('.osr-textarea')&&box.isConnected&&reader.mounts.size===1;});
    assert.equal(kept,true,'后台刷新不重画朗读页（文本框还是原来那个，挂载点只有一个）');
  }
  await page.evaluate(()=>spoken.at(-1).onend());
  assert.equal(await kicker(),'正在朗读 · 第 2 / 5 句');
  assert.equal(await page.locator('.osr-line').textContent(),'第二句，课表下面就是它！');
  assert.ok(await page.evaluate(()=>parseFloat(document.querySelector('.osr-progress-fill').style.width)>0),'进度条在走');
  await page.locator('.osr-round[aria-label="下一句"]').click();
  assert.equal(await kicker(),'正在朗读 · 第 3 / 5 句');
  await page.locator('.osr-round[aria-label="上一句"]').click();
  assert.equal(await kicker(),'正在朗读 · 第 2 / 5 句');
  // ---- 拖进度条：拖的时候大字换成要跳到的那句、不出声；松手从那一句接着读 ----
  {
    const bar=await page.locator('.osr-progress').boundingBox(),y=bar.y+bar.height/2,x=f=>bar.x+bar.width*f;
    const before=await page.evaluate(()=>spoken.length);
    await page.mouse.move(x(.1),y);await page.mouse.down();
    assert.ok(await page.locator('.osr-seek.is-dragging').count(),'按下进入拖动');
    await page.mouse.move(x(.45),y,{steps:4});
    assert.equal(await kicker(),'跳到 · 第 3 / 5 句');
    assert.equal(await page.locator('.osr-line').textContent(),'第三句：语速和音量在下一句生效。','拖动时大字先换成那一句');
    assert.equal(await page.evaluate(()=>spoken.length),before,'拖动途中不出声');
    assert.ok(await page.locator('.osr-thumb').evaluate(e=>getComputedStyle(e).opacity==='1'),'拖动时露出圆钮');
    await page.screenshot({path:path.join(shots,'reader-seek-drag-1440.png')});
    await page.mouse.move(x(.7),y,{steps:3});await page.mouse.up();
    assert.equal(await kicker(),'正在朗读 · 第 4 / 5 句');
    assert.equal(await page.evaluate(n=>[spoken.length-n,spoken.at(-1).text].join('|'),before),'1|第四句是新的一段；','松手只交一句：跳到的那一句');
    assert.equal(await page.locator('.osr-seek').getAttribute('aria-valuetext'),'第 4 句，共 5 句');
    // 点一下也算：直接跳到点的那一格
    await page.mouse.click(x(.05),y);
    assert.equal(await kicker(),'正在朗读 · 第 1 / 5 句');
    // 键盘：End 末句，Home 首句，→ 下一句
    await page.locator('.osr-seek').focus();await page.keyboard.press('End');
    assert.equal(await kicker(),'正在朗读 · 第 5 / 5 句');
    await page.keyboard.press('Home');await page.keyboard.press('ArrowRight');
    assert.equal(await kicker(),'正在朗读 · 第 2 / 5 句');
  }
  await page.screenshot({path:path.join(shots,'reader-playing-1440.png')});

  // ---- 暂停、继续 ----
  await page.locator('.osr-play').click();
  assert.equal(await kicker(),'已暂停 · 第 2 / 5 句');
  assert.equal(await page.locator('.osr-play').getAttribute('aria-label'),'继续');
  await page.locator('.osr-play').click();
  assert.equal(await page.evaluate(()=>spoken.at(-1).text),'第二句，课表下面就是它！','继续从这一句开头读');

  // ---- 定时停止：选中的那一档保持选中，页头写几点停；「不定时」取消 ----
  await page.locator('.osr-segments button',{hasText:'30 分'}).click();
  assert.equal(await page.locator('[aria-label="定时停止"] button.is-active').textContent(),'30 分');
  assert.match(await page.locator('.osr-field-value').last().textContent(),/^\d\d:\d\d 停 · 还剩 30 分$/);
  assert.match(await page.locator('.os-page-status').textContent(),/\d\d:\d\d 自动停止/);
  await page.locator('.osr-segments button',{hasText:'不定时'}).click();
  assert.equal(await page.locator('[aria-label="定时停止"] button.is-active').textContent(),'不定时');
  assert.doesNotMatch(await page.locator('.os-page-status').textContent(),/自动停止/);

  // ---- 读完以后 · 重读这篇：最后一句的「下一句」是回到开头 ----
  assert.equal(await page.locator('[aria-label="读完以后"] button.is-active').textContent(),'下一篇','默认读完接下一篇');
  assert.equal(await page.locator('.osr-field-value').nth(3).textContent(),'手动文本读完就停');
  await page.locator('[aria-label="读完以后"] button',{hasText:'重读这篇'}).click();
  assert.equal(await page.evaluate(()=>[reader.settings.after,reader.player.options.loop].join()),'loop,true');
  for(let i=0;i<3;i++)await page.evaluate(()=>spoken.at(-1).onend());
  assert.equal(await kicker(),'正在朗读 · 第 5 / 5 句');
  assert.equal(await page.locator('.osr-next').textContent(),'下一句 · 回到开头');
  await page.evaluate(()=>spoken.at(-1).onend());
  assert.equal(await kicker(),'正在朗读 · 第 1 / 5 句','循环：读完从头开始');

  // ---- 语速、音色 ----
  await page.locator('.osr-range').first().evaluate(e=>{e.value='1.4';e.dispatchEvent(new Event('input',{bubbles:true}));});
  assert.equal(await page.locator('.osr-field-value').nth(1).textContent(),'1.4 倍');
  assert.equal(await page.evaluate(()=>reader.player.options.rate),1.4,'语速在下一句生效');
  await page.locator('.osr-select').selectOption('google');
  assert.equal(await page.evaluate(()=>reader.player.options.voice.voiceURI),'google');
  assert.match(await page.locator('.osr-select option[value="google"]').textContent(),/联网$/);

  // ---- 朗读稿：点一篇就换过去，正在读就接着读 ----
  await page.locator('[aria-label="读完以后"] button',{hasText:'下一篇'}).click();
  await tab('朗读稿').click();
  await row('静力学 01').click();
  const total01=await page.evaluate(()=>reader.player.parts.length);
  assert.ok(total01>40,'真讲稿分出几十句');
  assert.equal(await kicker(),`正在朗读 · 第 1 / ${total01} 句`);
  assert.equal(await page.evaluate(()=>spoken.at(-1).text),'第一段。','读的是标记之间的正文，标题井号去掉了');
  assert.equal(await page.locator('.osr-source-course').textContent(),'静力学与结构力学');
  assert.equal(await page.locator('.osr-source-title').textContent(),'静力学 01 · 先看受力，再算平衡');
  assert.match(await page.locator('.os-page-status').textContent(),/^静力学 01 · 先看受力，再算平衡 · \d+ 句 · 约 \d+ 分钟 · 读完接下一篇$/);
  assert.deepEqual((await rows()).map(r=>r[1]),['正在读','没听过']);
  assert.ok(await chip('静力学').evaluate(e=>e.classList.contains('is-playing-course')),'正在读的那门课有个圆点');
  assert.equal(await page.locator('.osr-textarea').inputValue(),text,'手动文本还在，没被讲稿覆盖');
  assert.equal(await page.locator('.osr-field-value').nth(3).textContent(),'接「静力学 02 · 力偶」');
  assert.ok(!(await page.evaluate(()=>reader.player.parts.join(''))).includes('http'),'参考资料不念');
  await page.locator('.osr-link',{hasText:'打开稿件'}).click();
  assert.equal(await page.evaluate(()=>window.openedScript),DIR+realName);
  await page.screenshot({path:path.join(shots,'reader-script-1440.png')});
  // 读完自动接下一篇：跳到最后一句，最后一句的「下一篇」写着标题；读完就换过去接着读
  await page.locator('.osr-seek').focus();await page.keyboard.press('End');
  assert.equal(await page.locator('.osr-next').textContent(),'下一篇 · 静力学 02 · 力偶');
  await onend();await page.waitForTimeout(50);
  assert.equal(await page.locator('.osr-source-title').textContent(),'静力学 02 · 力偶','读完接下一篇');
  assert.equal(await kicker(),'正在朗读 · 第 1 / 3 句');
  assert.equal(await page.evaluate(()=>spoken.at(-1).text),'力偶。');
  assert.deepEqual((await rows()).map(r=>r[1]),['听完了','正在读']);
  // 每篇记着听到哪：02 读到第 2 句时换回 01（听完了的从头），再换回来接着第 2 句
  await onend();
  await row('静力学 01').click();
  assert.equal(await kicker(),`正在朗读 · 第 1 / ${total01} 句`);
  assert.equal((await rows())[1][1],'听到 2 / 3');
  await row('静力学 02').click();
  assert.equal(await kicker(),'正在朗读 · 第 2 / 3 句','换回来从上次听到的那句接着读');
  await page.evaluate(()=>reader.persist());
  assert.equal(await page.evaluate(async()=>{await reader.saving;return [readerData.sourcePath.split('/').pop(),readerData.positions[readerData.sourcePath],readerData.finished[Object.keys(readerData.finished)[0]]?'done':''].join('|');}),'静力学 02 · 力偶.md|1|done','进度存进插件数据');
  // 稿件在读的时候被改了：句子换新的，位置不动
  await page.evaluate(()=>{const f=readerFiles[1];f.content=f.content.replace('短稿第三句。','改过的第三句。再加一句。');f.stat={mtime:9999};fireVault('modify',f);});
  await page.waitForTimeout(450);
  assert.equal(await kicker(),'正在朗读 · 第 2 / 4 句');
  await onend();
  assert.equal(await page.evaluate(()=>spoken.at(-1).text),'改过的第三句。','下一句从新稿里取');
  // 讲稿目录里新放一篇：列表自己多一行
  await page.evaluate(()=>{const f={path:'03 知识库/语音讲稿/057274 静力学与结构力学/静力学 03 · 桁架.md',basename:'静力学 03 · 桁架',extension:'md',stat:{mtime:5},content:'<!-- narration:start -->\n桁架第一句。\n<!-- narration:end -->'};readerFiles.push(f);fireVault('create',f);});
  await page.waitForTimeout(450);
  assert.deepEqual((await rows()).map(r=>r[0]),['静力学 01 · 先看受力，再算平衡','静力学 02 · 力偶','静力学 03 · 桁架']);
  // 这门课最后一篇读完就停，不跳进别的课
  await row('静力学 03').click();
  assert.equal(await page.locator('.osr-field-value').nth(3).textContent(),'这门课最后一篇');
  await onend();
  assert.equal(await page.evaluate(()=>[reader.player.state,reader.current().title,window.lastNotice].join('|')),'idle|静力学 03 · 桁架|背景朗读：这门课的朗读稿读完了。');
  await chip('电工学').click();await row('电工 01').click();
  assert.match(await page.evaluate(()=>window.lastNotice),/这篇读不了/);
  await chip('静力学').click();
  // 重启：接上次那篇、那一句
  await row('静力学 02').click();await page.locator('.osr-seek').focus();await page.keyboard.press('End');
  await page.evaluate(()=>reader.persist());
  assert.equal(await page.evaluate(async()=>{await reader.saving;const r=new LOSReader();await r.onload();await new Promise(x=>setTimeout(x,30));const out=[r.current()?.title,r.player.index,r.player.state].join('|');r.player.dispose();return out;}),'静力学 02 · 力偶|3|idle','重启后接上次那篇、那一句，不自动出声');
  // 手动文本分段：「读这段文字」换回手动文本
  await tab('手动文本').click();
  await page.locator('.osr-link',{hasText:'读这段文字'}).click();
  assert.equal(await page.locator('.osr-source-title').textContent(),'手动文本');
  await tab('朗读稿').click();
  await row('静力学 01').click();await page.locator('.osr-play').click();
  assert.equal(await page.evaluate(()=>reader.player.state),'playing');

  // ---- 切到别的页：照样在读；回来面板重建，挂载点不累积 ----
  const kickerBefore=await kicker();
  await page.evaluate(()=>v.setTab('schedule'));
  assert.equal(await page.evaluate(()=>[reader.player.state,reader.mounts.size].join()),'playing,0','离开朗读页不停');
  await page.evaluate(()=>v.setTab('reader'));
  assert.equal(await page.evaluate(()=>reader.mounts.size),1);
  assert.equal(await page.locator('.osr-textarea').inputValue(),text);
  assert.equal(await kicker(),kickerBefore);

  // ---- 可读性：八种背景 × 两套主题 ----
  {
    const {bad,worst}=legibility.report(await legibility.measure(page,{anchors:legibility.READER_ANCHORS,minAnchors:20}));
    assert.deepEqual(bad.map(r=>`${r.theme}/${r.backdrop}/${r.name} ${r.value.toFixed(2)}`),[],'朗读页可读性');
    console.log(`朗读页可读性：最难的一处 ${worst.name} = ${worst.value.toFixed(2)}`);
  }

  // ---- 版面：一门课十几篇时，宽屏整页不滚、列表在自己的块里滚、右栏一屏放下 ----
  await page.evaluate(()=>{for(let i=4;i<=15;i++){const f={path:`03 知识库/语音讲稿/057274 静力学与结构力学/静力学 ${String(i).padStart(2,'0')} · 夹具.md`,basename:`静力学 ${i} · 夹具`,extension:'md',stat:{mtime:i},content:'<!-- narration:start -->\n夹具一句。夹具两句。\n<!-- narration:end -->'};readerFiles.push(f);}fireVault('create',readerFiles.at(-1));});
  await page.waitForTimeout(450);
  assert.equal(await page.evaluate(()=>document.querySelectorAll('.osr-script').length),15);
  for(const [width,height,sideFits] of [[1440,900,true],[1280,720,true],[1100,720,true],[1100,640,false]]){
    await page.setViewportSize({width,height});await page.waitForTimeout(150);
    const m=await page.evaluate(()=>{const q=s=>document.querySelector(s);const host=q('.os-reader-host'),list=q('.osr-list'),side=q('.osr-side');
      return {host:[host.scrollHeight,host.clientHeight],list:[list.scrollHeight,list.clientHeight],side:[side.scrollHeight,side.clientHeight]};});
    assert.ok(m.host[0]<=m.host[1]+1,`${width}×${height}：整页不该滚 ${JSON.stringify(m)}`);
    assert.ok(m.list[0]>m.list[1]+20,`${width}×${height}：列表放不下时在自己的块里滚 ${JSON.stringify(m)}`);
    if(sideFits)assert.ok(m.side[0]<=m.side[1]+1,`${width}×${height}：右栏一屏放下，不滚 ${JSON.stringify(m)}`);
    console.log(`朗读页 ${width}×${height}：列表 ${m.list.join('/')}，右栏 ${m.side.join('/')}`);
  }
  await page.setViewportSize({width:1280,height:720});await page.waitForTimeout(150);
  await page.screenshot({path:path.join(shots,'reader-1280x720-list.png')});

  // ---- 版面：四种宽、两种高，不横向溢出，按钮不出框；宽屏两栏，760 以下一栏 ----
  for(const width of [1440,1100,700,420])for(const height of [900,640]){
    await page.setViewportSize({width,height});await page.waitForTimeout(150);
    const box=await page.evaluate(()=>{const r=s=>document.querySelector(s).getBoundingClientRect();const host=document.querySelector('.os-reader-host'),h=host.getBoundingClientRect();
      return {overflow:host.scrollWidth>host.clientWidth+1||document.querySelector('.os-root').scrollWidth>document.querySelector('.os-root').clientWidth+1,
        stage:r('.osr-stage'),side:r('.osr-side'),play:r('.osr-play'),now:r('.osr-now'),
        outside:[...document.querySelectorAll('.osr button,.osr select,.osr textarea')].filter(e=>{const a=e.getBoundingClientRect();return a.width&&(a.right>h.right+1||a.left<h.left-1);}).length};});
    assert.equal(box.overflow,false,`${width}×${height} 横向溢出`);assert.equal(box.outside,0,`${width}×${height} 有控件出框`);
    assert.ok(box.play.right<=box.now.right+1&&box.play.height>=(height<=820?35:38),`${width}×${height}：播放键在正在读那一条里`);
    if(width>=1100)assert.ok(box.side.left>=box.stage.right,`${width}：右栏在右边`);
    else assert.ok(box.side.top>=box.stage.bottom-1,`${width}：右栏挪到下面`);
    if(height===900)for(const theme of ['light','dark','wallpaper']){
      await page.evaluate(t=>{document.body.className=t==='dark'?'theme-dark':t==='wallpaper'?'os-wallpaper-on':'';
        if(t==='wallpaper')document.body.style.setProperty('--os-wallpaper','linear-gradient(#f8c8c4 0%,#f2b8b2 60%,#c64a3c 100%)');else document.body.style.removeProperty('--os-wallpaper');},theme);
      await page.waitForTimeout(120);await page.screenshot({path:path.join(shots,`reader-${width}-${theme}.png`)});
    }
  }
  await page.evaluate(()=>{document.body.className='';document.body.style.removeProperty('--os-wallpaper');});
  await page.setViewportSize({width:1440,height:900});

  // ---- 插件停用：一句空状态，不留按不动的按钮 ----
  await page.evaluate(async()=>{v.plugin.app.plugins.getPlugin=window.readerGet;await v.refresh();});
  assert.equal(await page.locator('.os-reader-host .os-empty strong').textContent(),'背景朗读插件未启用');
  assert.equal(await page.locator('.osr').count(),0);
  assert.equal(await page.locator('.os-page-status').textContent(),'背景朗读插件未启用');

  // 卸载：计时器、挂载点清干净
  await page.evaluate(()=>{const ws=v.plugin.app.workspace;ws.detachLeavesOfType??=()=>{};for(const fn of readerCleanups)fn();reader.onunload();});
  assert.equal(await page.evaluate(()=>[reader.player.state,reader.mounts.size].join()),'idle,0');
  await page.evaluate(()=>v.setTab('today'));
  console.log('朗读页：入口在课表下面、朗读稿（列表、换篇、记位置、接下一篇、改稿、新稿、重启接上）、空态、播放 / 暂停 / 跳句、后台刷新不重画、定时、循环、语速音色、切页不停、四种宽度、插件停用都通过。');
};
