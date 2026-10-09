const assert=require('node:assert/strict');
const path=require('node:path');
module.exports=async function summaryChecks(page,out){
  await page.evaluate(async()=>{
    const p=v.plugin,files=p.app.vault.getFiles();
    window.summaryFixtureOriginalRead=p.app.vault.cachedRead;
    window.summaryFixtureOriginalCache=p.app.metadataCache.getFileCache;
    const create=(name,course,body,date,time='')=>({path:`03 知识库/我的课程/2026-27/课堂笔记/${course}/${name}.md`,basename:name,extension:'md',body,date,time,stat:{mtime:1}});
    window.summaryFixtures=[
      create('2026-09-23 电工学','086552 电工学','# 电工学\n\n## 今日要点\n\n基尔霍夫定律描述节点电流和回路电压之间的关系。\n\n## 课后总结\n\n先统一电流参考方向，再列出方程。','2026-09-23','14:15–16:15'),
      create('2026-09-21 电工学','086552 电工学','# 电工学\n\n## 课堂记录\n\n电路基础。','2026-09-21','08:15–10:15'),
      Object.assign(create('2026-09-25 电工学','086552 电工学','# 电工学\n\n## 课堂记录\n\n### 戴维南等效\n\n### 诺顿等效\n\n正文。','2026-09-25','10:15–12:15'),{summary:'端口外看只剩 **$v_s$ 与 $R_s$**。',status:'predicted',room:'B.4.4'}),
      create('2026-09-22 流体力学与化工基础','089257 流体力学与化工基础','# 流体力学\n\n伯努利方程适用于沿流线的定常、不可压缩、无黏流动。\n\n## 易错点\n\n使用前检查条件。\n'+ '完整正文'.repeat(600),'2026-09-22'),
      create('未标日期','060112 化工过程计算','',''),
      create('_assets/附件说明','086552 电工学','不应出现','2026-09-24')
    ];files.push(...summaryFixtures);
    p.app.vault.cachedRead=async f=>summaryFixtures.includes(f)?f.body:summaryFixtureOriginalRead(f);
    p.app.metadataCache.getFileCache=f=>summaryFixtures.includes(f)?{frontmatter:{date:f.date,time:f.time,summary:f.summary,status:f.status,room:f.room}}:summaryFixtureOriginalCache(f);
    p.app.vault.getAbstractFileByPath=path=>files.find(f=>f.path===path);
    await v.setTab('summaries');
  });
  assert.equal(await page.locator('.os-summary-course').count(),3);
  assert.equal(await page.locator('.os-summary-row').count(),3);
  assert.equal(await page.locator('.os-nav-button.is-active .os-nav-label').innerText(),'总结笔记');
  assert.deepEqual(await page.locator('.os-summary-day').allInnerTexts(),['21','23','25']);
  assert.deepEqual(await page.locator('.os-summary-month').allInnerTexts(),['9 月','周一','9 月','周三','9 月','周五']);
  assert.deepEqual(await page.locator('.os-summary-note-date').allInnerTexts(),['08:15–10:15','14:15–16:15','10:15–12:15 · B.4.4\n预习稿']);
  // 摘要：属性优先，其次课后总结；都没有时留出待补位，不再截正文开头。
  assert.ok(await page.locator('.os-summary-abstract').nth(0).evaluate(e=>e.classList.contains('is-empty')));
  assert.match(await page.locator('.os-summary-abstract').nth(1).innerText(),/^先统一电流参考方向/);
  assert.match(await page.locator('.os-summary-abstract').nth(2).innerText(),/端口外看只剩 v_s 与 R_s/);
  assert.equal(await page.locator('.os-summary-abstract strong').count(),1);
  assert.equal(await page.locator('.os-summary-topics').nth(1).innerText(),'本节戴维南等效 · 诺顿等效');
  assert.match(await page.locator('.os-summary-directory-meta').innerText(),/1 篇摘要待补/);
  assert.equal(await page.getByRole('button',{name:/编辑/}).count(),0);
  assert.ok(!(await page.locator('.os-summary-clear').isVisible()));
  await page.locator('.os-summary-abstract').nth(1).click();
  assert.match(await page.evaluate(()=>openedPath),/2026-09-23/);
  await page.getByRole('button',{name:'进入阅读：9 月 21 日'}).click();
  assert.match(await page.evaluate(()=>openedPath),/2026-09-21/);
  assert.ok(await page.locator('.os-summary-row').nth(0).evaluate(e=>e.classList.contains('is-active')));
  await page.getByLabel('搜索总结笔记',{exact:true}).fill('伯努利');
  assert.equal(await page.locator('.os-summary-course').count(),1);
  assert.equal(await page.locator('.os-summary-row').count(),1);
  assert.match(await page.locator('.os-summary-directory-head h2').innerText(),/流体力学/);
  assert.ok(await page.locator('.os-summary-clear').isVisible());
  await page.getByRole('button',{name:'清除筛选',exact:true}).click();
  assert.equal(await page.locator('.os-summary-course').count(),3);
  await page.locator('.os-summary-course').filter({hasText:'电工学'}).click();
  await page.getByLabel('筛选日期',{exact:true}).fill('2026-09-21');
  assert.equal(await page.locator('.os-summary-course').count(),1);
  assert.equal(await page.locator('.os-summary-row').count(),1);
  await page.getByRole('button',{name:'清除筛选',exact:true}).click();
  assert.equal(await page.locator('.os-summary-row').count(),3);
  // 正序 / 倒序切换，记在插件数据里。
  await page.locator('.os-summary-order').click();
  assert.deepEqual(await page.locator('.os-summary-day').allInnerTexts(),['25','23','21']);
  assert.equal(await page.evaluate(()=>v.plugin.data.summaryOrder),'desc');
  assert.match(await page.locator('.os-summary-order').innerText(),/倒序/);
  await page.locator('.os-summary-order').click();
  assert.deepEqual(await page.locator('.os-summary-day').allInnerTexts(),['21','23','25']);
  // 文件修改或删除后，右栏链接目录跟着更新。
  await page.evaluate(async()=>{document.activeElement?.blur();summaryFixtures[0].body='## 课后总结\n\n修改后的课堂总结';summaryFixtures[0].stat.mtime++;await v.refresh();});
  assert.match(await page.locator('.os-summary-abstract').nth(1).innerText(),/修改后的/);
  await page.evaluate(async()=>{const files=v.plugin.app.vault.getFiles();files.splice(files.indexOf(summaryFixtures[0]),1);await v.refresh();});
  assert.equal(await page.locator('.os-summary-row').count(),2);
  await page.evaluate(async()=>{v.plugin.app.vault.getFiles().push(summaryFixtures[0]);await v.refresh(true);});
  for(const theme of ['light','dark'])for(const width of [1440,760,420,320]){
    await page.setViewportSize({width,height:800});await page.evaluate(t=>document.body.className=t==='dark'?'theme-dark':'',theme);
    if(width<=420){
      if(await page.getByRole('button',{name:'← 返回课程',exact:true}).isVisible())await page.getByRole('button',{name:'← 返回课程',exact:true}).click();
      assert.ok(await page.locator('.os-summary-list').isVisible());
      await page.locator('.os-summary-course').filter({hasText:'电工学'}).click();
    }
    const sizes=await page.locator('.os-summary-detail').evaluate(e=>({scroll:e.scrollWidth,width:e.clientWidth,visible:getComputedStyle(e).display!=='none'}));
    assert.ok(sizes.visible&&sizes.scroll<=sizes.width+1,JSON.stringify({width,sizes}));
    if(width===1440||width===420)await page.screenshot({path:path.join(out,`summaries-${theme}-${width}.png`)});
  }
  await page.evaluate(async()=>{
    const p=v.plugin,files=p.app.vault.getFiles();for(const file of summaryFixtures){const at=files.indexOf(file);if(at>=0)files.splice(at,1);}
    await v.refresh(true);if(document.querySelectorAll('.os-summary-course,.os-summary-row').length)throw Error('删除后存在过期条目');
    p.app.vault.cachedRead=summaryFixtureOriginalRead;p.app.metadataCache.getFileCache=summaryFixtureOriginalCache;
    await v.setTab('today');
  });
};
