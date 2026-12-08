const test = require('node:test');
const assert = require('node:assert/strict');
const {coalescedJob} = require('../../shared/coalesced-job');
const turn = () => new Promise(resolve => setImmediate(resolve));
const delay = () => new Promise(resolve => setTimeout(resolve, 10));

test('等待队列时大量文件事件只排一轮，运行中事件合成一轮补刷', async () => {
  const queued = []; let calls = 0, release;
  const job = coalescedJob(fn => new Promise(resolve => queued.push(async () => { await fn(); resolve(); })),
    () => { calls++; return new Promise(resolve => { release = resolve; }); }, 0);
  job.schedule(); await delay();
  for (let i = 0; i < 100; i++) job.schedule();
  await delay(); assert.equal(queued.length, 1);
  const running = queued.shift()(); await turn();
  for (let i = 0; i < 100; i++) job.schedule();
  release(); await running; await delay();
  assert.equal(queued.length, 1); assert.equal(calls, 1);
  job.dispose(); await queued.shift()(); await turn();
  assert.equal(calls, 1);
});

test('刷新失败可重试；停用后定时和排队任务不再运行', async () => {
  let calls = 0; const errors = [];
  const job = coalescedJob(fn => fn(), async () => { calls++; throw Error('read failed'); }, 0, e => errors.push(e));
  job.schedule(); await delay();
  job.schedule(); await delay();
  assert.equal(calls, 2); assert.equal(errors.length, 2);
  job.schedule(); job.dispose(); await delay();
  assert.equal(calls, 2);
});
