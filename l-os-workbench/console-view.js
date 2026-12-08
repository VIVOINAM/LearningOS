"use strict";
const {renderSummaries,summaryRevision}=require('./summary-view');
const {renderKnowledge}=require('./knowledge-view');
const {renderKnowledgeMap,knowledgeRevision}=require('./learning-hub-view');
const {prepareProgress,renderProgress}=require('./progress-view');
const {renderQuiz}=require('./quiz-view');
const {renderPractice}=require('./practice-view');
const {renderStudy,studyRevision}=require('./study-view');
const {renderStudyLab}=require('./study-lab-view');
const {renderOwnBooks}=require('./own-books-view');
const {renderVisualCards,cardsRevision}=require('./visual-cards-view');
const {prepareLearn,renderLearn,renderShelf,shelfSignature}=require('./course-home-view');
const {prepareToday,renderToday,openQuickNotes}=require('./today-view');
const TV=require('./task-view');
const WB=require('./webeep-sync');
const TM=require('./task-model');
const {el, btn: domBtn}=require('../shared/dom');
const {ItemView, Modal, Notice, setIcon} = require('obsidian');
const {dueState} = require('./due');
const TT = require('./timetable-model');
const CL = require('./class-ledger');
const {dayKey, focusSnapshot, studySnapshot, heatmapData} = require('./console-model');
// 5.3 把六个页内分段提到了顶层，理由是「藏得太深」。6.3 收回去，理由是
// 那六个目的地的数据量撑不起一个顶层入口——疑问常年 1 条，课程九张卡片里
// 八张写着同一句模板下一步。把 1 条数据提到顶层，得到的是一个 550px 空白的
// 页面和一个永远用不到的 Alt+6。
//
// 去处一个没少：它们变成页内分段，每个仍然是独立的 tab id，
// 命令、链接、setTab 调用全部照旧可用，只是不再各占一格侧栏。
const NAV = [
  ['today','今日','sun',['today']],
  // 7.7.0 图文卡接过行动的位置和 Alt+2。行动页的代码、命令和今日页里的跳转都还在，只是不占侧栏：
  // 'tasks' 留在 LEAVES 里，恢复时把这一行换回 ['tasks','行动','check-square',['tasks']]。
  ['cards','图文卡','images',['cards']],
  // 学习页重构（7.5.4）：「待解疑问」分段并进书架和课程主页——2 条数据撑不起一个分段。旧 id 照旧能用。
  ['learn','学习','graduation-cap',['courses','books']],
  // 自编教材紧跟学习：教材页是全库 PDF 检索，这一页只管自己写的书——写到哪、按哪份计划写。
  ['ownbooks','自编教材','book-marked',['ownbooks']],
  ['summaries','总结笔记','notebook-pen',['summaries']],
  // 7.11.0 知识地图不占侧栏，并进学习：学习页右上角「知识地图 ›」进去，是学习底下的二级页（PARENT_OF、LEAVES 另记），
  // 页头「← 学习」或「← 课名」回来。tab id、Alt+4、命令和各页跳过去的链接都照旧。
  // 7.8.0 练习接过周五自测的位置和 Alt+9：互动 HTML 练习页，进度由页面报上来，今日页、课程主页、学习进展都读它。
  // 周五自测照行动的办法收起：代码、题库和作答都还在，'quiz' 留在 LEAVES 里（命令「切换到「周五自测」」还在），
  // 只是不占侧栏，今日页、学习页、学习进展也不再读它（quiz-store.ENABLED）。恢复时把这一行换回
  // ['quiz','周五自测','clipboard-check',['quiz']]，ENABLED 改回 true。
  ['practice','练习','dumbbell',['practice']],
  // 研读实验室：已取代原课堂笔记叙事推演流（study-flow-view.js），接管原 notestudy 位置，承载 项目/研读实验室/成品/*.html 零基础交互实验台。
  // id 沿用 notestudy（旧已存标签页重载后直接落到这里；不叫 study，避免与 V5.1 旧课程页冲突）。
  ['notestudy','研读实验室','flask-conical',['notestudy']],
  // 7.11.0 复习速刷：按接上 · 认 · 推 · 例 · 辨 · 收六站抽查课堂笔记（study-view.js），与研读实验室在页眉互切。
  ['notereview','复习速刷','zap',['notereview']],
  // 7.5.6 起间隔复习暂时收起：分段、命令都拿掉，旧 id 落到学习进展（MERGED）。页面代码 renderRecall 留着，恢复时把 'recall' 加回这里。
  ['outcomes','学习进展','lightbulb',['outcomes']],
  // 学习热力原来是回顾里的第二段，7.4 并进课堂回顾那一页的下半截，回顾只剩一页。
  ['review','回顾','flame',['daily']],
  // 课表排在最后而不是紧挨今日：前五项的 Alt+1–5 用了一个多月，插在中间会把
  // 后面三个键全部挪一位。一个新入口的代价不该由已经练熟的手指来付。
  ['schedule','课表','calendar-days',['schedule']],
  // 7.6 背景朗读从左侧功能区的耳机图标挪到这里。页面由 l-os-reader 画，工作台只给一块地方（renderReader）。
  ['reader','朗读','headphones',['reader']],
];
// 分段标签。顶层入口的名字是「行动」，进去之后第一段叫「任务清单」——
// 同一个 id 在两处的措辞不同是故意的：一个回答「去哪」，一个回答「看什么」。
const LEAF_LABELS = {
  today:'今日', tasks:'行动', cards:'图文卡',
  courses:'课程', books:'书架', questions:'待解疑问',
  ownbooks:'自编教材',
  summaries:'总结笔记',
  knowledge:'知识地图', quiz:'周五自测', practice:'练习', notestudy:'研读实验室', notereview:'复习速刷', outcomes:'学习进展', library:'资料索引', recall:'间隔复习',
  daily:'回顾',
  schedule:'课表',
  reader:'背景朗读',
};
// questions 不是一页了，留在这里只为「切换到「待解疑问」」这条命令还在，落到书架顶上的疑问。
const LEAVES = [...NAV.flatMap(([,,,ids]) => ids),'library','knowledge','questions','tasks','quiz'];
// 快捷键按 id 固定，不按侧栏顺序：新入口插在中间，已经练熟的 Alt+1–9 一个都不挪。
// 数字键用完了：朗读不带默认快捷键（命令照样有，可在快捷键设置里自己绑）。
const NAV_KEYS={today:1,cards:2,learn:3,knowledge:4,review:5,schedule:6,summaries:7,outcomes:8,practice:9,ownbooks:0};
const PARENT_OF = new Map(NAV.flatMap(([nav,,,ids]) => ids.map(id => [id, nav])));
PARENT_OF.set('library','learn');
PARENT_OF.set('knowledge','learn');
const SECTIONS_OF = new Map(NAV.map(([nav,,,ids]) => [nav, ids]));
/** 顶层入口的 id 也接受：落到它的第一个分段。 */
// 并掉的分段：旧 id（存下来的 consoleTab、链接、命令）落到它并进去的那一页。
// projects：7.6 起大项目并进行动页的列表栏（setTab 里另记一笔，落到第一个项目）。
// questions：7.5.4 起并进书架（setTab 里另记一笔，滚到疑问那一段）。
const MERGED = {heatmap:'daily', projects:'tasks', questions:'books', recall:'outcomes', studylab:'notestudy'};
const resolveTab = (id) => (SECTIONS_OF.has(id) ? SECTIONS_OF.get(id)[0] : MERGED[id] || id);
// 课表时段的身份。同一门课同一天可以有两节（周一的数学分析），所以要带上开始时间和教室。
const classKey = (slot) => `${slot.day}-${slot.start}-${slot.course.id}-${slot.room}`;
// 历史 consoleTab：V5.1 及更早的 study/review，以及 V5.2 的 review + consoleReviewPane。
const LEGACY_TABS = {study:'courses', review:'recall'};
// 三档模式：[id, 标签, phase, 分钟]。短休和长休共用 break——
// timer-core 的 PHASES 只有 focus/break，加第三个要动共享状态机和它的迁移。
const FOCUS_MODES = [['focus','专注 25m','focus',25],['short','短休 5m','break',5],['long','长休 15m','break',15]];
const FOCUS_TARGET = 4;
// 进度环的几何。半径 46、线宽 1.5，留 4 的余量给末端那颗圆点不被裁掉。
const DIAL_R = 46;
const DIAL_LEN = 2 * Math.PI * DIAL_R;
// 圆点放进一个绕中心旋转的组里，而不是每拍改 cx/cy。
// 改坐标的话，两点之间的过渡走的是直线——圆点会横穿圆盘内部抄近路，
// 而不是贴着弧线走。旋转一个组，运动轨迹天然就是那条弧。
// 组的基准位置在 3 点钟方向（未旋转坐标系），SVG 整体有 -90° 的 CSS 旋转，
// 所以渲染出来落在 12 点——和 <circle> 的描边起点一致。
const DIAL_SVG = `<svg class="os-dial-svg" viewBox="0 0 100 100" aria-hidden="true">
  <circle class="os-dial-track" cx="50" cy="50" r="${DIAL_R}"/>
  <circle class="os-dial-arc" data-arc cx="50" cy="50" r="${DIAL_R}"
    stroke-dasharray="${DIAL_LEN}" stroke-dashoffset="0"/>
  <g class="os-dial-bead-wrap" data-bead>
    <circle class="os-dial-glow" cx="${50 + DIAL_R}" cy="50" r="5.4"/>
    <circle class="os-dial-bead" cx="${50 + DIAL_R}" cy="50" r="2.6"/>
  </g>
</svg>`;
const MODULES = [['l-os-capture','行动与捕获'],['l-os-focus','专注计时'],['l-os-study','PDF 学习'],['l-os-recall','间隔复习'],['l-os-reader','背景朗读'],['l-os-workbench','工作台']];
const btn = (parent, label, action, cls = '') =>
  domBtn(parent, label, action, `os-button ${cls}`, error => new Notice(error.message || String(error)));
function input(parent, placeholder, value = '') {
  const e = el(parent, 'input', 'os-input'); e.type = 'text'; e.placeholder = placeholder; e.value = value; e.setAttribute('aria-label', placeholder); return e;
}
function title(path) { return String(path || '').split('/').pop().replace(/\.(md|pdf)$/i, ''); }
/**
 * 内容没变就不写。
 *
 * textContent 赋值会拆掉旧的文本节点再建一个，即使字符串一模一样——
 * 这些调用全在每秒一次的 tick 路径上，于是一堆一秒都不会变的文字
 * （按钮标签、任务标题、项目名）每秒重绘一次。带渐变和阴影的按钮尤其明显。
 */
