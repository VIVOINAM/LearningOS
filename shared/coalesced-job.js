"use strict";

// 文件事件可以在前一轮刷新仍在排队时继续到达；只保留一轮待执行的工作。
function coalescedJob(enqueue, task, delay = 250, onError = console.error) {
  let timer, pending = false, dirty = false, disposed = false;
  const schedule = () => {
    clearTimeout(timer);
    if (disposed) return;
    dirty = true;
    if (!pending) timer = setTimeout(flush, delay);
  };
  const flush = () => {
    if (disposed) return;
    pending = true;
    Promise.resolve().then(() => enqueue(async () => {
      if (disposed) return;
      dirty = false;
      await task();
    })).catch(onError).finally(() => {
      pending = false;
      if (dirty && !disposed) schedule();
    });
  };
  return {schedule, dispose() { disposed = true; clearTimeout(timer); }};
}

module.exports = {coalescedJob};
