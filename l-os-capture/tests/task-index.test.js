const {test} = require('node:test');
const assert = require('node:assert/strict');
const {eligible,parse,update,select,TaskIndex} = require('../core/task-index');
test('索引只读取行动材料，排除模板、归档与代码围栏',()=>{
  for(const path of ['08 插件开发/docs/a.md','07 归档/a.md','99 模板/a.md','00 工作台/版本迭代.md'])assert.equal(eligible(path),false);
  assert.equal(eligible('02 项目/a.md'),true);
  const tasks=parse('---\ntitle: test\n- [ ] frontmatter\n---\n```markdown\n- [ ] example\n```\n~~~\n- [ ] example2\n~~~\n- [ ] actual 📅 2026-09-01 ⏫','02 项目/a.md');
  assert.equal(tasks.length,1);assert.equal(tasks[0].index,10);assert.equal(tasks[0].due,'2026-09-01');assert.equal(tasks[0].priority,2);
});
test('任务写回拒绝歧义，不覆盖并发修改，允许无歧义行号漂移',()=>{
  const content='heading\n- [ ] task\n',task=parse(content,'02 项目/a.md')[0];
  assert.match(update('inserted\n'+content,task,'done','2026-09-12'),/- \[x\] task <!-- done:2026-09-12 -->/);
  assert.throws(()=>update('changed\n- [ ] changed\n',task,'done'));
  assert.throws(()=>update('- [ ] task\nother\n- [ ] task',task,'done'));
  assert.equal(update(content,task,'today','2026-09-12'),'heading\n- [ ] task <!-- scheduled:2026-09-12 -->\n');
});
test('今天、逾期、完成状态与移出今天可以往返',()=>{
  const path='00 工作台/今日任务.md',source='- [ ] old task';
  const legacy=parse(source,path)[0];assert.ok(legacy.scheduled);
  const moved=update(source,legacy,'unschedule');assert.equal(parse(moved,path)[0].scheduled,'backlog');
  const tasks=parse('- [ ] later 📅 2026-10-01\n- [ ] due 📅 2026-09-01\n- [x] done\n- [ ] scheduled <!-- scheduled:2026-09-12 -->','02 项目/a.md');
  assert.equal(select(tasks,{filter:'today',today:'2026-09-12'}).length,2);
  assert.equal(select(tasks,{filter:'overdue',today:'2026-09-12'}).length,1);
  assert.equal(select(tasks,{filter:'done'}).length,1);
  const completed=update(source,legacy,'done');const reopened=update(completed,parse(completed,path)[0],'reopen');assert.equal(reopened,source);
});
test('任务缓存复用未变文件，编辑与删除后不会残留',async()=>{
  let reads=0;const file={path:'02 项目/a.md',stat:{mtime:1,size:12}},files=[file];let text='- [ ] one';
  const vault={getMarkdownFiles:()=>files,cachedRead:async()=>{reads++;return text;}};
  const index=new TaskIndex(vault);await index.all();await index.all();assert.equal(reads,1);
  text='- [ ] two';index.invalidate(file);assert.equal((await index.all())[0].text,'two');assert.equal(reads,2);
  files.pop();assert.deepEqual(await index.all(),[]);assert.equal(index.cache.size,0);
});
test('课堂笔记只收「作业」一节，别的笔记照旧全收，围栏里的都不收',()=>{
  const body=['---','type: class-note','---','# 某课 · 9 月 1 日','','## 课堂记录','','- [ ] 自查一','','## 作业','','- [ ] 作业甲 📅 2026-09-08','### 附加说明','- [ ] 作业乙','','## 自测','- [ ] 自查二','- [ ] 自查三','```markdown','- [ ] 围栏里的','```',''].join('\n');
  const note='03 知识库/我的课程/2026-27/课堂笔记/000001 某课/2026-09-01 某课.md';
  const inNote=parse(body,note);
  assert.deepEqual(inNote.map(t=>t.text),['作业甲 📅 2026-09-08','作业乙']);
  assert.equal(inNote[0].heading,'作业');assert.equal(inNote[1].heading,'附加说明');
  const elsewhere=parse(body,'02 项目/a.md');
  assert.equal(elsewhere.length,5);assert.ok(!elsewhere.some(t=>t.text==='围栏里的'));
  assert.equal(elsewhere.find(t=>t.text==='自查二').heading,'自测');
});
test('作业节的删除记录也按节收，标题写法不同也认得出',()=>{
  const note='03 知识库/我的课程/2026-27/课堂笔记/000001 某课/2026-09-01 某课.md';
  const tomb=raw=>`<!-- deleted-task:${encodeURIComponent(raw)} -->`;
  const body=['## 课后作业 ##',tomb('- [ ] 删掉的作业'),'## 小结',tomb('- [ ] 删掉的自查')].join('\n');
  const tasks=parse(body,note);
  assert.deepEqual(tasks.map(t=>[t.text,t.deleted]),[['删掉的作业',true]]);
});
test('提醒只算最近一次没发出去的：做完、删掉、已提醒过的不算',()=>{
  const {nextReminder}=require('../core/task-index');
  assert.equal(nextReminder([]),null);
  const at=s=>Date.parse(s);
  assert.equal(nextReminder([
    {reminder_at:'2026-10-02T09:00'},
    {reminder_at:'2026-10-01T09:00',done:true},
    {reminder_at:'2026-09-30T09:00',deleted:true},
    {reminder_at:'2026-09-29T09:00',reminder_sent:'2026-09-29T09:00'},
    {reminder_at:'2026-10-01T18:00'},
    {reminder_at:'不是时间'},
  ]),at('2026-10-01T18:00'));
});