function setText(node, value) { if (node && node.textContent !== value) node.textContent = value; }
function clock(seconds) { const n = Math.max(0, Math.ceil(seconds || 0)); return `${String(Math.floor(n/60)).padStart(2,'0')}:${String(n%60).padStart(2,'0')}`; }
function noteFile(f) { return f.extension === 'md' && !/^(\.|08 插件开发\/|99 模板\/|版本管理\/)/.test(f.path); }
function dateForDay(key) {
  const [year, month, date] = String(key || '').split('-').map(Number);
  return new Date(year, month - 1, date, 12, 0, 0, 0);
}
function dayLabel(key) {
  return dateForDay(key).toLocaleDateString('zh-CN', {month:'long', day:'numeric', weekday:'short'});
}
function timeLabel(time) {
  const value = Number(time);
  return Number.isFinite(value) ? new Date(value).toLocaleTimeString('zh-CN', {hour:'2-digit', minute:'2-digit'}) : '--:--';
}
function durationLabel(seconds) {
  const minutes = Math.max(0, Math.round((Number(seconds) || 0) / 60));
  if (minutes < 60) return `${minutes} 分钟`;
  const hours = Math.floor(minutes / 60), rest = minutes % 60;
  return rest ? `${hours} 小时 ${rest} 分钟` : `${hours} 小时`;
}
function sessionRange(session) { return `${timeLabel(session.startedAt)}–${timeLabel(session.endedAt)}`; }
function dayTooltip(day) {
  if (!day.count) return `${day.key}：暂无番茄钟`;
  return `${day.key}：${day.count} 个番茄钟 · ${durationLabel(day.seconds)} · ${day.sessions.map(sessionRange).join('、')}`;
}

