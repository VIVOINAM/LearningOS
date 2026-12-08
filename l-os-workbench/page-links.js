"use strict";
/**
 * 页与页之间的跳转，和一屏布局的收行。学习页（7.5.4）和今日页（7.5.5）共用。
 *
 * 跳转：先把那一页的状态摆好（选中这门课、打开这张卡），再记下回来的路。
 * 那一页的页头出现「← 课名」或「← 今日」（console-view 的 courseReturn / paintCourseReturn）。
 * 离开那一页，这条路就作废。只记一层，不做返回栈：从今日页进课程主页、再从课程主页进地图，
 * 地图上回的是课程主页。
 *
 * back：{from:'courses', course, title}（回课程主页；course 为空回学习的总览）、{from:'today', title:'今日'}（回今日页）、
 * {from:'outcomes', course, title}（回学习进展，停在那门课；course 为空回总览），或 {from:'books', course, title}（回书架）。
 */
const TV = require('./task-view');

const TODAY = {from: 'today', title: '今日'};
const fromCourse = c => ({from: 'courses', course: c.id, title: c.title});
/** 从学习进展跳出去：回来时停在那门课（或总览）。 */
const fromProgress = c => ({from: 'outcomes', course: c?.id || '', title: '学习进展'});
/** 从书架跳出去（7.11.0 右上角的「知识地图 ›」）：回书架，停在那门课。 */
const fromShelf = c => ({from: 'books', course: c?.id || '', title: '书架'});

async function go(view, tab, back, prep) {
  prep?.();
  view.courseReturn = back ? {...back, tab} : null;
  await view.setTab(tab);
}
const toSummaries = (view, c, back = fromCourse(c)) => go(view, 'summaries', back, () => { view.summaryState = {query: '', course: c.id, date: '', path: '', mobileDetail: true}; });
const toMap = (view, c, key = '', back = fromCourse(c)) => go(view, 'knowledge', back, () => { view.mapState = {course: c.id, key, source: '', expanded: [], mobile: !!key, cardOpen: !!key}; });
const toOutcomes = (view, c, back = fromCourse(c)) => go(view, 'outcomes', back, () => { view.outcomeState = {...(view.outcomeState || {}), course: c.id, path: ''}; });
/** c 为空：落在这一周的总表。 */
const toQuiz = (view, c, week, back = c ? fromCourse(c) : TODAY) => go(view, 'quiz', back, () => { view.quizState = {week, course: c?.id || '', redo: null}; });
/** 练习页（7.8.0）。key 为空：停在上次看的那一页。 */
const toPractice = (view, key, back = TODAY) => go(view, 'practice', back, () => {
  const p = view.plugin, last = view.practiceState?.key || p.data.practiceKey || '';
  view.practiceState = {key: key || last, mobileDetail: !!key};
  if (key) p.data.practiceKey = key;
});
/** c 为空：落在「全部」，只打开那张卡。 */
function toActions(view, c, task = null, back = c ? fromCourse(c) : TODAY) {
  return go(view, 'tasks', back, () => {
    const p = view.plugin, st = view.actionState ||= {list: p.data.actionList || 'all', selected: '', query: '', search: false, skip: []};
    // 从今日页打开一张卡：落在「全部」，免得这条不在上次停的列表里（「已完成」、某门课、某个项目）。
    st.list = c ? `course:${c.id}` : task || st.list === 'done' || /^(course|project):/.test(st.list) ? 'all' : st.list;
    st.selected = task ? TV.keyOf(task) : ''; st.query = ''; p.data.actionList = st.list;
  });
}
/** 课程主页。今日页进来的，页头回今日。 */
function toCourse(view, c, back = TODAY) {
  return go(view, 'courses', back, () => {
    view.learnState = {...(view.learnState || {}), course: c.id};
    view.plugin.data.learnCourse = c.id;
  });
}
/** 其余不带课程的页：书架、回顾、间隔复习、课表。 */
const toTab = (view, tab, back = TODAY, prep) => go(view, tab, back, prep);

/**
 * 一屏布局：每块的内容区 [data-fit] 放得下几行就显示几行，从第一行放不下的起全部收起（不留半行），
 * 收起了几条交给 box.onFit 写进块头。滚动布局里内容区不限高，什么都不收。窗口一变重排一次。
 * cleanup：把断开观察器的函数挂在 view 上的哪个名字下（console-view.refresh 换页前调它）。
 */
function fitBlocks(view, scroller, cleanup = 'learnCleanup') {
  const run = () => {
    if (!scroller.isConnected) return;
    for (const box of scroller.querySelectorAll('[data-fit]')) {
      const items = [...box.children];
      for (const item of items) item.hidden = false;
      const limit = box.getBoundingClientRect().bottom + 0.5;
      let cut = false, hidden = 0;
      for (const item of items) {
        if (!cut && item.getBoundingClientRect().bottom > limit) cut = true;
        if (cut) { item.hidden = true; if (item.dataset.item) hidden++; }
      }
      box.onFit?.(hidden);
    }
  };
  run();
  const RO = scroller.ownerDocument?.defaultView?.ResizeObserver;
  if (RO) {
    let frame = 0;
    const observer = new RO(() => { cancelAnimationFrame(frame); frame = requestAnimationFrame(run); });
    observer.observe(scroller);
    view[cleanup] = () => { observer.disconnect(); cancelAnimationFrame(frame); };
  }
}

module.exports = {TODAY, fromCourse, fromProgress, fromShelf, go, toSummaries, toMap, toOutcomes, toQuiz, toPractice, toActions, toCourse, toTab, fitBlocks};