// 融合单主页模式：接管 Obsidian 标题栏左上角「←」后退按钮，无论当前是否铺满或有无历史，一律亮起并一键直返首页仪表盘。
function bindFusedBack(view) {
  const host = view.containerEl;
  const findBack = () => host?.querySelector('.view-header-nav-buttons .clickable-icon');
  let saved = null;
  let boundEl = null;
  const restore = () => {
    if (!saved || !boundEl) return;
    for (const [name, value] of saved) value === null ? boundEl.removeAttribute(name) : boundEl.setAttribute(name, value);
    boundEl.classList.remove('os-fused-back-home');
    saved = null; boundEl = null;
  };
  const paint = () => {
    const back = findBack();
    if (!back) return;
    if (boundEl && boundEl !== back) restore();
    boundEl = back;
    if (!saved) saved = ['aria-label', 'aria-disabled', 'tabindex'].map(name => [name, back.getAttribute(name)]);
    back.classList.add('os-fused-back-home');
    back.setAttribute('aria-label', '返回首页仪表盘');
    back.setAttribute('aria-disabled', 'false');
    back.setAttribute('tabindex', '0');
  };
  const activate = event => {
    const back = findBack();
    if (!back || !back.contains(event.target)) return;
    if (event.type === 'keydown' && !['Enter', ' '].includes(event.key)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    Promise.resolve(view.goFusedHome()).catch(err => new Notice(err.message || String(err)));
  };
  host?.addEventListener('click', activate, true);
  host?.addEventListener('keydown', activate, true);
  return {
    paint,
    destroy() {
      restore();
      host?.removeEventListener('click', activate, true);
      host?.removeEventListener('keydown', activate, true);
    },
  };
}

class ConsoleView extends ItemView {
  constructor(leaf, plugin) {
    super(leaf); this.plugin = plugin;
    // V5.2 把 daily/heatmap 存成 review + consoleReviewPane，这里还原成顶层 tab。
    const saved = plugin.data.consoleTab;
    const restored = resolveTab(saved === 'review' ? (plugin.data.consoleReviewPane || 'recall') : (LEGACY_TABS[saved] || saved));
    this.tab = LEAVES.includes(restored) ? restored : 'today';
    if (saved === 'projects') this.pendingProjects = true;
    this.query = ''; this.filter = 'open'; this.heatmapDay = dayKey();
    this.editors=new Set();
    this.generation = 0; this.closed = false; this.selectedPath = ''; this.listPage = 0;
  }
  getViewType() { return 'l-os-workbench'; }
  getDisplayText() {
    if (this.plugin?.hasFusedHome?.()) return LEAF_LABELS[this.tab] || 'Learning OS';
    return 'Learning OS';
  }
  getIcon() {
    if (this.plugin?.hasFusedHome?.()) {
      const parent = PARENT_OF.get(this.tab);
      const nav = NAV.find(([id]) => id === parent || id === this.tab);
      if (nav?.[2]) return nav[2];
    }
    return 'layout-dashboard';
  }
  getState() { return { tab: this.tab }; }
  async setState(state, result) {
    if (state?.tab) {
      const next = resolveTab(state.tab);
      if (LEAVES.includes(next) && next !== this.tab) {
        this.tab = next;
        this.plugin.data.consoleTab = next;
        if (this.content && !this.closed) await this.refresh(true);
      }
    }
    await super.setState(state, result);
    this.fusedBack?.paint?.();
  }
  async goFusedHome() {
    await this.flushEdits();
    const back = this.leaf?.history?.backHistory;
    if (Array.isArray(back) && back.length > 0 && back[back.length - 1]?.state?.type === 'dashboard-canvas-view') {
      await this.leaf.history.back();
      return;
    }
    await this.plugin.openFusedHome(this.leaf);
  }
  owner(id) { return this.plugin.app.plugins.getPlugin(id); }
  async onOpen() {
    this.closed = false; this.plugin.views.add(this); this.renderShell();
    if (this.plugin.hasFusedHome?.()) {
      this.fusedBack = bindFusedBack(this);
      this.fusedBack.paint();
    }
    this.registerEvent(this.plugin.app.workspace.on('learningos:focus-changed', () => this.refresh().catch(console.error)));
    this.registerEvent(this.plugin.app.workspace.on('l-os-recall:changed', () => this.refresh().catch(console.error)));
    this.registerEvent(this.plugin.app.workspace.on('l-os-capture:changed', () => this.refresh().catch(console.error)));
    this.registerEvent(this.plugin.app.workspace.on('l-os-focus:changed', () => this.refresh().catch(console.error)));
    this.registerEvent(this.plugin.app.workspace.on('l-os-focus:finished', () => this.refresh().catch(console.error)));
    if(this.plugin.app.metadataCache?.on)this.registerEvent(this.plugin.app.metadataCache.on('changed',file=>{if((this.tab==='summaries'||this.tab==='courses')&&file.path.includes('/课堂笔记/'))this.refresh().catch(console.error);if(this.tab==='ownbooks'&&(file.path==='04 创作/自编教材.md'||file.path.startsWith('02 项目/')))this.refresh().catch(console.error);}));
    await this.refresh();
  }
  async onClose() { this.closed = true; this._practiceActive = false; this.fusedBack?.destroy?.(); this.fusedBack = null; this.readerCleanup?.();this.readerCleanup=null;this.outcomeCleanup?.();this.outcomeCleanup=null;this.knowledgeCleanup?.();this.knowledgeCleanup=null;this.quizCleanup?.();this.quizCleanup=null;this.practiceCleanup?.();this.practiceCleanup=null;this.studyLabCleanup?.();this.studyLabCleanup=null;this.studyCleanup?.();this.studyCleanup=null; this.summaryCleanup?.();this.summaryCleanup=null; this.learnCleanup?.(); this.todayCleanup?.(); this.heatObserver?.disconnect(); this.webeepOff?.(); ++this.generation; this.plugin.views.delete(this); this.plugin.syncPracticeStatusBar?.(this.contentEl?.ownerDocument); for (const mount of this.widgetMounts || []) mount.destroy?.(); this.widgetMounts = []; this.widgetMount = null; clearTimeout(this.searchTimer); clearTimeout(this.blurTimer); }
  /**
   * 页头第二行：这一页自己的状态。
   *
   * 6.1 之前这个位置是走秒时钟加天气，十个页面一模一样，而页面标题被压在下面
   * 当成 13px 的一行小字。现在标题就是标题，下面这行每页不同——页头唯一
   * 值得占的位置，是回答「这一页现在什么情况」。
   * 页脚那行是全局状态（待办 / 待复习），两者不重复。
   */
  pageStatus() {
    const s = this.snapshot || {};
    const now = Date.now();
    const open = (s.allTasks || []).filter(t => !t.done && !t.deleted);
    const count = (n, unit) => `${n} ${unit}`;
    switch (this.tab) {
      // 日期 · 第几周 · 几门课、下一节。原来后半句是口号「把今天，留给重要的事。」，不带任何信息。
      case 'today': return this.todayPrep?.data?.status || new Date().toLocaleDateString('zh-CN', {month:'long', day:'numeric', weekday:'long'});
      case 'tasks': {
        const due = open.filter(t => dueState(t.due)?.days === 0).length;
        const late = open.filter(t => (dueState(t.due)?.days ?? 0) < 0).length;
        const parts = [count(open.length, '项待办')];
        if (due) parts.push(count(due, '项今天截止'));
        if (late) parts.push(count(late, '项逾期'));
        return parts.join(' · ');
      }
      case 'projects':
        return count((s.files || []).filter(f => f.extension === 'md' && f.path.startsWith('02 项目/') && f.path !== '02 项目/项目导航.md').length, '个大项目');
      case 'courses': {
        const courses = this.plugin.courseCatalog?.() || [];
        const inTimetable = new Set((s.timetable?.slots || []).map(slot => slot.course.id));
        const semester = Number(this.plugin.data.courseSemester || 1);
        const current = courses.filter(c => inTimetable.has(c.id) || Number(c.semester) === semester);
        const soon = current
          .map(c => dueState(this.plugin.courseStateFor?.(c)?.exam))
          .filter(d => d && d.days >= 0)
          .sort((a, b) => a.days - b.days)[0];
        return [`本学期 ${current.length} 门课`, soon ? `最近一场考试${soon.days === 0 ? '就是今天' : ` 还有 ${soon.days} 天`}` : ''].filter(Boolean).join(' · ');
      }
      case 'books': {
        const openCount = s.study?.questionOpen || 0;
        return [count((s.files || []).filter(f => f.extension === 'pdf').length, '份 PDF'), openCount ? count(openCount, '个待解疑问') : ''].filter(Boolean).join(' · ');
      }
      case 'knowledge':
        return count((s.notes || []).length, '篇笔记');
      case 'daily': {
        const n = s.timetable ? CL.noteCourseIds(s.timetable).size : 0;
        return [n ? `${n} 门课记笔记` : '', `本周专注 ${s.focus?.weekMinutes || 0} 分钟`].filter(Boolean).join(' · ');
      }
      case 'schedule': {
        const t = s.timetable;
        if (!t) return '还没有课表';
        const anchor = TT.addDays(new Date(), 7 * (this.scheduleWeek || 0));
        const week = TT.weekView(t.slots, anchor);
        const n = TT.weekNumber(t.slots, anchor);
        const minutes = week.days.flatMap(d => d.items).reduce((sum, {slot}) => sum + TT.minutes(slot.end) - TT.minutes(slot.start), 0);
        const [y1, y2] = String(t.meta.academic_year || '').split('-');
        const term = y1 && y2 ? `${y1}/${y2.slice(2)} 第${['', '一', '二'][Number(t.meta.semester)] || t.meta.semester}学期` : '';
        return [term, n ? `第 ${n} 周` : '学期外', week.count ? `${week.count} 节课 · ${+(minutes / 60).toFixed(1)} 小时` : '这周没有课'].filter(Boolean).join(' · ');
      }
      // 学习进展：第几周、几门课在学、需巩固几个（prepareProgress 算好）。
      case 'outcomes': return this.progressPrep?.status || '';
      case 'notestudy': return '零基础交互实验台';
      case 'reader': { const reader = this.owner('l-os-reader'); return reader?.summary ? reader.summary() : '背景朗读插件未启用'; }
      case 'recall': {
        const cards = s.cards || [];
        const due = cards.filter(c => c.due <= now).length;
        return due ? `${due} 篇到期 · 共 ${cards.length} 篇` : `没有到期的 · 共 ${cards.length} 篇`;
      }
      default:
        return '';
    }
  }
  renderShell() {
    const root = this.contentEl; root.replaceChildren(); root.classList.add('os-root');
    root.classList.toggle('is-fused', !!this.plugin.hasFusedHome?.());
    const app = el(root, 'div', 'os-app');
    const rail = el(app, 'aside', 'os-rail');
    const brand = el(rail, 'div', 'os-brand'); el(brand, 'span', 'os-mark', 'L');
    el(brand, 'div', 'os-wordmark', 'Learning OS');
    // 左栏有两块交给挂件：这一块在品牌和导航之间，另一块在导航和底部按钮之间。
    // 哪个挂件去哪一块由 l-os-widgets 的设置决定，工作台只负责提供地方。
    this.widgetTop = el(rail, 'div', 'os-widgets os-widgets-top');
    const nav = el(rail, 'nav', 'os-nav'); nav.setAttribute('aria-label', '工作台导航'); this.nav = new Map();
    // 五项，不再需要分组标题——十项才需要。
    for (const [id, label, icon] of NAV) {
      const b = btn(nav, '', () => this.setTab(id), 'os-nav-button'); b.title = label;
      const mark = el(b, 'span', 'os-icon'); setIcon?.(mark, icon); el(b, 'span', 'os-nav-label', label); this.nav.set(id,b);
    }
    // 导航和底部按钮之间那段空白是布局逼出来的：nav 撑开、foot 贴底，中间永远空着。
    // 6.4 把它交给 l-os-widgets。插件没装就什么都不发生——这块 div 保持 hidden，
    // 空白回到 6.3 的样子：工作台不因为少一个可选插件而少一块功能。
    this.widgetHost = el(rail, 'div', 'os-widgets os-widgets-bottom');
    const foot = el(rail, 'div', 'os-rail-foot');
    // 7.4 拿掉了「＋ 快速捕获」：独立笔记另有命令，左栏底部只留模块信息。
    btn(foot, '模块与版本', () => this.showModules(), 'os-quiet');
    el(foot, 'span', 'os-local', '完全离线');
    const main = el(app, 'main', 'os-main');
    const header = el(main, 'header', 'os-header');
    const heading = el(header, 'div', 'os-heading');
    this.fusedHomeBtn = btn(heading, '', () => this.goFusedHome(), 'os-quiet os-fused-home-btn');
    this.fusedHomeBtn.title = '返回首页仪表盘'; this.fusedHomeBtn.setAttribute('aria-label', '返回首页仪表盘');
    setIcon?.(el(this.fusedHomeBtn, 'span', 'os-icon'), 'arrow-left');
    el(this.fusedHomeBtn, 'span', '', '首页');
    this.titleEl = el(heading, 'h1');
    const subhead = el(heading, 'div', 'os-subhead');
    this.sectionEl = el(subhead, 'nav', 'os-sections'); this.sectionEl.setAttribute('aria-label', '页内分段');
    this.pageStatusEl = el(subhead, 'p', 'os-page-status');
    this.museumLink = btn(subhead, '历史陈列博物馆', () => this.plugin.open('00 工作台/历史陈列博物馆.md'), 'os-quiet os-museum-link');
    this.museumLink.hidden = true;
    // 从学习页的课程主页跳到地图、自测、总结笔记、学习进展、行动页时，这里出一个「← 课名」。
    this.returnEl = btn(subhead, '', () => this.backToCourse(), 'os-quiet os-course-return'); this.returnEl.hidden = true;
    const actions = el(header, 'div', 'os-header-actions');
    // 第三块挂件区。天气默认落这里：它一行就说完，塞进左栏得竖着摆成一张 85px 的卡。
    // 放在 actions 里面而不是它旁边——actions 的 flex-basis 是 46%，按钮靠右端排，
    // 挂件搁在外面就会被那 46% 的空盒子推到页头正中间，孤零零悬着。
    this.widgetHeader = el(actions, 'div', 'os-widgets os-widgets-header');
    // WeBeep 同步：库里有 课程文件/.webeep/sync.py 才出；同步中图标转圈、字变「同步中…」，再点停止。窄于 1280 只留图标。
    this.webeepBtn = btn(actions, '', () => WB.toggle(this.plugin, {
      notice: (text, ms) => new Notice(text, ms),
      onDone: () => {
        this.refresh(true);
        this.plugin.app.workspace.trigger('l-os-webeep:changed');
      },
    }), 'os-quiet os-header-webeep');
    this.webeepBtn.hidden = true;
    setIcon?.(el(this.webeepBtn, 'span', 'os-icon'), 'refresh-cw');
    const syncLabel = el(this.webeepBtn, 'span', 'os-header-webeep-label');
    const paintSync = on => {
      syncLabel.textContent = on ? '同步中…' : '同步 WeBeep';
      this.webeepBtn.title = on ? '同步中，点击停止' : '同步 WeBeep：下载新增和替换过的课程文件（在 Edge 里点书签）';
      this.webeepBtn.setAttribute('aria-label', on ? 'WeBeep 同步中，点击停止' : '同步 WeBeep');
      this.webeepBtn.classList.toggle('is-running', on);
    };
    paintSync(WB.running()); this.webeepOff?.(); this.webeepOff = WB.onChange(paintSync);
    WB.available(this.plugin.app).then(ok => { this.webeepBtn.hidden = !ok; }).catch(console.error);
    btn(actions, '今日日记', () => this.plugin.openDaily(), 'os-quiet os-header-dup');
    btn(actions, '＋ 新任务', () => this.newTask(), 'os-primary os-header-dup');
    const modBtn = btn(actions, '', () => this.showModules(), 'os-quiet os-header-gear os-fused-only');
    modBtn.setAttribute('aria-label', '模块与版本'); modBtn.title = '模块与版本';
    setIcon?.(el(modBtn, 'span', 'os-icon'), 'boxes');
    const refBtn = btn(actions, '', async () => { await this.flushEdits(); return this.refresh(true); }, 'os-quiet os-header-gear os-fused-only');
    refBtn.setAttribute('aria-label', '刷新'); refBtn.title = '刷新';
    setIcon?.(el(refBtn, 'span', 'os-icon'), 'rotate-cw');
    // 挂件设置从左栏挪到右上角：左栏那个入口要鼠标移进去才浮出来，而且占着挂件区的一行。
    // 放在最右端，只画齿轮——它是设置，不是常用操作，不该和「新任务」一样宽。
    this.widgetGear = btn(actions, '', () => this.owner('l-os-widgets')?.openSettings?.(), 'os-quiet os-header-gear');
    this.widgetGear.setAttribute('aria-label', '挂件设置'); this.widgetGear.title = '挂件设置';
    setIcon?.(el(this.widgetGear, 'span', 'os-icon'), 'settings');
    this.content = el(main, 'div', 'os-content');
    // 三块 host 都建好之后再挂。放在建完左栏那块就挂，页头那块还不存在。
    this.mountWidgets();
    const status = el(main, 'footer', 'os-footer'); this.statusEl = el(status, 'span');
    btn(status, '刷新', async() => {await this.flushEdits();return this.refresh(true);}, 'os-quiet');
    // 导航按键由 main.js 注册为 Obsidian 命令（默认 Alt+1–6，可改键）。
    // 这里不再自己监听 keydown，否则改键后旧的 Alt+N 仍会抢先生效。
    root.addEventListener('focusout', () => { clearTimeout(this.blurTimer); this.blurTimer=setTimeout(()=>{if(this.dirty&&!this.closed)this.refresh().catch(console.error);},0); });
  }
  /**
   * 左栏挂件。l-os-widgets 负责内容，工作台只负责给它一块地方和一个生命周期。
   * 插件停用、或者根本没装，这里拿到 undefined，容器 hidden，左栏和 6.3 一样。
   */
  mountWidgets() {
    for (const mount of this.widgetMounts || []) mount.destroy?.();
    const widgets = this.owner('l-os-widgets');
    const mounts = [
      [this.widgetTop, 'top'],
      [this.widgetHost, 'bottom'],
      [this.widgetHeader, 'header'],
    ].map(([host, slot]) => {
      const mount = widgets?.renderRail?.(host, {slot}) || null;
      // 只判断「插件在不在」。空不空是渲染结果，会随设置变，而设置改动只走
      // l-os-widgets 自己的 repaint()，工作台不会被通知——所以那件事交给 CSS：
      // 挂件区空的时候带 data-empty，样式表按它收起来。
      host.hidden = !mount;
      return mount;
    }).filter(Boolean);
    this.widgetMounts = mounts;
    this.widgetMount = mounts[0] || null;
    if (this.widgetGear) this.widgetGear.hidden = !widgets?.openSettings;
  }
  async flushEdits(){for(const editor of this.editors)await editor.flush();}
  /** 页头的「＋ 新任务」：行动页上聚焦快速添加那一行，别的页弹捕获框。 */
  async newTask() {
    if (this.tab === 'tasks' && this.focusQuickAdd) { this.focusQuickAdd(); return; }
    this.plugin.captureTask();
  }
  /** 页内分段。只有一段的入口（今日）不显示这一行。 */
  renderSections(parent) {
    const ids = SECTIONS_OF.get(parent) || [];
    this.sectionEl.replaceChildren();
    this.sectionEl.hidden = ids.length < 2;
    if (ids.length < 2) return;
    for (const id of ids) {
      const b = btn(this.sectionEl, LEAF_LABELS[id] || id, () => this.setTab(id), `os-section ${id === this.tab ? 'is-active' : ''}`);
      b.setAttribute('aria-current', id === this.tab ? 'page' : 'false');
    }
  }
  async setTab(id) {
    if (this.plugin.hasFusedHome?.() && resolveTab(id) === 'today') {
      await this.goFusedHome();
      return;
    }
    await this.flushEdits();this.editors.clear();
    if (id === 'projects') this.pendingProjects = true;
    if (id === 'questions') this.pendingQuestions = true;
    // 从课程主页跳过来的「← 课名」只在跳到的那一页有效，去了别处就作废。
    if (this.courseReturn && resolveTab(id) !== this.courseReturn.tab) this.courseReturn = null;
    this.tab = resolveTab(id); this.query = ''; this.listPage = 0; this.selectedPath = '';
    this.scheduleWeek = 0; this.scheduleSelected = '';
    this.plugin.data.consoleTab = this.tab;
    await this.plugin.save(); await this.refresh(true);
    this.leaf?.updateHeader?.();
  }
  async refresh(force = false) {
    if (this.closed || !this.content) return;
    // 自测的选项、输入和计时属于当前题面。后台的文件/专注事件不能
    // 清空它并重新排版公式；切题、返回课程和手动刷新均显式传 force。
    // quizCleanup 在异步读取题库前已建立，也保护仍在加载中的题面。
    if (!force && this.tab === 'quiz' && this.quizCleanup) return;
    // 练习页与研读实验室同理：页面每存一次档就写一次库，后台刷新要是重画，iframe 就整页重载。
    if (!force && this.tab === 'practice' && this.practiceCleanup) return;
    if (!force && this.tab === 'notestudy' && this.studyLabCleanup) return;
    // 复习速刷（六站）：遮着的、看了提示的、数值自查填了一半的，后台刷新都不该冲掉；只有这一篇（或前两篇）改了才重画。
    const studyRev=this.tab==='notereview'?studyRevision(this):null;
    if(!force&&studyRev!==null&&this.studyCleanup&&this.renderedStudyRevision===studyRev)return;
    const notesRevision=this.tab==='summaries'?summaryRevision(this):null;
    if(!force&&notesRevision!==null&&this.renderedSummaryRevision===notesRevision&&this.content.classList.contains('os-page-summaries'))return;
    const mapRevision=this.tab==='knowledge'?knowledgeRevision(this):null;
    if(!force&&mapRevision!==null&&this.renderedMapRevision===mapRevision&&this.content.classList.contains('os-page-knowledge'))return;
    // 图文卡：翻到背面的卡、滚到哪，后台刷新都不该冲掉。只有卡组或卡图变了才重画。
    const cardsRev=this.tab==='cards'?cardsRevision(this):null;
    if(!force&&cardsRev!==null&&this.renderedCardsRevision===cardsRev&&this.content.classList.contains('os-page-cards'))return;
    if(force)await this.flushEdits();
    if(!force&&[...this.editors].some(e=>e.open)){this.dirty=true;return;}
    const active = document.activeElement;
    if (!force && this.content.contains?.(active) && /^(INPUT|TEXTAREA|SELECT)$/.test(active?.tagName)) { this.dirty = true; return; }
    const request = ++this.generation;
    const scroll = [...this.content.querySelectorAll('[data-scroll]')].map(e => [e.dataset.scroll,e.scrollTop]);
    const p = this.plugin; p.bindOwners?.();
    // 挂件插件可能在工作台开着的时候被启用或停用。只在「有没有」变了的时候重挂，
    // 每次 refresh 都重建的话，设置弹窗里刚改的顺序会在下一次刷新时闪一下。
    if (!!this.widgetMount !== !!this.owner('l-os-widgets')) this.mountWidgets();
    const capture = this.owner('l-os-capture');
    // 任务索引一次刷新只取一遍（原来 listTasks 两遍、taskStats、index.all 各一遍）。
    const allTasks = capture?.index?.all ? await capture.index.all() : [];
    const today = dayKey();
    const stats = {open: allTasks.filter(t => !t.done && !t.deleted).length, done: allTasks.filter(t => t.done && !t.deleted && t.doneDate === today).length};
    const todayTasks = allTasks.filter(t => TM.isToday(t, today));
    // 课表只有今日、课表、课堂回顾、行动和学习页要用（学习页拿它排本学期、写下次课、配课程色）。解析结果按修改时间缓存在插件上，这里只是取。
    const timetable = ['today','schedule','daily','tasks','courses','books','outcomes'].includes(this.tab)
      ? await Promise.resolve(p.timetable?.()).catch(error => { console.error(error); return null; }) : null;
    if (request !== this.generation || this.closed) return;
    const files = p.app.vault.getFiles?.() || [];
    this.snapshot = {allTasks, todayTasks, stats, files, notes:files.filter(noteFile), focus:focusSnapshot({sessions:p.data.sessions,timer:p.data.timer}), heatmap:heatmapData(p.data.sessions), study:studySnapshot(p.study?.data || {}), cards:this.owner('l-os-recall')?.list?.() || [], timetable};
    // 学习页先把要读的读完再动页面（不留空帧）；画出来的输入和上次一样、又不是手动刷新，就不重画——
    // 库里任何文件一改工作台就刷新，读 PDF 时几秒一次，原来每次都整页清空重来，一直在闪。
    let learn = null;
    if (this.tab === 'courses') {
      learn = await prepareLearn(this);
      if (request !== this.generation || this.closed) return;
      if (!force && learn.signature === this.renderedLearnSignature && this.content.classList.contains('os-page-courses')) { this.dirty = false; return; }
    }
    // 今日页同样先读完再动页面；每分钟签名变一次（「还剩 N 分」跟着走），专注表盘照旧复用，不重播。
    let todayPrep = null;
    if (this.tab === 'today') {
      todayPrep = await prepareToday(this);
      if (request !== this.generation || this.closed) return;
      if (!force && todayPrep.signature === this.renderedTodaySignature && this.content.classList.contains('os-page-today')) { this.dirty = false; return; }
    }
    this.todayPrep = todayPrep;
    // 学习进展同样先读完再动页面；签名不变就不重画——右边笔记卡开着读到一半，不能被后台刷新冲掉。
    let progress = null;
    if (this.tab === 'outcomes') {
      progress = await prepareProgress(this);
      if (request !== this.generation || this.closed) return;
      if (!force && progress.signature === this.renderedProgressSignature && this.content.classList.contains('os-page-outcomes')) { this.dirty = false; return; }
    }
    this.progressPrep = progress;
    // 朗读页的内容归 l-os-reader，它自己按播放状态重画。后台刷新不拆它——拆了文本框的光标和滚动位置就没了；
    // 插件被停用或换了一个实例（重载）时才重画。
    if (!force && this.tab === 'reader' && this.readerCleanup && this.readerOwner === this.owner('l-os-reader') && this.content.classList.contains('os-page-reader')) { this.dirty = false; return; }
    const shelf = this.tab === 'books' ? shelfSignature(this) : null;
    if (shelf && !force && shelf === this.renderedShelfSignature && this.content.classList.contains('os-page-books')) { this.dirty = false; return; }
    this.titleEl.textContent = LEAF_LABELS[this.tab] || '今日';
    this.pageStatusEl.textContent = this.pageStatus();
    this.museumLink.hidden = this.tab !== 'today';
    const parent = PARENT_OF.get(this.tab);
    for (const [id,b] of this.nav) { b.classList.toggle('is-active', id === parent); b.setAttribute('aria-current', id === parent ? 'page' : 'false'); }
    this.renderSections(parent);
    // 今日页的数据刷新复用专注面板，避免拆掉正在播放的圆环与读数。
    const keepFocus = this.tab === 'today' && this.focusPanel?.isConnected && this.focusPanelOwner === this.owner('l-os-focus');
    if (!keepFocus) { this.focusPanel = null; this.timerEl = null; }
    this.readerCleanup?.();this.readerCleanup=null;this.outcomeCleanup?.();this.outcomeCleanup=null;this.knowledgeCleanup?.();this.knowledgeCleanup=null;this.quizCleanup?.();this.quizCleanup=null;this.practiceCleanup?.();this.practiceCleanup=null;this.studyLabCleanup?.();this.studyLabCleanup=null;this.studyCleanup?.();this.studyCleanup=null;this.summaryCleanup?.();this.summaryCleanup=null;this.heatObserver?.disconnect();this.heatObserver=null;this.learnCleanup?.();this.learnCleanup=null;this.todayCleanup?.();this.todayCleanup=null;
    this.content.className = `os-content os-page-${this.tab}`; this.content.replaceChildren();this.editors.clear();this.closeTaskCard=null;this.focusQuickAdd=null;this.focusCard=null;
    this.statusEl.textContent = `${stats.open} 项待办 · ${this.snapshot.cards.filter(c => c.due <= Date.now()).length} 篇待复习`;
    if (!capture?.index) this.statusEl.textContent = '行动索引未启用 · 在模块与版本中检查插件';
    switch (this.tab) {
      case 'tasks': await TV.renderActions(this); break;
      case 'courses': renderLearn(this, learn); break;
      case 'books': await renderShelf(this); break;
      case 'knowledge': await renderKnowledgeMap(this); break;
      case 'quiz': await renderQuiz(this); break;
      case 'practice': await renderPractice(this); break;
      case 'notestudy': await renderStudyLab(this); break;
      case 'notereview': await renderStudy(this); break;
      case 'outcomes': renderProgress(this, progress); break;
      case 'library': this.renderKnowledge(); break;
      case 'summaries': await renderSummaries(this); break;
      case 'ownbooks': await renderOwnBooks(this); break;
      case 'cards': await renderVisualCards(this); break;
      case 'daily': await this.renderDaily(); break;
      case 'recall': this.renderRecall(); break;
      case 'schedule': this.renderSchedule(); break;
      case 'reader': this.renderReader(); break;
      // 认不出的 tab id（直接改 view.tab 的旧 id）落到今日页，那时还没读过今日页的数据。
      default: renderToday(this, todayPrep || await prepareToday(this));
    }
    if(request!==this.generation || this.closed)return;
    this.renderedMapRevision=this.tab==='knowledge'?mapRevision:null;
    this.renderedSummaryRevision=this.tab==='summaries'?notesRevision:null;
    this.renderedCardsRevision=this.tab==='cards'?cardsRev:null;
    this.renderedStudyRevision=this.tab==='notereview'?studyRev:null;
    this.renderedLearnSignature=this.tab==='courses'?learn.signature:null;
    this.renderedTodaySignature=this.tab==='today'&&todayPrep?todayPrep.signature:null;
    this.renderedShelfSignature=shelf;
    this.renderedProgressSignature=this.tab==='outcomes'?progress.signature:null;
    for (const [key,top] of scroll) { const e = [...this.content.querySelectorAll('[data-scroll]')].find(e => e.dataset.scroll === key); if (e) e.scrollTop = top; }
    this.paintCourseReturn();
    this.fusedBack?.paint?.();
    this.leaf?.updateHeader?.();
    this.dirty = false; this.tick();
  }
  panel(parent, heading, overline = '', cls = '') {
    const panel = el(parent, 'section', `os-panel ${cls}`);
    const head = el(panel, 'header', 'os-panel-head'); const block = el(head, 'div');
    if (overline) el(block, 'p', 'os-overline', overline);
    // 导航收敛后页面标题就是这一页的名字，面板再写一遍就是同一个词叠两次
    // （十页里有六页一字不差）。重名时不画 h2，aria-label 仍走 heading。
    if (heading !== this.titleEl?.textContent) el(block, 'h2', '', heading);
    const tools = el(head, 'div', 'os-tools'); const body = el(panel, 'div', 'os-panel-body');
    body.dataset.scroll = heading; body.tabIndex = 0; body.setAttribute('aria-label', heading);
    return {panel,head,tools,body};
  }
  empty(parent, heading, detail = '') { const e = el(parent,'div','os-empty'); el(e,'strong','',heading); if (detail) el(e,'p','',detail); return e; }
  search(parent, placeholder, redraw) {
    const field = input(parent, placeholder, this.query);
    field.addEventListener('input', () => { this.query = field.value; this.listPage = 0; clearTimeout(this.searchTimer); this.searchTimer = setTimeout(()=>Promise.resolve().then(redraw).catch(e=>new Notice(e.message)),100); });
    return field;
  }
  pageRows(parent, values, render) {
    const size = 60, max = Math.max(0, Math.ceil(values.length/size)-1); this.listPage = Math.min(this.listPage,max);
    for (const value of values.slice(this.listPage*size,(this.listPage+1)*size)) render(value);
    if (max) {
      const pages = el(parent, 'div', 'os-pagination');
      const prev = btn(pages,'上一页',()=>{this.listPage--;return this.refresh(true);}); prev.disabled = this.listPage === 0;
      el(pages,'span','',`${this.listPage+1} / ${max+1} · ${values.length} 项`);
      const next = btn(pages,'下一页',()=>{this.listPage++;return this.refresh(true);}); next.disabled = this.listPage === max;
    }
  }
  /**
   * 课表页：左边一周的时间网格，右边「正在上 / 下一节」和本学期课程。
   *
   * 网格按分钟定位、按面板高度伸缩（每小时至少 40px，再矮就滚），
   * 互相重叠的课并排成几列而不是叠在一起——官方课表里本来就有重叠，
   * 画成叠在一起等于藏掉其中一节。
   */
  renderSchedule() {
    this.nowLine = null; this.classFocus = null;
    const t = this.snapshot.timetable;
    if (!t) {
      const card = this.panel(this.content,'还没有课表','','os-grow');
      this.empty(card.body,'库里还没有课表笔记','新建一篇笔记，frontmatter 写 type: timetable，正文放一张「星期 | 时间 | 课程 | 教室 | 起始日期 | 结束日期」的表格。改表格就是改课表。');
      return;
    }
    const now = new Date();
    this.scheduleWeek ||= 0;
    const anchor = TT.addDays(now, 7 * this.scheduleWeek);
    const week = TT.weekView(t.slots, anchor);
    const number = TT.weekNumber(t.slots, anchor);
    const colors = TT.palette(t.slots);
    const clashes = TT.conflicts(t.slots);
    const clashed = new Set(clashes.flatMap(c => [classKey(c.a), classKey(c.b)]));
    const layout = el(this.content,'div','os-schedule');

    const first = week.days[0].date, last = week.days[week.days.length - 1].date;
    const range = first.getMonth() === last.getMonth()
      ? `${first.getMonth()+1} 月 ${first.getDate()}–${last.getDate()} 日`
      : `${first.getMonth()+1} 月 ${first.getDate()} 日 – ${last.getMonth()+1} 月 ${last.getDate()} 日`;
    const board = this.panel(layout, number ? `第 ${number} 周` : '学期外', range, 'os-schedule-board');
    const step = (label, aria, offset) => { const b = btn(board.tools,label,()=>this.shiftWeek(offset),'os-quiet os-week-step'); b.setAttribute('aria-label',aria); return b; };
    step('‹','上一周',-1);
    const home = btn(board.tools,'本周',()=>this.shiftWeek(0),'os-quiet'); home.disabled = this.scheduleWeek === 0;
    step('›','下一周',1);

    const {first: h0, last: h1} = TT.hourRange(t.slots);
    const span = (h1 - h0) * 60;
    const grid = el(board.body,'div','os-week');
    grid.style.setProperty('--days', String(week.days.length));
    grid.style.setProperty('--hours', String(h1 - h0));
    el(grid,'span','os-week-corner');
    const todayKey = TT.keyOf(now);
    for (const day of week.days) {
      const head = el(grid,'div',`os-week-head${day.key === todayKey ? ' is-today' : ''}`);
      el(head,'span','os-week-weekday',day.label);
      el(head,'strong','os-week-date',String(day.date.getDate()));
    }
    const axis = el(grid,'div','os-week-axis');
    for (let h = h0; h <= h1; h++) el(axis,'span','os-week-hour',`${String(h).padStart(2,'0')}:00`).style.top = `${(h - h0) / (h1 - h0) * 100}%`;
    for (const day of week.days) {
      const col = el(grid,'div',`os-week-col${day.key === todayKey ? ' is-today' : ''}`);
      col.setAttribute('aria-label',`${day.label} ${day.items.length} 节课`);
      for (const {slot, lane, lanes} of day.items) {
        const key = classKey(slot);
        const block = btn(col,'',()=>this.selectClass(key),`os-class is-c${colors.get(slot.course.id)}`);
        block.dataset.key = key;
        block.style.top = `${(TT.minutes(slot.start) - h0 * 60) / span * 100}%`;
        block.style.height = `${(TT.minutes(slot.end) - TT.minutes(slot.start)) / span * 100}%`;
        block.style.left = `calc(${lane / lanes * 100}% + 2px)`;
        block.style.width = `calc(${100 / lanes}% - 4px)`;
        block.classList.toggle('is-narrow', lanes > 1);
        block.classList.toggle('is-selected', key === this.scheduleSelected);
        block.classList.toggle('is-clash', clashed.has(key));
        el(block,'strong','os-class-title',slot.course.title);
        el(block,'span','os-class-meta',`${slot.start}–${slot.end}`);
        el(block,'span','os-class-meta',slot.room);
        block.setAttribute('aria-label',`${day.label} ${slot.start} 到 ${slot.end}，${slot.course.title}，教室 ${slot.room}`);
        block.setAttribute('aria-pressed', String(key === this.scheduleSelected));
      }
      if (day.key === todayKey) { this.nowLine = el(col,'i','os-now-line'); this.nowLine.setAttribute('aria-hidden','true'); this.nowRange = [h0, h1]; }
    }
    if (!week.count) {
      const note = el(board.body,'p','os-week-empty', number ? '这周没有课。' : `这周在学期之外。本学期到 ${t.semesterEnd || '期末'}，点「本周」回到今天。`);
      note.setAttribute('role','status');
    }
    this.paintNowLine();

    const side = el(layout,'div','os-schedule-side');
    const focusHost = el(side,'div','os-class-focus-host');
    this.classFocus = {host: focusHost, t, colors, clashes};
    this.paintClassFocus();
    this.renderCourseKey(side, t, colors, clashes);
  }
  shiftWeek(offset) {
    this.scheduleWeek = offset === 0 ? 0 : (this.scheduleWeek || 0) + offset;
    this.scheduleSelected = '';
    return this.refresh(true);
  }
  selectClass(key) {
    this.scheduleSelected = this.scheduleSelected === key ? '' : key;
    // 只换选中态和右边那张卡，不重建整页：网格里十几块课，重建一次闪一下。
    for (const block of this.content.querySelectorAll('.os-class')) {
      const on = block.dataset.key === this.scheduleSelected;
      block.classList.toggle('is-selected', on);
      block.setAttribute('aria-pressed', String(on));
    }
    this.paintClassFocus();
  }
  /** 此刻线：只画在今天那一列，只在时间轴范围之内。 */
  paintNowLine() {
    const line = this.nowLine;
    if (!line?.isConnected) return;
    const [h0, h1] = this.nowRange, now = new Date();
    const at = (now.getHours() * 60 + now.getMinutes() - h0 * 60) / ((h1 - h0) * 60);
    line.hidden = at < 0 || at > 1;
    line.style.top = `${(Math.max(0, Math.min(1, at)) * 100).toFixed(2)}%`;
  }
  /**
   * 右上那张卡。默认回答「现在该去哪」：正在上的那节，否则下一节。
   * 点了网格里的某一节，就换成那一节；再点一次（或点「回到下一节」）换回来。
   */
  paintClassFocus() {
    const state = this.classFocus;
    if (!state?.host.isConnected) return;
    const {host, t, colors, clashes} = state, now = new Date();
    let slot = t.slots.find(s => classKey(s) === this.scheduleSelected), overline = '所选时段', picked = !!slot;
    if (!slot) {
      const current = TT.todayAgenda(t.slots, now).find(a => a.state === 'now');
      const next = TT.nextClass(t.slots, now);
      if (current) { slot = current.slot; overline = `正在上 · 还剩 ${current.endsIn} 分钟`; }
      else if (next) { slot = next.slot; overline = `下一节 · ${TT.relative(next)}`; }
    }
    host.replaceChildren();
    if (!slot) { const card = this.panel(host,'接下来没有课','','os-class-focus'); el(card.body,'p','os-muted',`本学期的课到 ${t.semesterEnd || '期末'} 为止。`); return; }
    const card = this.panel(host, slot.course.title, overline, `os-class-focus is-c${colors.get(slot.course.id)}`);
    const time = el(card.body,'div','os-class-time');
    el(time,'strong','',slot.start);
    el(time,'span','',`– ${slot.end} · ${TT.WEEKDAY_LABELS[slot.day]}`);
    const place = t.rooms[slot.room] || {};
    const where = el(card.body,'dl','os-class-facts');
    const fact = (term, value) => { if (!value) return; el(where,'dt','',term); el(where,'dd','',value); };
    // 地址是「街道 · 楼栋」，拆成两行：找教室时先认楼栋和楼层，街道是去校区时才看的。
    const [street, ...building] = String(place.address || '').split(' · ');
    fact('教室', slot.room);
    fact('楼栋', [building.join(' · '), place.floor].filter(Boolean).join(' · '));
    fact('地址', street);
    fact('教师', t.courses[slot.course.id]?.teacher);
    const notes = el(card.body,'div','os-chip-row');
    if (slot.doubtful) el(notes,'span','os-chip is-warm',`官方结束日期 ${slot.officialTo} · 待核实`);
    for (const c of clashes.filter(c => c.a === slot || c.b === slot)) {
      const other = c.a === slot ? c.b : c.a;
      el(notes,'span','os-chip is-alert',`与${other.course.title}重叠 ${c.start}–${c.end}`);
    }
    if (!notes.childElementCount) notes.remove();
    const actions = el(card.body,'div','os-class-actions');
    const catalog = (this.plugin.courseCatalog?.() || []).find(c => c.id === slot.course.id);
    if (slot.course.link) btn(actions,'课程笔记',()=>this.plugin.open(`${slot.course.link}.md`),'os-quiet');
    if (catalog) btn(actions,'开始学习',()=>this.plugin.startCourse(catalog),'os-primary');
    if (picked) btn(card.tools,'回到下一节',()=>this.selectClass(this.scheduleSelected),'os-quiet');
  }
  /** 本学期课程：色标、每周几节几小时。点一行打开那门课的笔记。 */
  renderCourseKey(parent, t, colors, clashes) {
    const byCourse = new Map();
    for (const slot of t.slots) {
      const entry = byCourse.get(slot.course.id) || {course: slot.course, count: 0, minutes: 0};
      entry.count++; entry.minutes += TT.minutes(slot.end) - TT.minutes(slot.start);
      byCourse.set(slot.course.id, entry);
    }
    const total = [...byCourse.values()].reduce((sum, e) => sum + e.minutes, 0);
    const card = this.panel(parent,'本学期课程',`${byCourse.size} 门 · 每周 ${+(total / 60).toFixed(1)} 小时`,'os-course-key');
    const list = el(card.body,'div','os-course-key-list');
    for (const entry of [...byCourse.values()].sort((a, b) => colors.get(a.course.id) - colors.get(b.course.id))) {
      const row = btn(list,'',()=>entry.course.link && this.plugin.open(`${entry.course.link}.md`),`os-course-key-row is-c${colors.get(entry.course.id)}`);
      el(row,'i','os-course-swatch');
      el(row,'strong','',entry.course.title);
      el(row,'span','',`${entry.count} 节 · ${+(entry.minutes / 60).toFixed(1)} 小时`);
    }
    // 隐藏的课不画进网格，但在这里留一行：不然它就是悄悄少了一门，过两周连自己都忘了为什么。
    const hidden = new Map((t.hiddenSlots || []).map(s => [s.course.id, s.course]));
    for (const course of hidden.values()) {
      const row = btn(list,'',()=>course.link && this.plugin.open(`${course.link}.md`),'os-course-key-row is-hidden');
      el(row,'i','os-course-swatch');
      el(row,'strong','',course.title);
      el(row,'span','','不上课 · 已隐藏');
      row.title = '课表笔记 frontmatter 的 hidden_courses 里列着它';
    }
    const foot = el(card.body,'div','os-course-key-foot');
    const pills = el(foot,'div','os-chip-row');
    if (clashes.length) el(pills,'span','os-chip is-alert',`官方课表有 ${clashes.length} 处重叠`);
    const doubtful = new Set(t.slots.filter(s => s.doubtful).map(s => s.course.title));
    if (doubtful.size) el(pills,'span','os-chip is-warm',`${[...doubtful].join('、')}结束日期待核实`);
    if (t.skipped?.length) el(pills,'span','os-chip is-alert',`${t.skipped.length} 行没读懂`);
    if (!pills.childElementCount) pills.remove();
    btn(foot,'打开课表笔记 ↗',()=>this.plugin.open(t.path),'os-quiet');
  }
  /**
   * 专注台。
   *
   * 三档模式（专注 / 短休 / 长休）走的是两个 phase：短休和长休都是 break，
   * 只是分钟数不同。timer-core 的 PHASES 是 ['focus','break']，加第三个要动
   * 共享状态机和它的迁移，而这里要的只是「一键切到 15 分钟」——
   * 界面上是三档，底下仍然是两态。
   */
  renderFocus(parent) {
    if (this.focusPanel) { parent.appendChild(this.focusPanel); return; }
    // 7.5.5：今日页右栏的第一块，和别的块一样是填充底、无描边；块头右边是「闪念」（点开一个玻璃弹层）。
    const p = this.plugin;
    const section = el(parent,'section','os-today-block os-today-focus');
    const head = el(section,'header','os-today-block-head'); el(head,'h3','','专注');
    const tools = el(head,'div','os-today-block-tools');
    btn(tools,'闪念',()=>openQuickNotes(this),'os-quiet os-today-link').setAttribute('aria-label','闪念：随手记一句，存入今日日记');
    const focus = {panel: section, body: el(section,'div','os-today-focus-body')};
    this.focusPanel = focus.panel;
    this.focusPanelOwner = this.owner('l-os-focus');
    if (!this.owner('l-os-focus')) {this.empty(focus.body,'专注插件未启用','在 Obsidian 插件设置中启用 L-OS 专注。');return;}

    // 凹陷的分段控件。选中项是一块浮在槽里的象牙玻璃。
    const modes = el(focus.body,'div','os-modes'); modes.setAttribute('role','tablist');
    this.modeButtons = new Map();
    for (const [id,label,phase,minutes] of FOCUS_MODES) {
      const b = btn(modes,label,async()=>{
        if (p.data.timer.status !== 'idle') throw Error('计时进行中，先结束再切换模式');
        if (p.data.timer.phase !== phase) await p.setPhase(phase);
        await this.owner('l-os-focus').setSettings({[phase==='focus'?'focusMinutes':'breakMinutes']:minutes});
        this.mode = id; await this.refresh(true);
      },'os-mode');
      b.setAttribute('role','tab');
      this.modeButtons.set(id,b);
    }

    // 读数和它外面那圈进度环。环画在 SVG 里：两条同心圆弧，底下一条是刻度轨，
    // 上面一条按剩余比例收缩，末端跟着一颗小圆点。
    const dial = el(focus.body,'div','os-dial');
    dial.innerHTML = DIAL_SVG;
    this.dialEl = dial;
    this.dialPainted = false;
    this.dialArc = dial.querySelector('[data-arc]');
    this.dialBead = dial.querySelector('[data-bead]');
    const face = el(dial,'div','os-dial-face');
    this.timerEl = el(face,'div','os-time'); this.timerEl.setAttribute('role','timer');
    this.timerDigits = [];
    // 悬浮在读数上才浮出来的加减号：调时长不再需要底下单独一张卡。
    const stepper = el(face,'div','os-time-step');
    const cap = () => p.data.timer.phase === 'focus' ? 180 : 60;
    const nudge = async (delta) => {
      if (p.data.timer.status !== 'idle') throw Error('计时进行中，时长改不了');
      const phase = p.data.timer.phase;
      // 夹在范围内再提交，而不是超出时抛错：加减号是连点的东西。
      const next = Math.min(cap(), Math.max(1, p.minutes() + delta));
      await this.owner('l-os-focus').setSettings({[phase==='focus'?'focusMinutes':'breakMinutes']:next});
      this.mode = ''; this.tick(); this.paintModes();
    };
    btn(stepper,'−',()=>nudge(-5),'os-step').setAttribute('aria-label','减少 5 分钟');
    btn(stepper,'+',()=>nudge(5),'os-step').setAttribute('aria-label','增加 5 分钟');

    // 目标轮次的小珠子。实心的是今天已完成的专注段，空心的是还没走到的。
    this.beadsEl = el(focus.body,'div','os-beads'); this.beadsEl.setAttribute('role','img');

    const actions = el(focus.body,'div','os-focus-controls');
    this.focusControls = actions;
    this.startButton = btn(actions,'开始专注',async()=>{await p.toggle(p.data.timer.task || '自由专注');this.tick();},'os-primary');
    this.stopButton = btn(actions,'结束',async()=>{await p.stop();await this.refresh(true);},'os-quiet os-stop');
    this.phaseButton = this.startButton; // tick 里旧的引用还在用，指向一个不会报错的节点
    // 在学什么：带任务开的计时写任务名，否则「自由专注」。
    this.focusBoundEl = el(focus.body,'p','os-today-bound');
  }

  /** 分段控件的选中态。手动调过分钟数之后三档都不亮——那时的时长不属于任何一档。 */
  paintModes() {
    if (!this.modeButtons) return;
    const p = this.plugin, t = p.data.timer, minutes = p.minutes();
    const hit = FOCUS_MODES.find(([,,phase,m]) => phase === t.phase && m === minutes);
    for (const [id,,,] of FOCUS_MODES.map(m=>[m[0],m[1],m[2],m[3]])) {
      const b = this.modeButtons.get(id);
      const on = !!hit && hit[0] === id;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
      b.disabled = t.status !== 'idle';
    }
  }

  /**
   * 进度环画的是**已过**，不是剩余。
   *
   * 第一版画的是剩余：整圈起步，随时间收缩。数字上没错，看着却是反的——
   * 弧在缩、圆点贴着弧尾逆时针往回退，而人盯着倒计时时期待的是一根像表针那样
   * 顺时针扫过去的东西。改成已过之后：起步空环、圆点在十二点，随时间顺时针长出来，
   * 一段专注正好扫满一圈，圆点始终在进度的头上。
   *
   * 过渡只在 running 时开，时长正好等于一拍（1s，线性）：每秒到一个新值、
   * 用整整一秒匀速走到位，接起来就是连续的。短于一拍会走走停停，
   * 长于一拍会永远落在后面。
   *
   * 暂停和归零时必须关掉过渡——归零是 100% 跳回 0%，带着过渡的话
   * 圆点会倒着绕一整圈，弧线也会反向缩回去。
   */
  paintDial() {
    if (!this.dialArc) return;
    const p = this.plugin, t = p.data.timer;
    const total = Math.max(1, t.status === 'idle' ? p.minutes()*60 : (t.duration || p.minutes()*60));
    const left = t.status === 'idle' ? total : Math.max(0, p.timerCore.remaining(t));
    const done = 1 - Math.max(0, Math.min(1, left / total));   // 已过的比例
    const live = t.status === 'running';
    // 先决定过渡开不开，再写新值：顺序反了，这一拍的跳变会带着上一拍的过渡。
    this.dialEl.classList.toggle('is-live', live && this.dialPainted);
    this.dialArc.style.strokeDashoffset = String(DIAL_LEN * (1 - done));
    // 组绕中心转，基准在 12 点。SVG 整体已经 -90°，这里不能再减一次——
    // 减两次的结果是圆点比弧尾整整差 90°，看着像两个互不相干的东西。
    this.dialBead.style.transform = `rotate(${done * 360}deg)`;
    this.dialBead.style.opacity = t.status === 'idle' ? '0' : '1';
    if (!this.dialPainted) {
      // 新挂载的表盘先落在当前进度，下一拍才启用动画，避免从整圈倒放。
      this.dialEl.getBoundingClientRect?.();
      this.dialPainted = true;
    }
  }

  /** 轮次珠子。今天完成了几段专注就点亮几颗，超过四段按四颗封顶。 */
  /**
   * 轮次珠子。建一次，之后只切 class。
   *
   * 原来每拍 replaceChildren 重建四个节点——一秒一次拆了重搭，屏幕上就是在闪。
   * 一秒钟里这四颗珠子几乎永远不变，重建的是同样的东西。
   */
  paintBeads() {
    if (!this.beadsEl) return;
    const done = Math.min(FOCUS_TARGET, this.snapshot?.focus?.completedToday ?? 0);
    if (this.beadsEl.childElementCount !== FOCUS_TARGET) {
      this.beadsEl.replaceChildren();
      for (let i = 0; i < FOCUS_TARGET; i++) el(this.beadsEl,'span','os-bead');
    }
    [...this.beadsEl.children].forEach((bead,i) => bead.classList.toggle('is-done', i < done));
    this.beadsEl.setAttribute('aria-label', `今日目标 ${FOCUS_TARGET} 段，已完成 ${done} 段`);
  }

  tick() {
    if(this.closed)return;
    const today=dayKey();
    if(this.lastDay&&this.lastDay!==today)this.refresh().catch(console.error);
    // 课表按分钟走：「进行中 / 下一节」和那条此刻线。只在分钟变了时动，
    // 不在每秒那一拍上重画——这一拍还喂着番茄钟。
    const minute=Math.floor(Date.now()/60000);
    // 今日页的「此刻」「还剩 N 分」按分钟走：分钟变了就刷新一次（签名里带着分钟，别的没变也会重画；专注表盘复用）。
    if(minute!==this.scheduleMinute){const first=this.scheduleMinute===undefined;this.scheduleMinute=minute;this.paintClassFocus();this.paintNowLine();if(!first&&this.tab==='today')this.refresh().catch(console.error);}
    this.lastDay=today;
    if (!this.timerEl || this.closed) return;
    const p=this.plugin,t=p.data.timer;
    const reading = clock(t.status==='idle'?p.minutes()*60:p.timerCore.remaining(t));
    this.timerEl.classList.toggle('is-long', reading.length > 5);
    if (this.timerDigits.length !== reading.length) {
      this.timerEl.replaceChildren();
      this.timerDigits = [...reading].map(char => el(this.timerEl,'span',char === ':' ? 'os-time-colon' : 'os-time-digit',char));
    } else {
      [...reading].forEach((char, i) => setText(this.timerDigits[i], char));
    }
    this.paintDial(); this.paintBeads(); this.paintModes();

    // 形变 CTA：空闲时只有一个通栏的大漆按钮，跑起来才裂成 暂停 / 结束。
    // 空闲时留一个按不动的「结束」，是在界面上摆一个永远没用的东西。
    const running = t.status!=='idle';
    setText(this.startButton,t.status==='running'?'⏸ 暂停':t.status==='paused'?'▶ 继续':t.phase==='focus'?'▶ 开始专注':'▶ 开始休息');
    setText(this.stopButton,'⏹ 结束');
    setText(this.focusBoundEl,t.taskId&&t.task?`在学：${t.task}`:running&&t.task?t.task:'自由专注');
    this.stopButton.hidden=!running;
    // 直接拿着容器的引用，不从按钮往上摸 parentElement——
    // 后者在无头 DOM 里是 undefined，而 smoke 就跑在那上面。
    this.focusControls.classList.toggle('is-running',running);
    if (!this.owner('l-os-focus')) {this.startButton.disabled=true;this.stopButton.disabled=true;}
  }
  updateBooks() { if (!this.closed) this.refresh().catch(console.error); }
  /**
   * 课堂回顾（数据见 class-ledger.js）：上一个上课日该补的、今天该记的、下一个上课日该准备的，
   * 下面是更早还没写完的。点一行打开那篇课堂笔记，没有就按模板建。
   *
   * 原来这一页是「这一天」的时间审计加几个复盘框，写进日记。框一个字都没填过，
   * 专注时段和热力页重复——每天真在写的是课堂笔记，这一页就只管它。
   */
  async renderDaily() {
    const panel=this.panel(this.content,'回顾','','os-fill os-ledger-panel');
    panel.head.hidden=true;
    const ledger=await this.plugin.classLedger?.();
    if(!panel.body.isConnected)return;
    if(!ledger){this.empty(panel.body,'还没有课表','库里放一篇 frontmatter 写 type: timetable 的课表笔记，这里按它列出每节课的笔记。');this.renderHeat(el(panel.body,'div','os-ledger'));return;}
    const colors=TT.palette(this.snapshot.timetable?.slots||[]);
    const board=el(panel.body,'div','os-ledger');
    const column=(label,day,none)=>{
      const col=el(board,'section','os-ledger-col');col.setAttribute('aria-label',label);
      const head=el(col,'header','os-ledger-head');el(head,'h3','',label);
      if(day.key)el(head,'span','',dayLabel(day.key));
      if(!day.rows.length)el(col,'p','os-ledger-none',none);
      return col;
    };
    const state=(parent,row)=>{
      const {note,status}=row,pages=note.pages,box=el(parent,'span','os-ledger-state');
      if(status==='missing')el(box,'span','os-chip is-alert','未建');
      else if(status==='empty')el(box,'span','os-chip is-warm','空壳');
      else if(status==='measuring')el(box,'span','os-ledger-pages',note.failed?'量不出页数':'正在量页数');
      else if(status==='done'){el(box,'span','os-chip','已总结');el(box,'span','os-ledger-pages',`${pages.toFixed(1)} 页`);}
      else{
        el(box,'span','os-ledger-pages',`${pages.toFixed(1)} / ${CL.TARGET_PAGES} 页`);
        const track=el(box,'span','os-read-track');el(track,'span','os-read-fill').style.width=`${Math.min(100,pages/CL.TARGET_PAGES*100).toFixed(1)}%`;
      }
      return box;
    };
    const noteRow=(parent,row,{withDate=false}={})=>{
      const {course,key,status}=row;
      const r=btn(parent,'',()=>this.plugin.openClassNote(course,dateForDay(key)),`os-ledger-row is-${status} is-c${colors.get(course.id)||1}`);
      el(r,'i','os-course-swatch');
      const main=el(r,'span','os-ledger-main');
      el(main,'strong','',course.title);
      el(main,'span','',withDate?dayLabel(key):row.sessions.map(s=>`${s.start}–${s.end}`).join('、'));
      state(r,row);
      const pages=row.note.pages;
      r.setAttribute('aria-label',`${dayLabel(key)} ${course.title}：${CL.STATUS_LABEL[status]}${pages?`，${pages.toFixed(1)} 页`:''}。${status==='missing'?'新建':'打开'}课堂笔记`);
      return r;
    };
    const prev=column('上次',ledger.prev,'还没上过课');
    for(const row of ledger.prev.rows)noteRow(prev,row);
    const today=column('今天',ledger.today,'今天没有课');
    btn(el(today.querySelector('.os-ledger-head'),'div','os-ledger-tools'),'选择课程',()=>this.openNoteCourses(),'os-quiet');
    for(const row of ledger.today.rows)noteRow(today,row);
    // 下一个上课日：笔记还不存在，点一行打开这门课上一次的笔记——上课前翻一遍上次讲到哪。
    const next=column('下次',ledger.next,'学期内没有下一节了');
    for(const row of ledger.next.rows){
      const last=row.last;
      const r=btn(next,'',()=>last&&this.plugin.open(last.path),`os-ledger-row is-next is-c${colors.get(row.course.id)||1}`);
      r.disabled=!last;
      el(r,'i','os-course-swatch');
      const main=el(r,'span','os-ledger-main');
      el(main,'strong','',row.course.title);
      el(main,'span','',row.sessions.map(s=>`${s.start}–${s.end} · ${s.room}`).join('、'));
      el(r,'span','os-ledger-pages',last?`上次 ${dayLabel(last.key)}`:'还没有笔记');
      r.setAttribute('aria-label',`${dayLabel(row.key)} ${row.course.title}，${row.sessions.map(s=>`${s.start} 到 ${s.end}，教室 ${s.room}`).join('；')}。${last?`打开 ${dayLabel(last.key)} 的课堂笔记`:'这门课还没有课堂笔记'}`);
    }
    // 更早还没写完的：没有就不画这一块。
    if(ledger.backlog.length){
      board.classList.add('has-backlog');
      const more=el(board,'section','os-ledger-col os-ledger-backlog');more.setAttribute('aria-label','更早还没写完');
      const head=el(more,'header','os-ledger-head');el(head,'h3','',`更早还没写完 · ${ledger.backlog.length}`);
      el(head,'span','',`最近 ${CL.BACKLOG_DAYS} 天`);
      const list=el(more,'div','os-ledger-list');
      for(const row of ledger.backlog)noteRow(list,row,{withDate:true});
    }
    this.renderHeat(board);
  }
  /** 哪些课记笔记。写回课表笔记的 frontmatter（no_notes），关窗后刷新。 */
  openNoteCourses() {
    const t=this.snapshot.timetable;
    if(!t)return;
    const modal=new Modal(this.plugin.app);
    modal.onOpen=()=>{
      const root=modal.contentEl;root.classList.add('os-modules','os-modules-modal','os-note-courses');
      el(root,'h2','','记课堂笔记的课');
      el(root,'p','','默认是课表上有时间的课。取消勾选的课不再出现在课堂回顾里，也不再每天挂「总结笔记」任务。设置写在课表笔记的 no_notes 里。');
      for(const {course,on} of CL.timetableCourses(t)){
        const row=el(root,'label','os-file-row os-note-course');
        const box=el(row,'input');box.type='checkbox';box.checked=on;box.setAttribute('aria-label',`${course.title} 记课堂笔记`);
        el(row,'strong','',course.title);
        box.onchange=async()=>{box.disabled=true;try{await this.plugin.setNoteCourse(course.id,box.checked);}catch(e){box.checked=!box.checked;new Notice(e.message);}finally{box.disabled=false;}};
      }
    };
    modal.onClose=()=>this.refresh(true).catch(console.error);
    modal.open();
  }
  /**
   * 学习热力：回顾页账本下面那一行，左边两栏宽的方格，右边一栏是选中那天的时段。
   * 原来是回顾里单独一段，要在页头切过去；账本三栏占不满一页，下面空着一大块，就搬下来了。
   * 页头那四个大数字（今日番茄、今日时长、近 12 周番茄、有记录天数）不再单列：
   * 今天的两项就是右栏选中今天时的读数，另两项并进方格上面那一行说明。
   *
   * 横轴是周，周数跟着卡的宽度走：格子边长由这一行的高度定（一屏放下），
   * 固定 12 周时两栏宽的卡只铺满左半边。现在放得下几周就画几周，至少 12、至多 53（一年）。
   * 窗口变了只重画方格，不重画整页。纵轴是星期几，格子够大就七天都标。
   */
  renderHeat(board) {
    this.heatObserver?.disconnect(); this.heatObserver = null;
    // 一年的数据一次算好：右栏要能查到任何一格那天，方格按宽度截最近几周。
    const heat = heatmapData(this.plugin.data.sessions || [], {weeks: 53});
    const todayKey = dayKey();
    const today = heat.days.find(day => day.key === todayKey) || {key:todayKey,seconds:0,minutes:0,count:0,sessions:[],level:0};
    const selected = heat.days.find(day => day.key === this.heatmapDay) || today;
    this.heatmapDay = selected.key;
    const section = (cls, label) => {
      const col = el(board,'section',`os-ledger-col ${cls}`); col.setAttribute('aria-label',label);
      const head = el(col,'header','os-ledger-head'); el(head,'h3','',label);
      return {col, head};
    };

    const chart = section('os-heat-chart','学习热力');
    const summary = el(chart.head,'span','');
    const heatmapLine = el(chart.col,'div','os-heatmap-line');
    const legend = el(chart.col,'div','os-heatmap-legend');
    el(legend,'span','os-muted','少');
    for (const level of [0,1,2,3,4]) el(legend,'i',`os-heat-swatch os-heat-level-${level}`);
    el(legend,'span','os-muted','多');
    el(legend,'span','os-muted os-heatmap-hint','按每日专注时长加深 · 点一天看那天的时段');
    let shown = '';
    const paint = () => {
      const {weeks, labels} = this.heatAxes(heatmapLine);
      if (`${weeks}/${labels}` === shown) return;
      shown = `${weeks}/${labels}`;
      const days = heat.days.slice(-weeks * 7);
      summary.textContent = `近 ${weeks} 周 · ${days.filter(d => d.count).length} 天有记录 · ${days.reduce((n, d) => n + d.count, 0)} 个番茄钟`;
      heatmapLine.replaceChildren();
      heatmapLine.style.setProperty('--heat-weeks', String(weeks));
      const weekdays = el(heatmapLine,'div','os-heatmap-weekdays');
      for (const label of labels === 'all' ? ['一','二','三','四','五','六','日'] : ['一','','三','','五','','日']) el(weekdays,'span','',label);
      const chartWrap = el(heatmapLine,'div','os-heatmap-chart-wrap');
      const months = el(chartWrap,'div','os-heatmap-months');
      months.style.gridTemplateColumns = `repeat(${weeks}, var(--heat-cell))`;
      let previousMonth = '';
      for (let week = 0; week < weeks; week++) {
        const first = days[week * 7];
        const month = first?.key?.slice(0, 7) || '';
        const label = month && month !== previousMonth ? `${dateForDay(first.key).getMonth() + 1}月` : '';
        // 最左边那一列常是上个月的尾巴：离下个月不到两列就不标，免得「4月」「5月」挤在一起。
        const nextMonth = days[(week + 2) * 7]?.key?.slice(0, 7);
        const cramped = week === 0 && nextMonth && nextMonth !== month;
        el(months,'span','',cramped ? '' : label); previousMonth = month;
      }
      const grid = el(chartWrap,'div','os-heatmap-grid');
      grid.style.gridTemplateColumns = `repeat(${weeks}, var(--heat-cell))`;
      for (const [index, day] of days.entries()) {
        const cell = btn(grid,'',()=>{this.heatmapAll=false;this.heatmapDay=day.key;return this.refresh(true);},`os-heatmap-cell os-heat-level-${day.level}${day.key===selected.key&&!this.heatmapAll?' is-selected':''}`);
        cell.style.gridColumn = String(Math.floor(index / 7) + 1); cell.style.gridRow = String(index % 7 + 1);
        cell.title = dayTooltip(day); cell.setAttribute('aria-label',dayTooltip(day));
        if (day.key > todayKey) { cell.classList.add('is-future'); cell.disabled = true; }
      }
    };
    paint();
    const RO = this.contentEl?.ownerDocument?.defaultView?.ResizeObserver;
    if (RO) { this.heatObserver = new RO(() => { if (heatmapLine.isConnected) paint(); }); this.heatObserver.observe(chart.col); }

    const detail = section('os-heat-detail',this.heatmapAll?'全部专注记录':'当日记录');
    const tools = el(detail.head,'div','os-ledger-tools');
    btn(tools,'今天',()=>{this.heatmapAll=false;this.heatmapDay=todayKey;return this.refresh(true);},'os-quiet');
    btn(tools,this.heatmapAll?'看这一天':'全部记录',()=>{this.heatmapAll=!this.heatmapAll;this.listPage=0;return this.refresh(true);},'os-quiet');
    const body = detail.col;
    if (this.heatmapAll) {
      const all = [...this.plugin.data.sessions].filter(s => s.phase === 'focus').sort((a,b) => b.endedAt - a.endedAt);
      if (!all.length) { this.empty(body,'还没有专注记录','完成一段专注后，这里会按时间倒序列出全部番茄钟。'); return; }
      el(body,'p','os-overline',`共 ${all.length} 个番茄钟 · 按结束时间倒序`);
      this.pageRows(body,all,s => {
        const row = el(body,'div','os-file-row');
        const copy = el(row,'div','os-row-main'); el(copy,'strong','',s.task);
        el(copy,'p','os-muted',`${dayLabel(dayKey(s.endedAt))} · ${sessionRange(s)}`);
        el(row,'span','os-tag',`${durationLabel(s.seconds)} · ${s.completed?'完成':'提前结束'}`);
      });
      return;
    }
    el(body,'h4','os-heat-day-title',dayLabel(selected.key));
    const dayStats = el(body,'div','os-heat-day-stats');
    for (const [value,label] of [[selected.count,'番茄钟'],[durationLabel(selected.seconds),'总时长']]) {
      const metric = el(dayStats,'div'); el(metric,'strong','',String(value)); el(metric,'span','',label);
    }
    if (!selected.sessions.length) {
      el(body,'p','os-ledger-none','这天没有番茄钟；完成一段专注后，这里显示开始—结束时段和实际时长。');
      return;
    }
    const sessions = el(body,'div','os-heat-session-list');
    for (const session of selected.sessions) {
      const row = el(sessions,'div','os-heat-session');
      const time = el(row,'div','os-heat-session-time'); el(time,'strong','',sessionRange(session)); el(time,'span','os-tag',durationLabel(session.seconds));
      const copy = el(row,'div','os-row-main'); el(copy,'strong','',session.task); el(copy,'p','os-muted',session.completed?'完整完成':'提前结束');
    }
  }
  /**
   * 方格画几周、星期几标几个。格子边长取这一行上算好的 --heat-h（按卡的高度，见 styles.css），
   * 再看这一行的宽度放得下几周。一栏竖排（窄屏）时高度不限制格子，照旧 12 周。
   */
  heatAxes(line) {
    const fallback = {weeks: 12, labels: 'odd'};
    try {
      const win = line.ownerDocument.defaultView, board = line.closest('.os-ledger');
      if (!board || win.getComputedStyle(board).gridTemplateColumns.split(' ').length < 2) return fallback;
      const byHeight = Math.max(8, Math.min(40, parseFloat(win.getComputedStyle(line).getPropertyValue('--heat-h')) || 30));
      const weeks = Math.max(12, Math.min(53, Math.floor((line.clientWidth - 36) / (byHeight + 5))));
      const cell = Math.min(byHeight, (line.clientWidth - 36) / weeks - 5);
      return {weeks, labels: cell >= 14 ? 'all' : 'odd'};
    } catch { return fallback; }
  }
  /** 页头的「← 课名」「← 今日」：从课程主页或今日页跳过来的那一页才有（page-links.js）。 */
  paintCourseReturn() {
    const back = this.courseReturn, show = !!back && back.tab === this.tab;
    this.returnEl.hidden = !show;
    if (!show) return;
    this.returnEl.textContent = `← ${back.title}`;
    this.returnEl.setAttribute('aria-label', back.from === 'today' ? '回到今日' : back.from === 'outcomes' ? '回到学习进展' : back.from === 'books' ? '回到书架'
      : back.course ? `回到${back.title}的课程主页` : '回到学习');
  }
  async backToCourse() {
    const back = this.courseReturn;
    if (!back) return;
    // 从今日页跳过来的（page-links 的 TODAY）：回今日页。
    if (back.from === 'today') { this.courseReturn = null; await this.setTab('today'); return; }
    // 从书架右上角「知识地图 ›」进来的（page-links 的 fromShelf）：回书架，停在那门课。
    if (back.from === 'books') { this.shelfState = {...(this.shelfState || {}), course: back.course || ''}; this.courseReturn = null; await this.setTab('books'); return; }
    // 从学习进展跳过来的（page-links 的 fromProgress）：回学习进展，停在那门课。
    if (back.from === 'outcomes') { this.outcomeState = {...(this.outcomeState || {}), course: back.course || '', path: ''}; this.courseReturn = null; await this.setTab('outcomes'); return; }
    this.learnState = {...(this.learnState || {}), course: back.course};
    this.plugin.data.learnCourse = back.course;
    this.courseReturn = null;
    await this.setTab('courses');
  }
  renderKnowledge() { return renderKnowledge(this); }
  async showKnowledge(course='', key='') {
    this.knowledgeState={query:'',course,type:'',review:'',key,mobile:!!key,jump:true};
    await this.setTab('library');
  }
  async showMap(course='',key='',source='') {
    this.mapState={course,key,source,expanded:[],mobile:!!(key||source),cardOpen:!!(key||source)};
    await this.setTab('knowledge');
  }
  /** 学习进展。带 path：那份精简笔记在右边笔记卡里打开（概念卡的「记忆线索」、复习页的「查看关联内容」）。 */
  async showOutcomes(course='',path='') {
    this.outcomeState={...(this.outcomeState||{}),course,path};
    await this.setTab('outcomes');
  }
  async showSummary(entry) {
    this.summaryState={query:'',course:entry.courseIds[0]||'',date:entry.date||'',path:entry.path,mobileDetail:true};
    await this.setTab('summaries');
  }
  renderRecall() {
    const panel=this.panel(this.content,'间隔复习','','os-fill');
    btn(panel.tools,'写今日复盘',()=>this.plugin.openDaily(),'os-quiet');
    const toolbar=el(panel.panel,'div','os-toolbar');panel.panel.insertBefore(toolbar,panel.body);
    const segments=el(toolbar,'div','os-segments');
    for(const [id,label] of [['due','到期复习'],['all','全部队列']])btn(segments,label,()=>{this.reviewMode=id;this.listPage=0;return this.refresh(true);},(this.reviewMode||'due')===id?'is-active':'');
    const recall=this.owner('l-os-recall');if(!recall){this.empty(panel.body,'复习插件未启用','请启用 L-OS 间隔复习。学习进展仍可查看已有的学习与自测记录。');return;}
    const cards=this.snapshot.cards.filter(c=>this.reviewMode==='all'||c.due<=Date.now());
    if(!cards.length){this.empty(panel.body,'这一轮完成了','去学习进展看看待补强的内容，或在读 PDF 时把某张卡片加入队列。');btn(panel.body,'看学习进展',()=>this.setTab('outcomes'),'os-primary');}
    // 队列里现在有两种东西：整篇笔记，和 l-os-study 的卡片。
    // key 是调度键，path 是它所在的文件——卡片两者不同，操作一律用 key。
    const study=this.owner('l-os-study');
    this.pageRows(panel.body,cards,c=>{
      const card=c.cardId?study?.findCard?.(c.path,c.cardId):null;
      const row=el(panel.body,'div','os-file-row');const d=el(row,'div','os-row-main');
      el(d,'strong','',card?card.title:title(c.path));
      const meta=el(d,'div','os-row-meta');
      if(c.cardId)el(meta,'span','os-chip',card?(card.kind||'卡片'):'卡片已删除');
      el(meta,'span','os-chip',`${c.reviews||0} 次复习`);
      el(meta,'span','os-chip',c.due<=Date.now()?'现在到期':`${new Date(c.due).toLocaleDateString('zh-CN')} 到期`);
      el(meta,'span','os-chip',`间隔 ${c.interval||0} 天`);
      btn(row,'开始回忆',()=>recall.review(c.key),'os-primary');
      btn(row,'查看关联内容',()=>this.snapshot.files.some(f=>f.path===c.path&&this.plugin.app.metadataCache?.getFileCache?.(f)?.frontmatter?.type==='learning-outcome')?this.showOutcomes('',c.path):this.showKnowledge('',c.key),'os-quiet');
      btn(row,'移出队列',async()=>{await recall.remove(c.key);await this.refresh(true);},'os-quiet');});
  }
  /**
   * 朗读页：一张玻璃底（同今日页的外壳），底里交给 l-os-reader 的 renderPanel。
   * 插件没启用时只画一句空状态，不留按下去没反应的按钮。
   */
  renderReader() {
    const reader = this.owner('l-os-reader');
    this.readerOwner = reader || null;
    const panel = this.panel(this.content, '背景朗读', '', 'os-fill os-reader-panel');
    panel.head.hidden = true;
    const body = panel.body; body.classList.add('os-reader-host'); delete body.dataset.scroll; body.tabIndex = -1;
    if (!reader?.renderPanel) { this.empty(body, '背景朗读插件未启用', '在 Obsidian「设置 → 第三方插件」里启用「L-OS 背景朗读」。'); return; }
    const mount = reader.renderPanel(body, {onChange: () => { if (this.tab === 'reader') setText(this.pageStatusEl, this.pageStatus()); }});
    this.readerCleanup = () => mount.destroy();
  }
  showModules() {
    const modal=new Modal(this.plugin.app);modal.onOpen=()=>{
      // 五个模块锁步同一个版本号，所以只显示一个。此前逐个读 owner.manifest.version
      // 显示五个数字，那是它们各自漂移时代的遗留；兜底字面量 '5.4.0' 也早已过期。
      const version=this.plugin.manifest?.version || '';
      modal.contentEl.classList.add('os-modules','os-modules-modal');el(modal.contentEl,'h2','',`Learning OS ${version}`);el(modal.contentEl,'p','','模块可以单独停用，版本随整体发布。');
      for(const [id,label] of MODULES){const owner=this.owner(id);const row=el(modal.contentEl,'div','os-file-row');el(row,'strong','',label);el(row,'span','',owner?'已启用':'未启用');}
      btn(modal.contentEl,'打开版本迭代',()=>{modal.close();return this.plugin.openVersionLog();},'os-primary');
      // 知识地图（7.11.0 并进学习）不在侧栏了，Alt+4 照旧：按键表从 NAV_KEYS 列，不从侧栏列。
      const keyLabel=id=>NAV.find(([nav])=>nav===id)?.[1]||LEAF_LABELS[id]||id;
      el(modal.contentEl,'p','os-muted',`导航快捷键：${Object.entries(NAV_KEYS).sort((a,b)=>(a[1]||10)-(b[1]||10)).map(([id,key])=>`Alt+${key} ${keyLabel(id)}`).join(' · ')}。可在 Obsidian 快捷键设置中搜索「L-OS 工作台：切换到」改键。窄窗口用页内切换查看行动或专注，列表可单独滚动。`);
    };modal.open();
  }
}
module.exports = {ConsoleView, NAV, NAV_KEYS, LEAF_LABELS, LEAVES};
