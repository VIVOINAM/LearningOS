"use strict";
const { Plugin, Modal, Notice, parseYaml, loadMathJax, MarkdownRenderer, Component } = require('obsidian');
const {openReading}=require('../shared/open-reading');
const {ensureFile} = require('../shared/vault-utils');
const {coalescedJob} = require('../shared/coalesced-job');
const FormulaInput = require('../shared/formula-input');
const PracticeStore = require('./practice-store');
const {el, btn: domBtn} = require('../shared/dom');
const {ReadingFlow} = require('./reading-flow');
const {ReadingRail} = require('./reading-rail');
const {insertQuickNote} = require('./scratchpad-model');
const {parseTimetable, todayAgenda, activeOn} = require('./timetable-model');
const CN = require('./class-notes');
const TM = require('./task-model');
const CL = require('./class-ledger');
const {measureNote} = require('./note-pages');
const CI = require('./course-index');
const {focusExplorerFolder} = require('./focus-explorer');
const WB = require('./webeep-sync');
const { WeBeepGuideModal } = require('./webeep-guide-modal');
const { ConsoleView, NAV: NAV_TABS, NAV_KEYS, LEAF_LABELS, LEAVES } = require("./console-view.js");
const HomeBridge = require("./home-bridge.js");
// A bundled fallback keeps the workbench compatible when the standalone timer plugin is disabled.
const T = require("../shared/disabled-timer.js");
const VIEW = 'l-os-workbench';
// 旧主面板留下的十个路径常量只剩版本日志还在用，其余九个已随 V4 导航移除。
const PATH = { versions: '00 工作台/版本迭代.md' };
const isTextbook = f => !!f && /\.pdf$/i.test(f.path);
// 课程文件夹里的 MATLAB 脚本。点链接由 l-os-code 在库内打开；它停用时 Obsidian 交给系统默认程序。
const isCode = f => !!f && /\.m$/i.test(f.path);
const { day } = require("../shared/date");
function countdownDays(value, now = new Date()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return null;
  const [year, month, date] = value.split('-').map(Number);
  const target = new Date(0); target.setUTCFullYear(year, month - 1, date); target.setUTCHours(0,0,0,0);
  if (year < 1 || target.getUTCFullYear() !== year || target.getUTCMonth() !== month - 1 || target.getUTCDate() !== date) return null;
  return Math.round((target.getTime() - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000);
}
const clean = s => String(s).replace(/[\r\n]+/g, ' ').trim();
const table = s => clean(s).replace(/\|/g, '／');
const button = (parent, text, action, cls='') =>
  domBtn(parent, text, action, `cw-button ${cls}`, error => new Notice(error.message));
const COURSES = [{"id": "060116", "title": "材料科学与技术", "italian": "SCIENZA E TECNOLOGIA DEI MATERIALI", "semester": 2, "credits": 10, "teacher": "DIAMANTI MARIA VITTORIA"}, {"id": "057274", "title": "静力学与结构力学", "italian": "STATICA E SCIENZA DELLE COSTRUZIONI", "semester": 1, "credits": 10, "teacher": "BRUGGI MATTEO"}, {"id": "060112", "title": "化工过程计算", "italian": "CALCOLI DI PROCESSO DELL’INGEGNERIA CHIMICA", "semester": 1, "credits": 5, "teacher": "MEHL MARCO"}, {"id": "086552", "title": "电工学", "italian": "ELETTROTECNICA", "semester": 1, "credits": 7, "teacher": "SPADACINI GIORDANO"}, {"id": "089257", "title": "流体力学与化工基础", "italian": "MECCANICA DEI FLUIDI CON FONDAMENTI DI INGEGNERIA CHIMICA", "semester": 1, "credits": 10, "teacher": "FRASSOLDATI ALESSIO"}, {"id": "052475", "title": "数学分析 II", "italian": "ANALISI MATEMATICA II", "semester": 2, "credits": 10, "teacher": "COLOMBO FABRIZIO"}, {"id": "060110", "title": "工业实验", "italian": "SPERIMENTAZIONE INDUSTRIALE", "semester": 2, "credits": 5, "teacher": "STAGNI ALESSANDRO"}, {"id": "097536", "title": "化工工程热物理基础", "italian": "FONDAMENTI DI FISICA TECNICA PER L’INGEGNERIA CHIMICA", "semester": 2, "credits": 5, "teacher": "CELLESI FRANCESCO"}, {"id": "082919", "title": "数学分析 I 与几何", "italian": "ANALISI MATEMATICA I E GEOMETRIA", "semester": 1, "credits": 10, "teacher": "DELLORE FILIPPO"}];
const coursePath = c => `03 知识库/我的课程/2026-27/${c.id} ${c.title}.md`;
const courseState = (p,c) => Object.assign({next:'',exam:'',books:[],folders:[]},p.data.courses?.[c.id]);
function courseBooks(p,c) {
 const state=courseState(p,c),files=p.app?.vault?.getFiles?.()||[];
 const folders=state.folders.map(path=>path.replace(/\/$/,''));
 return [...new Set([...state.books,...files.filter(f=>isTextbook(f)&&folders.some(folder=>f.path.startsWith(folder+'/'))).map(f=>f.path).sort((a,b)=>a.localeCompare(b,'zh-CN',{numeric:true}))])];
}
// 关联文件夹里的 .m 脚本。dir 是相对这个文件夹的子目录，name 是文件名。
// 先按子目录再按文件名排，数字按数值比（ex2 在 ex10 前）；用英文排序规则，E00 排在「附加练习」前面，和资料索引一致——
// 中文排序规则会把汉字排到拉丁字母前面，习题课第 0 次反而落到附加练习后头。
function courseCode(p,c) {
 const folders=courseState(p,c).folders.map(path=>path.replace(/\/$/,'')),files=p.app?.vault?.getFiles?.()||[];
 const rows=[],cmp=(a,b)=>a.localeCompare(b,'en',{numeric:true,sensitivity:'base'});
 for(const f of files){
  if(!isCode(f))continue;const folder=folders.find(folder=>f.path.startsWith(folder+'/'));if(!folder)continue;
  const label=f.path.slice(folder.length+1),cut=label.lastIndexOf('/');
  rows.push({path:f.path,label,dir:cut<0?'':label.slice(0,cut),name:label.slice(cut+1)});
 }
 return rows.sort((a,b)=>cmp(a.dir,b.dir)||cmp(a.name,b.name));
}
// 按子目录分组：目录名只写一次，脚本缩进在它下面、只写文件名。原来每行都是「02 习题课/附加练习 …/ex01_….m」，
// 一半的字在重复同一个目录。没有代码的课不出这一节，免得八门课的主页各多一行「暂无」。
function codeSection(rows) {
 if(!rows.length)return [];
 const out=['','### 关联代码'],safe=s=>s.replace(/[|\]]/g,' ');let dir=null;
 for(const r of rows){
  if(r.dir&&r.dir!==dir)out.push(`- ${safe(r.dir.split('/').pop())}`);
  dir=r.dir;
  out.push(`${r.dir?'\t':''}- [[${r.path}|${safe(r.name)}]]`);
 }
 return out;
}
// 一门课可以关联很多份教材。凡是「只能要一份」的地方都走这里：
// 优先上次在读的那一份，否则按排序取第一份，而不是永远取第一份。
const preferredBook = (p,c,paths=courseBooks(p,c)) =>
  (paths.includes(p.data.lastTextbook)?p.data.lastTextbook:paths[0])||'';
function courseStats(p,c) {
  const start=new Date();start.setDate(start.getDate()-(start.getDay()+6)%7);const monday=day(start);
  let seconds=0,questions=0;
  for(const path of courseBooks(p,c)) {
    const r=p.study?.data?.records?.[path];if(!r)continue;
    for(const [date,value] of Object.entries(r.daily||{}))if(date>=monday&&date<=day())seconds+=value;
    questions+=(r.annotations||[]).filter(a=>a.kind==='question'&&!a.resolved).length;
  }
  return {minutes:Math.round(seconds/60),questions};
}
class CourseSettings extends Modal {
  constructor(p,c){super(p.app);this.p=p;this.c=c;}
  onOpen(){
    const p=this.p,c=this.c,state=courseState(p,c),root=this.contentEl;root.classList.add('cw-capture-modal');
    el(root,'h2','',c.title+' · 设置');el(root,'p','cw-muted',c.italian);
    const field=(label,type,value)=>{const wrap=el(root,'label','cw-countdown-field',label),input=el(wrap,'input','');input.type=type;input.value=value;return input;};
    const next=field('学到哪里 / 下一步','text',state.next);next.placeholder='例如：第三章，完成例题 3.2';
    const exam=field('考试日期（可留空）','date',state.exam);exam.min='0001-01-01';exam.max='9999-12-31';
    el(root,'p','cw-muted','关联教材后，按这些 PDF 汇总本周学习时长和待解疑问。第一份为默认学习教材。');
    el(root,'h3','','关联文件夹');
    el(root,'p','cw-muted','自动包含所选文件夹及子文件夹中的 PDF，之后新增教材也会自动纳入。');
    const folderList=el(root,'div','cw-course-picker'),folderChecks=[];
    const folderPaths=[...new Set([...state.folders,...(p.app.vault.getAllLoadedFiles?.()||[]).filter(f=>Array.isArray(f.children)&&f.path!=='/').map(f=>f.path)])].sort((a,b)=>a.localeCompare(b,'zh-CN',{numeric:true}));
    const search=el(root,'input','cw-library-search');search.placeholder='筛选文件夹';search.setAttribute('aria-label','筛选关联文件夹');folderList.before(search);
    for(const path of folderPaths){const label=el(folderList,'label','cw-course-book-choice'),cb=el(label,'input','');cb.type='checkbox';cb.checked=state.folders.includes(path);el(label,'span','',path);folderChecks.push({path,cb,label});}
    search.oninput=()=>{for(const item of folderChecks)item.label.hidden=!item.path.toLocaleLowerCase().includes(search.value.trim().toLocaleLowerCase());};
    if(!folderPaths.length)el(folderList,'p','cw-muted','请先在当前 Obsidian 库中创建教材文件夹。');
    const individual=el(root,'details','');el(individual,'summary','','单独关联 PDF（可选）');
    // 库里一有几十份 PDF（插图、讲义），不带筛选就翻不动；路径也要排序，否则顺序由扫盘顺序决定。
    const paths=[...new Set([...state.books,...(p.app.vault.getFiles?.()||[]).filter(isTextbook).map(f=>f.path)])].sort((a,b)=>a.localeCompare(b,'zh-CN',{numeric:true}));
    const bookSearch=el(individual,'input','cw-library-search');bookSearch.placeholder='筛选 PDF（文件名或所在文件夹都行）';bookSearch.setAttribute('aria-label','筛选单独关联的 PDF');
    const list=el(individual,'div','cw-course-picker'),checks=[];
    if(!paths.length)el(list,'p','cw-muted','请先将 PDF 放入 book、教材或课程文件文件夹。');
    for(const path of paths){const label=el(list,'label','cw-course-book-choice'),cb=el(label,'input','');cb.type='checkbox';cb.checked=state.books.includes(path);el(label,'span','',path);checks.push({path,cb,label});}
    // 筛掉的条目只是藏起来，勾选状态照样算进保存，免得筛完再保存把已选的丢了。
    bookSearch.oninput=()=>{const q=bookSearch.value.trim().toLocaleLowerCase();for(const item of checks)item.label.hidden=!!q&&!item.path.toLocaleLowerCase().includes(q);};
    const actions=el(root,'div','cw-modal-actions');
    const save=button(actions,'保存',async()=>{
      if(exam.value&&countdownDays(exam.value)===null){new Notice('请选择有效考试日期。');return;}
      save.disabled=true;
      try{await p.run(async()=>{p.data.courses||={};const previous=p.data.courses[c.id];p.data.courses[c.id]={next:clean(next.value),exam:exam.value,books:checks.filter(x=>x.cb.checked).map(x=>x.path),folders:folderChecks.filter(x=>x.cb.checked).map(x=>x.path)};try{await p.save();}catch(e){p.data.courses[c.id]=previous;throw e;}await p.syncCourse(c);await p.refresh();});this.close();}finally{save.disabled=false;}
    },'cw-primary');button(actions,'取消',()=>this.close(),'cw-link');
  }
  onClose(){this.contentEl.empty();}
}
// 关联了两份以上教材时，「打开教材」先问一句要哪一份。
// 一份的时候不弹——为一个没得选的选择多点一次，不值。
class CourseBooks extends Modal {
  constructor(p,c,paths){super(p.app);this.p=p;this.c=c;this.paths=paths;}
  onOpen(){
    const p=this.p,root=this.contentEl;root.classList.add('cw-capture-modal');
    const header=el(root,'div','cw-course-books-header');
    el(header,'h2','',this.c.title+' · 选一份教材');
    button(header,'打开本地文件夹',()=>p.openCourseFolder(this.c),'cw-link cw-open-course-folder');
    const last=preferredBook(p,this.c,this.paths);
    const search=el(root,'input','cw-library-search');
    search.placeholder='筛选教材（文件名或所在文件夹都行）';search.setAttribute('aria-label','筛选这门课的教材');
    const list=el(root,'div','cw-library-results'),rows=[];
    // 上次在读的排在最前：教材一多，最常回去的就是它。
    for(const path of [last,...this.paths.filter(x=>x!==last)].filter(Boolean)) {
      const row=button(list,'',async()=>{
        const file=p.app.vault.getAbstractFileByPath(path);
        if(!isTextbook(file)){new Notice('这份教材已移动或删除，请在课程设置里重新关联。');return;}
        this.close();await p.openTextbook(file);
      },'cw-course-book-open');
      const main=el(row,'span','cw-course-book-main');
      el(main,'strong','',path.split('/').pop().replace(/\.pdf$/i,''));
      el(main,'span','cw-muted',path);
      if(path===last)el(row,'span','cw-muted','上次在读');
      rows.push({path,row});
    }
    search.oninput=()=>{const q=search.value.trim().toLocaleLowerCase();for(const item of rows)item.row.hidden=!!q&&!item.path.toLocaleLowerCase().includes(q);};
    // 一百份的时候，敲几个字直接回车比用鼠标翻快得多。
    search.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();rows.find(item=>!item.row.hidden)?.row.click();}};
    const actions=el(root,'div','cw-modal-actions');
    button(actions,'管理关联',()=>{this.close();new CourseSettings(p,this.c).open();},'cw-link');
    button(actions,'取消',()=>this.close(),'cw-link');
    search.focus();
  }
  onClose(){this.contentEl.empty();}
}
function createWorkbenchData(plugin) {
  const raw = plugin.rawData;
  return new Proxy(raw, {
    get(target, prop, receiver) {
      const focus = plugin.focus;
      if (prop === 'timer') return focus?.state?.() || target.timer;
      if (prop === 'sessions') return focus?.sessions?.() || target.sessions || [];
      if (prop === 'focusMinutes') return focus?.settings?.().focusMinutes ?? target.focusMinutes;
      if (prop === 'breakMinutes') return focus?.settings?.().breakMinutes ?? target.breakMinutes;
      return Reflect.get(target, prop, receiver);
    },
    set(target, prop, value) {
      if (['timer','sessions','focusMinutes','breakMinutes'].includes(prop)) throw Error('计时数据请通过 L-OS 专注 API 更新');
      target[prop] = value; return true;
    },
  });
}

class LOSWorkbench extends Plugin {
  async onload() {
    this.views = new Set(); this.queue = Promise.resolve(); this.writeQueue = Promise.resolve();
    // 插件停用或重载时停掉还在等书签的 WeBeep 同步（它占着 8765 端口）。
    this.register(() => WB.stop());
    const formulaInput = FormulaInput.install({auto: true});
    this.register(() => formulaInput.dispose());
    this.addCommand({id: 'formula-keyboard', name: '打开公式键盘', callback: () => {
      if (formulaInput.openLast()) return;
      const view = this.app.workspace.activeEditor;
      const editor = view && view.editor;
      if (!editor) { new Notice('先点一个输入框，或将光标放在笔记中。'); return; }
      const from = editor.getCursor('from'), to = editor.getCursor('to');
      const before = editor.getRange({line: 0, ch: 0}, from).replace(/\\\$/g, '');
      const inMath = ((before.match(/\$\$/g) || []).length % 2) || ((before.replace(/\$\$/g, '').match(/\$/g) || []).length % 2);
      formulaInput.openEditor({name: '公式键盘 · 笔记', value: editor.getSelection(), mode: 'latex',
        apply: latex => editor.replaceRange(inMath ? latex : '$' + latex + '$', from, to), focus: () => editor.focus()});
    }});
    this.rawData = Object.assign(
      {
        timer: T.initial(),
        focusMinutes: 25,
        breakMinutes: 5,
        priorities: {},
        consoleReviewPane: 'daily',
        quickNotesDraft: '',
        sessions: [],
      },
      await this.loadData()
    );
    this.focus = this.app.plugins.getPlugin('l-os-focus') || null;
    this.data = createWorkbenchData(this);
    this.readingRail=new ReadingRail(this);this.readingRail.start();
    this.readingFlow = new ReadingFlow(this);
    this.register(() => {this.readingFlow.dispose();});
    Object.defineProperty(this, 'timerCore', {
      configurable: true,
      get: () => this.focus || T,
    });
    this.study = this.app.plugins.getPlugin('l-os-study')?.engine || null;
    // The study plugin owns its engine lifecycle. Workbench only borrows its API.
    this.bindOwners = () => {
      this.focus = this.app.plugins.getPlugin('l-os-focus') || null;
      this.study = this.app.plugins.getPlugin('l-os-study')?.engine || null;
    };
    this.app.workspace.onLayoutReady(() => {
      this.focus = this.app.plugins.getPlugin('l-os-focus') || null;
      const studyPlugin = this.app.plugins.getPlugin('l-os-study');
      if (studyPlugin?.engine && this.study !== studyPlugin.engine) {
        this.study = studyPlugin.engine;
        this.refresh().catch(console.error);
      }
    });
    this.registerView(VIEW, leaf => new ConsoleView(leaf, this));
    this.addRibbonIcon('layout-dashboard', '打开个人工作台', () => this.activate());
    this.addCommand({id:'open', name:'打开个人工作台', callback:()=>this.activate()});
    this.addCommand({id:'daily', name:'打开今日笔记', callback:()=>this.openDaily()});
    // 接管 l-os-iteration 的唯一入口。日志改为构建产物后那个插件只剩这个按钮，
    // 不值得为它留一个插件；这里只加命令，不加 ribbon 图标和导航项。
    this.addCommand({id:'versions', name:'打开版本迭代', callback:()=>this.openVersionLog()});
    this.addCommand({id:'webeep-sync', name:'同步 WeBeep（启动 / 停止）', callback:()=>{ try { this.toggleWeBeep(); } catch (e) { new Notice(e.message || String(e)); } }});
    this.addCommand({id:'webeep-guide', name:'打开 WeBeep 同步说明与记录', callback:()=>this.openWeBeepGuide()});
    // 五个顶层入口拿 Alt+1–5。6.3 之前是十项占满 Alt+1–9 加 Alt+0，
    // 而其中几项（疑问常年 1 条）根本不值得一个快捷键。
    NAV_TABS.forEach(([id, label]) => {
      this.addCommand({
        id: `go-${id}`,
        name: `切换到「${label}」`,
        // 数字键用完之后加的入口（朗读）不带默认快捷键，原来的 `?? index + 1` 会给它一个不存在的 Alt+11。
        ...(id in NAV_KEYS ? {hotkeys: [{modifiers:['Alt'], key:String(NAV_KEYS[id])}]} : {}),
        callback: () => this.goTab(id),
      });
    });
    // 页内分段仍然各自是一个命令，只是不带默认快捷键：去处一个没少，
    // 你原来绑在「切换到大项目」上的键也还在。
    const tops = new Set(NAV_TABS.map(([id]) => id));
    for (const id of LEAVES) {
      if (tops.has(id)) continue;
      // 知识地图 7.11.0 并进学习、不占侧栏了，Alt+4 照旧跟着它（NAV_KEYS 按 id 记）。
      this.addCommand({id: `go-${id}`, name: `切换到「${LEAF_LABELS[id]}」`,
        ...(id in NAV_KEYS ? {hotkeys: [{modifiers:['Alt'], key:String(NAV_KEYS[id])}]} : {}),
        callback: () => this.goTab(id)});
    }
    // Bind directly to rendered Markdown links. Obsidian otherwise treats the
    // hash as a heading link in the current note instead of opening this view.
    this.registerMarkdownPostProcessor(root => {
      const source=this.app.workspace.getLeavesOfType('markdown').find(leaf=>leaf.containerEl?.contains(root));
      if(source?.containerEl&&!source.containerEl.querySelector('.os-floating-return')){
        const back=button(source.containerEl,'⌂ 返回工作台',()=>this.returnHome(source),'os-floating-return');
        this.register(()=>back.remove());
      }
      root.querySelectorAll('a[href="#l-os-workbench-home"]').forEach(link => {
        if (link.dataset.cwWorkbenchHome) return;
        link.dataset.cwWorkbenchHome = 'true';
        this.registerDomEvent(link, 'click', event => {
          event.preventDefault();
          event.stopImmediatePropagation();
          const source=this.app.workspace.getLeavesOfType('markdown').find(leaf=>leaf.containerEl?.contains(link));
          this.returnHome(source).catch(e => new Notice(`工作台：${e.message}`));
        });
      });
    });
    this.registerEvent(this.app.workspace.on('file-open', file => {
      // 今日页「继续」的那一行：最近打开的一篇课堂笔记（只记路径和时间，7.6 的阅读进度来了再加读到哪）。
      if (CN.isClassNote(file?.path) && this.data.lastClassNote?.path !== file.path) {
        this.data.lastClassNote = {path: file.path, at: Date.now()};
        this.save().catch(console.error);
      }
      if (!isTextbook(file)) return;
      this.beginReading(file).catch(console.error);
      this.study?.attachFile?.(file)?.catch?.(error => new Notice(error.message));
    }));
    this.status = this.addStatusBarItem(); this.status.onclick = () => this.activate().catch(e=>new Notice(e.message));
    const readingControls=this.addStatusBarItem(); readingControls.classList.add('cw-reading-controls');
    this.readingToggle=button(readingControls,'暂停',()=>this.resumeReading(),'cw-link');
    this.readingStop=button(readingControls,'结束',()=>this.stop(),'cw-link');
    this.homeStatusBtn=button(readingControls,'⌂ 主页',()=>{
      const dc=this.app.plugins.getPlugin('dashboard-canvas');
      return dc?.openAsHomepage ? dc.openAsHomepage(false) : this.returnHome();
    },'cw-link');
    this.registerInterval(window.setInterval(() => this.tickViews(), 1000));
    this.registerEvent(this.app.workspace.on('l-os-focus:finished', session => this.readingFlow.finished(session)));
    this.registerEvent(this.app.workspace.on('l-os-focus:finished', () => this.run(async()=>{await this.flushLogs();await this.syncDailySummary();await this.refresh();})));
    this.registerEvent(this.app.workspace.on('l-os-focus:changed', () => this.tickViews()));
    const refreshJob = coalescedJob(fn => this.run(fn), async () => { await this.syncDailySummary(); await this.refresh(); });
    const changed = (file, oldPath) => {
      // 即使同一毫秒内连续存档，文件事件也会使对应缓存失效。
      for (const path of [file?.path, oldPath]) {
        if (typeof path === 'string' && path.startsWith('03 知识库/练习/') && path.endsWith('.json'))
          PracticeStore.invalidateRecord(this, path.slice('03 知识库/练习/'.length, -5));
      }
      refreshJob.schedule();
    };
    for (const event of ['modify','create','delete','rename']) this.registerEvent(this.app.vault.on(event, changed));
    this.registerEvent(this.app.metadataCache.on('changed', file => changed(file))); this.register(()=>refreshJob.dispose());
    // 课堂笔记改过之后重新量页数：写满两页就勾掉那条「总结笔记」任务。
    // 打字时 Obsidian 每隔两秒存一次，等停手三秒再量，不在打字的时候排版一整篇。
    this.pageTimers = new Map();
    this.registerEvent(this.app.vault.on('modify', file => {
      if (!CN.isClassNote(file?.path)) return;
      clearTimeout(this.pageTimers.get(file.path));
      this.pageTimers.set(file.path, setTimeout(() => { this.pageTimers.delete(file.path); this.queueMeasure(file); }, 3000));
    }));
    this.register(() => { for (const timer of this.pageTimers.values()) clearTimeout(timer); });
    // 关联文件夹里新增、删除、改名 PDF 或 .m 后，已有课程笔记的「关联教材」「关联代码」跟着刷新；不存在的笔记不替它新建。
    const touched=new Set(),indexed=new Set(); let courseDebounce;
    const courseFilesChanged=(file,oldPath)=>{
      for(const path of [(isTextbook(file)||isCode(file))&&file.path,/\.(pdf|m)$/i.test(oldPath||'')&&oldPath]) if(path)
        for(const c of COURSES){const s=courseState(this,c);if(s.books.includes(path)||s.folders.some(f=>path.startsWith(f.replace(/\/$/,'')+'/')))touched.add(c);}
      // 课堂笔记、真题有增删改名：已经建过的「课堂笔记索引」「真题索引」跟着重写。
      for(const path of [file?.path,oldPath].filter(Boolean))for(const c of COURSES)
        if(CI.noteEntries(c,[path]).length||CI.examEntries(c,[path]).length)indexed.add(c);
      if(!touched.size&&!indexed.size)return;
      clearTimeout(courseDebounce);
      courseDebounce=setTimeout(()=>{const list=[...touched],again=[...indexed];touched.clear();indexed.clear();this.run(async()=>{
        for(const c of list)if(this.app.vault.getAbstractFileByPath(coursePath(c)))await this.syncCourse(c);
        for(const c of again)await this.syncIndexes(c,{notes:!!this.app.vault.getAbstractFileByPath(CI.noteIndexPath(c)),exams:!!this.app.vault.getAbstractFileByPath(CI.examIndexPath(c))});
      }).catch(console.error);},500);
    };
    // 启动时 Obsidian 会为每个已有文件发 create，等布局就绪再挂，免得开库就把九篇笔记重写一遍。
    this.app.workspace.onLayoutReady(()=>{for(const event of ['create','delete','rename'])this.registerEvent(this.app.vault.on(event,courseFilesChanged));});
    this.register(()=>clearTimeout(courseDebounce));
    // 课堂笔记：粘贴 / 拖进来的图片存进这门课自己的「附件」，复制来的 \(…\) \[…\] 改成 $ 写法。
    this.registerEvent(this.app.workspace.on('editor-paste', (evt, editor, info) => this.classNotePaste(evt, editor, info)));
    this.registerEvent(this.app.workspace.on('editor-drop', (evt, editor, info) => this.classNoteDrop(evt, editor, info)));
    // 行动页的任务卡、学习进展的笔记卡：Esc 关掉；练习页铺满时 Esc 退出铺满。只在工作台是当前标签、页上真开着卡（真铺满着）、没有弹窗菜单时接手。
    const closeCard = () => {
      if (document.querySelector('.modal-container, .menu, .suggestion-container, .prompt')) return false;
      const view = this.app.workspace.activeLeaf?.view;
      if (!view || !this.views.has(view)) return false;
      if (view.tab === 'practice') return !!view.exitPracticeFull?.();
      // 研读实验室（已取代原研读模块）：铺满时 Esc 退出铺满。
      if (view.tab === 'notestudy') return !!view.exitStudyLabFull?.();
      // 复习速刷（六站）：抽屉开着先收抽屉，一站里回路线，路线页再退出铺满（view.studyEscape）。
      if (view.tab === 'notereview') return !!view.studyEscape?.();
      return !!(['tasks', 'outcomes'].includes(view.tab) && view.closeTaskCard?.());
    };
    // 根 Scope 里 Esc 只能有这一条：Scope.handleKey 碰到第一个指定了键的条目就返回，不看它返回什么（Obsidian 1.15 源码）。
    // 阅读栏原来自己注册一条排在前面，closeCard 一直轮不到（2026-11-04 实测）。当前标签有东西可收先收，没有再交给阅读栏。
    const escape = this.app.scope?.register?.([], 'Escape', () => (closeCard() || this.readingRail?.escape?.() ? false : undefined));
    if (escape) this.register(() => this.app.scope.unregister(escape));
    // 练习页铺满（7.8.1）：细栏上有按钮，Esc 也能退；这条命令给想绑快捷键的。
    this.addCommand({id:'practice-full', name:'练习：铺满（开 / 关）', checkCallback:checking=>{
      const view=this.app.workspace.activeLeaf?.view;
      if(!view||!this.views.has(view)||view.tab!=='practice'||!view.togglePracticeFull)return false;
      if(!checking)Promise.resolve(view.togglePracticeFull()).catch(e=>new Notice(e.message));
      return true;
    }});
    // 研读实验室铺满：细栏上有按钮，Esc 也能退；这条命令给想绑快捷键的。
    this.addCommand({id:'studylab-full', name:'研读实验室：铺满（开 / 关）', checkCallback:checking=>{
      const view=this.app.workspace.activeLeaf?.view;
      if(!view||!this.views.has(view)||view.tab!=='notestudy'||!view.toggleStudyLabFull)return false;
      if(!checking)Promise.resolve(view.toggleStudyLabFull()).catch(e=>new Notice(e.message));
      return true;
    }});
    // 复习速刷：当前打开的课堂笔记按六站抽查。翻页阅读器栏顶的「复习速刷这一篇 ›」也走 openStudy。
    this.addCommand({id:'review-note', name:'课堂笔记：复习速刷这一篇', checkCallback:checking=>{
      const file=this.app.workspace.getActiveFile?.();
      if(!CN.isClassNote(file?.path))return false;
      if(!checking)this.openStudy(file.path,'notereview').catch(e=>new Notice(e.message));
      return true;
    }});
    this.addCommand({id:'class-note', name:'打开今天的课堂笔记', callback:()=>this.openCurrentClassNote().catch(e=>new Notice(e.message))});
    this.addCommand({id:'normalize-math', name:'把当前笔记的公式改成 Obsidian 写法', editorCallback:editor=>this.normalizeEditorMath(editor)});
    this.registerEvent(this.app.workspace.on('active-leaf-change', () => this.syncPracticeStatusBar()));
    this.registerEvent(this.app.workspace.on('layout-change', () => this.syncPracticeStatusBar()));
    this.register(() => {
      for (const doc of this._prStatusDocs || []) doc?.body?.classList?.remove('os-pr-hide-status');
      this._prStatusDocs?.clear?.();
      if (typeof document !== 'undefined') document.body?.classList?.remove('os-pr-hide-status');
    });
    this.app.workspace.onLayoutReady(() => this.loadMathPreamble());
    this.app.workspace.onLayoutReady(() => this.run(async () => {
      await this.flushLogs();
      await this.syncDailySummary();
      if (!this.app.plugins.enabledPlugins?.has('dashboard-canvas')) await this.activate();
    }));
  }
  run(fn) { const next = this.queue.then(fn); this.queue = next.catch(e=>{ console.error(e); new Notice(`工作台：${e.message}`); }); return next; }
  async addPlan(text, info = {}) {
    await this.captureOwner().addTask(text, info);
    await this.syncDailySummary(); await this.refresh();
  }
  /**
   * 任务卡的「开始专注」：带任务 id 开计时，已专注分钟才有数（行动模块重构方案 · 二）。
   * 疑问任务（plan 注释或 study-task 里有 PDF）顺带打开那本 PDF、翻到那一页；
   * 只挂了课程的任务不开教材——交作业不等于读书。不再问估算。
   * PDF 找不到也照样开始计时，只提示一句：开工不该被来源挡住。
   */
  async startTaskFocus(task,{openDocument=true}={}){
    const info=TM.planInfo(task),target=this.study?.taskTarget(task.raw);
    const path=info.path||target?.path||'',page=info.path?info.page:target?.page;
    const file=path?this.app.vault.getAbstractFileByPath(path):null;
    if(!task.id)Object.assign(task,await this.captureOwner().patchTask(task,{}));
    if((await this.captureOwner().index.all()).filter(t=>t.id===task.id&&!t.deleted).length!==1)throw Error('任务 ID 不唯一，请检查复制的任务行');
    await this.focusOwner().dispatch('start', {task:task.text,taskId:task.id,minutes:task.budget_unit_minutes,project:task.project||(task.path.startsWith('02 项目/')?task.path:'')});
    if(openDocument&&path){
      if(!isTextbook(file))new Notice('计时已开始；这条任务的 PDF 已移动或删除。');
      else{await this.openTextbook(file);if(page&&this.study){const ctx=await this.study.attachFile(file);if(ctx)await this.study.jump(ctx,{page});}}
    }
    await this.refresh();
  }

  async syncCourse(c) {
    // 课表里带过来的课只有 id 和中文名，学期/学分/教师要回目录取，否则笔记里写成 undefined。
    c=COURSES.find(x=>x.id===c.id)||c;
    const state=courseState(this,c),stats=courseStats(this,c);
    const block=['<!-- cw-course -->','## 工作台课程信息',`- 学年：2026/27 · 第 ${c.semester} 学期 · ${c.credits} 学分`,`- 课程代码：${c.id}`,`- 原名：${c.italian}`,`- 教师：${c.teacher}`,`- 下次继续：${state.next||'未填写（在工作台课程设置中修改）'}`,`- 考试日期：${state.exam||'未设置'}`,`- 本周教材学习：${stats.minutes} 分钟 · ${stats.questions} 个待解疑问`,'','### 关联文件夹',...(state.folders.length?state.folders.map(path=>`- ${path}（含子文件夹 PDF）`):['未关联文件夹']),'','### 关联教材',...(courseBooks(this,c).length?courseBooks(this,c).map(path=>`- [[${path}]]`):['暂无，请在工作台课程设置中关联。']),...codeSection(courseCode(this,c)),'<!-- /cw-course -->'].join('\n');
    const file=await this.ensure(coursePath(c),`# ${c.title}\n\n## 课件与资料\n\n## 课堂笔记\n\n## 习题与错题\n\n## 复习计划\n\n`);
    await this.app.vault.process(file,text=>text.includes('<!-- cw-course -->')?text.replace(/<!-- cw-course -->[\s\S]*?<!-- \/cw-course -->/,()=>block):text+'\n'+block+'\n');
    return file;
  }
  async openCourse(c) { await this.run(()=>this.syncCourse(c)); await this.open(coursePath(c)); }
  /**
   * 课程卡上的「笔记」「真题」：重写那篇索引笔记（见 course-index.js），再以阅读模式打开，点链接进文件。
   * 内容没变就不写，免得每点一次都改一次修改时间。
   */
  async writeIndex(path,text) {
    const file=await ensureFile(this.app,path,text);
    if(await this.app.vault.read(file)!==text)await this.app.vault.modify(file,text);
    return file;
  }
  async syncIndexes(c,{notes=true,exams=true}={}) {
    const paths=this.app.vault.getFiles().map(f=>f.path);
    if(notes)await this.writeIndex(CI.noteIndexPath(c),CI.noteIndexText(c,paths,coursePath(c)));
    if(exams)await this.writeIndex(CI.examIndexPath(c),CI.examIndexText(c,paths,coursePath(c)));
  }
  async openClassNoteIndex(c) { await this.run(()=>this.syncIndexes(c,{exams:false})); await this.open(CI.noteIndexPath(c)); }
  async openExamIndex(c) { await this.run(()=>this.syncIndexes(c,{notes:false})); await this.open(CI.examIndexPath(c)); }
  async startCourse(c) {
    const paths=courseBooks(this,c);
    if(paths.length>1){new CourseBooks(this,c,paths).open();return;}
    const file=this.app.vault.getAbstractFileByPath(preferredBook(this,c,paths));
    if(!isTextbook(file)){new Notice('请先关联可用教材，再开始学习。');new CourseSettings(this,c).open();return;}
    await this.openTextbook(file);
  }
  async openCourseFolder(c) {
    const {resolve, relative, isAbsolute} = require('node:path');
    const {shell} = require('electron');
    const base = this.app.vault.adapter.getBasePath?.();
    if (!base) throw Error('当前设备无法打开本地文件夹');
    const folders = courseState(this,c).folders;
    const candidates = [...folders,`课程文件/${c.id} ${c.title}`];
    const folder = candidates.find(path=>Array.isArray(this.app.vault.getAbstractFileByPath(path)?.children));
    if (!folder) throw Error('课程文件夹不存在，请先在课程设置中关联文件夹');
    const root = resolve(base), target = resolve(root,folder);
    const inside = relative(root,target);
    if (!inside || inside.startsWith('..') || isAbsolute(inside)) throw Error('课程文件夹路径无效');
    const error = await shell.openPath(target);
    if (error) throw Error(`无法打开课程文件夹：${error}`);
    if (!(await focusExplorerFolder(target)) && process.platform === 'win32') new Notice('文件夹已打开，但未能将窗口切到最前面');
  }
  async openTextbooks() {
    await this.goTab('books');
  }
  async openTextbook(file) {
    if(!isTextbook(file)||!this.app.vault.getAbstractFileByPath(file.path)) throw Error('教材已移动或删除，请重新选择。');
    const existing=this.app.workspace.getLeavesOfType('pdf').find(leaf=>leaf.view?.file?.path===file.path);
    if(existing) await this.app.workspace.revealLeaf(existing);
    else await this.open(file.path);
    await this.beginReading(file);
    await this.study?.attachFile(file);
  }
  async openLastTextbook() {
    const file=this.app.vault.getAbstractFileByPath(this.data.lastTextbook||'');
    if(!isTextbook(file)) return this.openTextbooks();
    await this.openTextbook(file);
  }
  beginReading(file) { return this.run(async()=>{
    if(!isTextbook(file)) return;
    this.study?.select(file.path);
    this.data.lastTextbook=file.path;
    await this.save(); await this.readingFlow.opened(file); this.tickViews(); for(const v of this.views)v.updateBooks();
  }); }
  save() {
    const snapshot = JSON.parse(JSON.stringify(this.data));
    if (this.focus) {
      delete snapshot.timer;
      delete snapshot.sessions;
      delete snapshot.focusMinutes;
      delete snapshot.breakMinutes;
    }
    if (this.study) delete snapshot.study;
    for (const key of ['weatherCity','weatherLocation','weatherCache','scratchpad','countdown']) delete snapshot[key];
    snapshot.schemaVersion = 4;
    const next = this.writeQueue.then(() => this.saveData(snapshot));
    this.writeQueue = next.catch(() => {});
    return next;
  }
  hasFusedHome() {
    return !!this.app?.plugins?.getPlugin?.('dashboard-canvas');
  }
  async openFusedHome(sourceLeaf = this.app.workspace.activeLeaf) {
    for (const view of this.views) await view.flushEdits?.();
    const dc = this.app.plugins.getPlugin('dashboard-canvas');
    if (!dc) return this.activate();
    const existing = this.app.workspace.getLeavesOfType('dashboard-canvas-view')[0];
    if (existing) {
      this.app.workspace.revealLeaf(existing);
      if (sourceLeaf && sourceLeaf !== existing && sourceLeaf.view?.getViewType?.() === VIEW) {
        sourceLeaf.detach();
      }
      return existing;
    }
    const leaf =
      sourceLeaf && sourceLeaf.view?.getViewType?.() === VIEW
        ? sourceLeaf
        : this.app.workspace.getLeaf(false);
    await leaf.setViewState({ type: 'dashboard-canvas-view', active: true });
    this.app.workspace.revealLeaf(leaf);
    return leaf;
  }
  /** 打开工作台并切到指定页，供导航命令与融合首页直达使用。 */
  async goTab(id, opts = {}) {
    if (this.hasFusedHome() && id === 'today') {
      return this.openFusedHome();
    }
    if (this.hasFusedHome()) {
      const active = this.app.workspace.activeLeaf;
      const activeType = active?.view?.getViewType?.();
      let leaf = opts.newTab ? null : this.app.workspace.getLeavesOfType(VIEW)[0];
      if (!opts.newTab && !leaf && activeType === 'dashboard-canvas-view') {
        leaf = active;
      }
      this.data.consoleTab = id;
      if (opts.courseId) this.data.learnCourse = opts.courseId;
      if (opts.practiceKey) this.data.practiceKey = opts.practiceKey;
      const hadView = leaf?.view?.getViewType?.() === VIEW;
      if (!leaf) leaf = this.app.workspace.getLeaf('tab');
      if (!hadView) {
        await leaf.setViewState({ type: VIEW, state: { tab: id }, active: true });
      }
      await this.app.workspace.revealLeaf(leaf);
      const view = leaf.view;
      if (view?.setTab) {
        if (opts.courseId) view.learnState = { ...(view.learnState || {}), course: opts.courseId };
        if (opts.practiceKey) view.practiceState = { ...(view.practiceState || {}), key: opts.practiceKey };
        if (hadView && (view.tab !== id || opts.courseId || opts.practiceKey)) await view.setTab(id);
      }
      return view;
    }
    const existing = this.app.workspace.getLeavesOfType(VIEW)[0];
    if (!existing) this.data.consoleTab = id;
    await this.activate();
    const view = this.app.workspace.getLeavesOfType(VIEW)[0]?.view;
    if (view?.setTab && (existing || view.tab !== id)) await view.setTab(id);
    return view;
  }
  async activate() {
    if (this.hasFusedHome()) return this.openFusedHome();
    let leaf = this.app.workspace.getLeavesOfType(VIEW)[0];
    if (!leaf) { leaf = this.app.workspace.getLeaf('tab'); await leaf.setViewState({type:VIEW, active:true}); }
    await this.app.workspace.revealLeaf(leaf);
  }
  returnHome(sourceLeaf=this.app.workspace.activeLeaf) {
    if(this.returning)return this.returning;
    const sourceView=sourceLeaf?.view,sourceFile=sourceView?.file;
    const run=(async()=>{
      for(const view of this.views)await view.flushEdits?.();
      this.readingFlow.dismiss();
      if(this.data.timer.status==='running')await this.focusOwner().dispatch('pause');
      await this.study?.checkpoint(sourceLeaf);
      if (this.hasFusedHome()) {
        await this.openFusedHome(sourceLeaf);
        if(sourceLeaf&&sourceView?.getViewType?.()!==VIEW&&sourceView?.getViewType?.()!=='dashboard-canvas-view'&&sourceLeaf.view===sourceView&&sourceView?.file===sourceFile)sourceLeaf.detach();
      } else {
        await this.activate();
        for(const view of this.views)await view.setTab('today');
        if(sourceLeaf&&sourceView?.getViewType?.()!==VIEW&&sourceLeaf.view===sourceView&&sourceView?.file===sourceFile)sourceLeaf.detach();
      }
      await this.refresh();
    })();
    this.returning=run.finally(()=>{this.returning=null;});return this.returning;
  }
  /**
   * 任务卡的「在原处打开」：疑问任务（plan 注释或 study-task 里有 PDF）开到那本 PDF 那一页；
   * 其余开到来源笔记里那一行。行号按原文重新找，行被挪过也跟得上；找不到就只开笔记。
   */
  async openTask(task) {
    const info=TM.planInfo(task),target=this.study?.taskTarget(task.raw);
    const pdf=info.path||target?.path||'',page=info.path?info.page:target?.page;
    if(pdf){
      const book=this.app.vault.getAbstractFileByPath(pdf);
      if(!isTextbook(book))throw Error('这条任务的 PDF 已移动或删除');
      await this.openTextbook(book);
      if(page&&this.study){const ctx=await this.study.attachFile(book);if(ctx)await this.study.jump(ctx,{page});}
      return;
    }
    const file=this.app.vault.getAbstractFileByPath(task.path);
    if(!file)throw Error('任务来源已移动或删除');
    const lines=(await this.app.vault.cachedRead(file)).split('\n').map(line=>line.replace(/\r$/,''));
    const raw=(task.deleted?`<!-- deleted-task:${encodeURIComponent(task.raw)} -->`:task.raw).replace(/\r$/,'');
    const index=lines[task.index]===raw?task.index:lines.indexOf(raw);
    await openReading(this.app,file.path,index>=0?{line:index}:{});
  }
  open(path) {return openReading(this.app,path);}
  async refresh() { await Promise.all([...this.views].map(v=>v.refresh())); }
  tickViews() { this.bindOwners(); this.study?.settle(); if(this.readingToggle) { const t=this.data.timer; const rl=t.status==='running'?'暂停':t.status==='paused'?'继续':(this.readingFile()?'继续专注':(t.phase==='focus'?'开始专注':'开始休息')); if(this.readingToggle.textContent!==rl)this.readingToggle.textContent=rl; this.readingStop.disabled=t.status==='idle'; } if(this.homeStatusBtn){const hl=this.app.plugins.getPlugin('dashboard-canvas')?'⌂ 主页':'⌂ 工作台';if(this.homeStatusBtn.textContent!==hl)this.homeStatusBtn.textContent=hl;} for (const v of this.views) v.tick(); const t=this.data.timer; const label = t.status==='idle' ? '◈ L-OS' : `◷ ${t.phase==='focus'?'专注':'休息'} ${Math.ceil(this.timerCore.remaining(t)/60)} 分钟${t.status==='paused'?' · 暂停':''}`;
    // 同理：这行字一分钟才变一次，却每秒被重写一遍。
    if (this.status.textContent !== label) this.status.textContent = label; }
  minutes() { return this.data.timer.phase === 'focus' ? this.data.focusMinutes : this.data.breakMinutes; }
  setPhase(phase) { return this.focusOwner().dispatch('phase', {phase}); }
  focusOwner() {
    const owner = this.app.plugins.getPlugin('l-os-focus');
    if (!owner?.dispatch) throw Error('请启用或更新 L-OS 专注插件');
    return owner;
  }
  selectTask(text) { return this.focusOwner().dispatch('select', {task:clean(text)}); }
  clearTask() { return this.selectTask(''); }
  /** 当前正在读的那本 PDF；不在 PDF 里就是 null。 */
  readingFile() {
    const view=this.app.workspace.activeLeaf?.view;
    return view?.getViewType?.()==='pdf'?(view.file||null):null;
  }
  /**
   * 阅读状态栏那一排是读书时用的。一段专注跑完后 phase 会翻到休息，
   * 走通用的 toggle 会开一段休息计时，而休息时间不计入教材学习时长——
   * 在 PDF 里按这个按钮，本意一定是接着读。
   * 怎么继续交给 readingFlow.resume：弹窗开着、上下文重挂那些事都在那边。
   */
  async resumeReading(task=this.data.timer.task) {
    const file=this.focusOwner().state().status==='idle'?this.readingFile():null;
    if(!file)return this.toggle(task);
    await this.readingFlow.resume(file);
    this.tickViews();
  }
  async toggle(task=this.data.timer.task) {
    const owner=this.focusOwner();
    const idle=owner.state().status==='idle';
    await owner.dispatch('toggle',{task:idle?'自由专注':task,taskId:idle?'':owner.state().taskId||''});this.tickViews();
  }
  async stop() { await this.focusOwner().dispatch('finish'); await this.flushLogs(); await this.syncDailySummary(); this.tickViews(); }
  // 版本日志由 tools/deploy.js 从 CHANGELOG.md 整篇生成，这里只负责打开。
  // 此前工作台在 onload 时把自己 manifest 里的 changes 写进日志，于是日志记的是
  // 「这台机器碰巧加载过什么」而不是「发布了什么」。
  async openVersionLog() { return this.open(PATH.versions); }
  ensure(path, text) { return ensureFile(this.app, path, text); }
  daily(time=Date.now()) { return this.ensure(`05 日记/${day(time)}.md`, `---\ntype: daily\ndate: ${day(time)}\n---\n# ${day(time)}\n\n<div class="cw-return-home"><a href="#l-os-workbench-home">⌂ 返回工作台首页</a></div>\n\n## 今日聚焦\n\n<!-- cw-priority -->\n今天最重要的一件事：\n<!-- /cw-priority -->\n\n## 随手记录\n\n## 今日复盘\n- 今天推进了什么：\n- 卡在哪里：\n- 明天的第一步：\n\n## 专注记录\n\n| 结束时间 | 任务 | 分钟 | 结果 |\n| --- | --- | ---: | --- |\n`); }
  async openDaily() { return this.run(async()=>{const f=await this.daily(); await this.open(f.path);}); }
  async archiveQuickNote(markdown) {
    return this.run(async()=>{
      const file=await this.daily();
      await this.app.vault.process(file,content=>insertQuickNote(content,markdown));
      this.data.quickNotesDraft='';
      await this.save();
    });
  }
  async taskStats() {
    return this.app.plugins.getPlugin('l-os-capture')?.taskStats?.() || {done:0,open:0};
  }
  async dailyAudit(key,includeLive=true) {
    const {audit}=require('./daily-audit');
    const tasks=await this.captureOwner().index.all(),sessions=[...this.data.sessions];
    const timer=this.data.timer;
    if(includeLive&&timer.status!=='idle'&&timer.phase==='focus'){const live=this.timerCore.checkpoint(timer);sessions.push({...live,live:true,endedAt:Date.now(),seconds:live.slices.reduce((n,s)=>n+s.seconds,0)});}
    const report=audit(sessions,tasks,key);
    const files=this.app.vault.getMarkdownFiles?.()||[];
    report.outputs=files.filter(file=>{
      if(/^(05 日记|00 工作台|08 插件开发|99 模板|07 归档|版本管理)\//.test(file.path))return false;
      if(!file.stat||![file.stat.ctime,file.stat.mtime].some(t=>t&&day(t)===key))return false;
      const cache=this.app.metadataCache.getFileCache(file)||{},fm=cache.frontmatter||{};
      const tags=[...(cache.tags||[]).map(t=>t.tag),...(Array.isArray(fm.tags)?fm.tags:String(fm.tags||'').split(/[,\s]+/))];
      return file.path.startsWith('03 知识库/')||tags.some(t=>/^#?learning(?:\/|$)/.test(t));
    });
    const file=this.app.vault.getAbstractFileByPath(`05 日记/${key}.md`);
    if(file){const raw=await this.app.vault.cachedRead(file),yaml=raw.match(/^---\r?\n([\s\S]*?)\r?\n---/);const fm=yaml?(parseYaml(yaml[1])||{}):{};for(const t of fm.rollover_tasks||[])if(!report.pending.some(x=>x.id===t.id))report.pending.push(t);}
    return report;
  }
  async syncDailySummary(time = Date.now()) {
    const key=day(time),f=await this.daily(time),report=await this.dailyAudit(key,false),block=require('./daily-audit').markdown(report,key);
    const update=c=>c.includes('<!-- cw-daily-summary -->')?c.replace(/<!-- cw-daily-summary -->[\s\S]*?<!-- \/cw-daily-summary -->/,()=>block):c.trimEnd()+'\n\n'+block+'\n';
    const current=await this.app.vault.cachedRead(f);if(update(current)!==current)await this.app.vault.process(f,update);
  }
  async flushLogs() {
    if (!this.app.plugins.getPlugin('l-os-focus')?.markLogged) return;
    for(const s of this.data.sessions.filter(s=>!s.logged)) {
      if(s.phase==='focus') { const f=await this.daily(s.endedAt); const marker=`<!-- focus:${s.id} -->`; const time=new Date(s.endedAt).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false}); const row=`| ${time} | ${table(s.slices?.length?s.slices.map(x=>x.task+' '+(x.seconds/60).toFixed(2)+'分').join('；'):s.task)} | ${(s.seconds/60).toFixed(1)} | ${s.completed?'完成':'提前结束'} | ${marker}`;
        await this.app.vault.process(f,c=>{ if(c.includes(marker)) return c; const header='| --- | --- | ---: | --- |'; const at=c.indexOf(header); if(at<0) return c+`\n## 专注记录\n\n| 结束时间 | 任务 | 分钟 | 结果 |\n${header}\n${row}\n`; const insert=at+header.length; return c.slice(0,insert)+'\n'+row+c.slice(insert); });
      }
      if(s.phase==='focus'){const days=new Set((s.slices?.length?s.slices:[s]).flatMap(x=>{const keys=[];let t=x.startedAt??x.endedAt;while(t<x.endedAt){keys.push(day(t));const d=new Date(t);d.setHours(24,0,0,0);t=d.getTime();}keys.push(day(x.endedAt-1));return keys;}));for(const key of days)await this.syncDailySummary(new Date(key+'T12:00:00').getTime());}
      await this.focusOwner().markLogged(s.id);
    }
  }
  captureOwner() {
    const owner = this.app.plugins.getPlugin('l-os-capture');
    if (!owner?.listTasks) throw Error('请启用或更新 L-OS 捕获插件');
    return owner;
  }
  captureTask() { return this.captureOwner().captureTask(); }
  captureNote() { return this.captureOwner().captureNote(); }
  captureProject() { return this.captureOwner().captureProject(); }
  configureCourse(course) { new CourseSettings(this, course).open(); }

}

// V4 presentation API: pure view layer reads these, no direct access to module globals.
LOSWorkbench.prototype.courseCatalog = function () { return COURSES; };
// 任务挂在哪门课上：显式 course → plan 注释 → 自动任务标签 → 笔记路径 → 所属项目（task-model.courseOf）。
// 项目的课程写在项目笔记 frontmatter 的 course 里，从 metadataCache 读，不读盘。
LOSWorkbench.prototype.courseIdFor = function (task) {
  return TM.courseOf(task, {projectCourse: path => this.app.metadataCache?.getCache?.(path)?.frontmatter?.course});
};
/**
 * 行动页「空项目」的归档：挪到 07 归档/项目/，不进回收站——要用时从那里拿回来。
 * 07 归档/ 在任务索引之外，挪走之后它们也不再出现在列表栏里。重名时后面加 (2)、(3)。
 */
LOSWorkbench.prototype.archiveProjects = async function (files) {
  const vault = this.app.vault, folder = '07 归档/项目';
  if (!vault.getAbstractFileByPath(folder)) {
    try { await vault.createFolder(folder); } catch (error) { if (!vault.getAbstractFileByPath(folder)) throw error; }
  }
  const moved = [];
  for (const file of files) {
    let target = `${folder}/${file.name || file.basename + '.md'}`;
    for (let n = 2; vault.getAbstractFileByPath(target); n++) target = `${folder}/${file.basename} (${n}).md`;
    await this.app.fileManager.renameFile(file, target);
    moved.push(target);
  }
  return moved;
};
LOSWorkbench.prototype.courseUrgencyMap = function () {
  const out = {};
  for (const c of COURSES) out[c.id] = {exam: courseState(this, c).exam, weekMinutes: courseStats(this, c).minutes};
  return out;
};
LOSWorkbench.prototype.courseStateFor = function (course) { return courseState(this, course); };
/** 学习页课程主页上原地改「下一步」：写进课程状态，顺手同步课程主页笔记里那一段（和课程设置保存同一条路）。 */
LOSWorkbench.prototype.setCourseNext = async function (course, value) {
  const c = COURSES.find(x => x.id === course.id) || course;
  this.data.courses ||= {};
  const previous = this.data.courses[c.id];
  this.data.courses[c.id] = {...courseState(this, c), next: clean(value)};
  try { await this.save(); } catch (error) { this.data.courses[c.id] = previous; throw error; }
  await this.syncCourse(c);
};
LOSWorkbench.prototype.courseBooksFor = function (course) { return courseBooks(this, course); };
LOSWorkbench.prototype.courseCodeFor = function (course) { return courseCode(this, course); };
LOSWorkbench.prototype.preferredBookFor = function (course) { return preferredBook(this, course); };
LOSWorkbench.prototype.courseStatsFor = function (course) { return courseStats(this, course); };
LOSWorkbench.prototype.courseNotePath = function (course) { return coursePath(course); };
/**
 * 课表：库里 frontmatter 带 `type: timetable` 的笔记，一学期一篇。
 * 选哪一篇：今天落在哪篇的学期里就用哪篇；都不在，取最近一个还没开始的；
 * 再没有，取最后结束的那篇（寒暑假里仍然能翻上学期的课表）。
 * 按路径加修改时间缓存——今日页每次刷新都要问一次，不能每次都读盘解析。
 */
LOSWorkbench.prototype.timetable = async function (now = new Date()) {
  const vault = this.app.vault, cache = this.app.metadataCache;
  const files = (vault.getMarkdownFiles?.() || []).filter(file => {
    const type = cache?.getFileCache?.(file)?.frontmatter?.type;
    return type ? type === 'timetable' : /课表/.test(file.basename);
  });
  if (!files.length) return null;
  this.timetableCache ||= new Map();
  const parsed = [];
  for (const file of files) {
    const key = `${file.path}@${file.stat?.mtime || 0}`;
    let entry = this.timetableCache.get(file.path);
    if (entry?.key !== key) {
      const text = await (vault.cachedRead?.(file) || vault.read(file));
      entry = {key, value: {path: file.path, ...parseTimetable(text)}};
      this.timetableCache.set(file.path, entry);
    }
    if (entry.value.slots.length) parsed.push(entry.value);
  }
  if (!parsed.length) return null;
  const today = day(now.getTime());
  const span = t => [t.slots.map(s => s.from).filter(Boolean).sort()[0] || '', t.semesterEnd || ''];
  const current = parsed.find(t => { const [a, b] = span(t); return a <= today && (!b || today <= b); });
  if (current) return current;
  const upcoming = parsed.filter(t => span(t)[0] > today).sort((a, b) => span(a)[0].localeCompare(span(b)[0]))[0];
  return upcoming || parsed.sort((a, b) => span(b)[1].localeCompare(span(a)[1]))[0];
};
LOSWorkbench.prototype.openTimetable = async function () {
  const t = await this.timetable();
  if (!t) { new Notice('库里还没有课表笔记（frontmatter 写 type: timetable）。'); return; }
  await this.open(t.path);
};

/**
 * 打开这一篇课堂笔记进复习速刷：记成 studyNote，切到复习速刷（notereview）。
 */
LOSWorkbench.prototype.openStudy = async function (path, tab = 'notereview') {
  if (!CN.isClassNote(path)) throw Error('只有课堂笔记能速刷');
  this.data.studyNote = path;
  await this.save();
  await this.goTab(tab);
};
/** 课堂笔记（见 class-notes.js）：这门课这一天的那篇，没有就按模板建。 */
LOSWorkbench.prototype.ensureClassNote = async function (course, key, now = new Date()) {
  const path = CN.notePath(course, key);
  const existing = this.app.vault.getAbstractFileByPath(path);
  if (existing) return {file: existing, created: false};
  const t = await this.timetable(now);
  const sessions = (t?.slots || []).filter(s => s.course.id === course.id && activeOn(s, key))
    .map(s => ({start: s.start, end: s.end, room: s.room, address: t.rooms[s.room]?.address.split(' · ')[0] || ''}));
  const file = await ensureFile(this.app, path, CN.noteTemplate({course, key, sessions, coursePath: coursePath(course)}));
  return {file, created: true};
};
/**
 * 今日页「今天的课」、回顾页的账本点一行进这里。有内容的笔记是拿来读的：和别处一样翻页阅读打开。
 * 刚建的、只有模板的空壳没什么可读，进编辑模式，光标放到「课堂核心笔记」下面那一行，打开就能记。
 * 原来一律进编辑模式（「上课要能直接打字」），可翻页只在阅读模式里有，从这里进课堂笔记就从来不翻页。
 */
LOSWorkbench.prototype.openClassNote = async function (course, now = new Date()) {
  const key = day(now.getTime());
  const {file, created} = await this.ensureClassNote(course, key, now);
  if (!created && !CL.isShell(await this.app.vault.cachedRead(file))) { await this.open(file.path); return file; }
  const leaf = this.app.workspace.getLeavesOfType('markdown').find(l => l.view?.file?.path === file.path) || this.app.workspace.getLeaf('tab');
  // 阅读栏会把进来时停在编辑模式的课堂笔记切到翻页阅读；这一次就是要写，先打招呼。
  this.readingRail?.keepEditing(leaf, file.path);
  await leaf.setViewState({type: 'markdown', state: {file: file.path, mode: 'source', source: false}, active: true});
  await this.app.workspace.revealLeaf(leaf);
  const editor = leaf.view?.editor;
  if (editor) {
    const at = editor.getValue().split('\n').findIndex(line => line === '## 课堂核心笔记' || line === '## 课堂记录');
    if (at >= 0) { editor.setCursor({line: at + 1, ch: 0}); editor.focus?.(); }
  }
  return file;
};
/** 命令「打开今天的课堂笔记」：正在上的那节，否则下一节，否则今天最后一节。 */
LOSWorkbench.prototype.openCurrentClassNote = async function (now = new Date()) {
  const t = await this.timetable(now);
  const agenda = t ? todayAgenda(t.slots, now) : [];
  const pick = agenda.find(a => a.state === 'now') || agenda.find(a => a.state === 'next') || agenda.at(-1);
  if (!pick) { new Notice('今天没有课'); return; }
  await this.openClassNote(pick.slot.course, now);
};
/**
 * 课堂回顾的数据（见 class-ledger.js）。没有课表返回 null。
 * 页数取缓存；没量过、或者笔记改过的，排进队列在后台量，量完再刷新一次页面。
 * 已经写满两页的，顺手把那条「总结笔记」任务勾掉——笔记是在插件没开的时候写完的也一样。
 */
LOSWorkbench.prototype.classLedger = async function (now = new Date()) {
  const t = await this.timetable(now);
  if (!t) return null;
  const vault = this.app.vault, today = day(now.getTime());
  const notes = (vault.getMarkdownFiles?.() || []).filter(f => CN.isClassNote(f.path));
  const since = notes.map(f => CN.parseNotePath(f.path).key).sort()[0] || '';
  // 账本只看最近几周；再早的笔记不读。
  const from = day(now.getTime() - (CL.BACKLOG_DAYS + 50) * 86400000);
  const texts = new Map();
  for (const file of notes) if (CN.parseNotePath(file.path).key >= from) texts.set(file.path, await vault.cachedRead(file));
  const ledger = CL.buildLedger({timetable: t, today, since, note: (course, key) => {
    const path = CN.notePath(course, key), file = vault.getAbstractFileByPath(path);
    if (!file) return {path, exists: false, shell: false, pages: null};
    const text = texts.has(path) ? texts.get(path) : '';
    const shell = CL.isShell(text);
    const pages = shell ? 0 : this.cachedPages(file);
    if (pages == null) this.queueMeasure(file);
    const failed = pages == null && this.measureFailed?.get(path) === file.stat?.mtime;
    return {path, exists: true, shell, pages, failed};
  }});
  // 下一个上课日的课还没有笔记：给它挂上这门课最近的一篇，上课前翻一遍上次讲到哪。
  for (const row of ledger.next.rows) {
    const last = notes.map(f => ({path: f.path, ...CN.parseNotePath(f.path)}))
      .filter(n => n.course.id === row.course.id && n.key <= today).sort((a, b) => b.key.localeCompare(a.key))[0];
    row.last = last ? {key: last.key, path: last.path} : null;
  }
  // 不等它：勾任务是后台的事，页面先画出来。
  for (const row of [...ledger.prev.rows, ...ledger.today.rows, ...ledger.backlog])
    if (row.status === 'done') this.closeClassTask(row.course, row.key);
  return ledger;
};
/** 量过、而且笔记之后没改过的页数；否则 null。 */
LOSWorkbench.prototype.cachedPages = function (file) {
  const entry = this.data.notePages?.[file.path];
  return entry && entry.mtime === file.stat?.mtime ? entry.pages : null;
};
/** 一次只量一篇：每一篇都要在屏幕外完整排一遍版（公式、图片），并排量会卡住界面。 */
LOSWorkbench.prototype.queueMeasure = function (file) {
  this.measuring ||= new Set(); this.measureFailed ||= new Map();
  // 量失败过的同一版笔记不再重试：每次刷新页面都会问一遍，失败的会一直排队。
  if (this.measuring.has(file.path) || this.measureFailed.get(file.path) === file.stat?.mtime) return;
  this.measuring.add(file.path);
  this.measureQueue = (this.measureQueue || Promise.resolve()).then(async () => {
    try { if (await this.measureClassNote(file) != null) await this.refresh(); }
    catch (error) { this.measureFailed.set(file.path, file.stat?.mtime); console.error('l-os-workbench: 课堂笔记量页失败', file.path, error); }
    finally { this.measuring.delete(file.path); }
  });
};
LOSWorkbench.prototype.measureClassNote = async function (file) {
  const current = this.app.vault.getAbstractFileByPath(file.path);
  if (!current) return null;
  const cached = this.cachedPages(current);
  if (cached != null) return null;
  const mtime = current.stat.mtime, text = await this.app.vault.cachedRead(current);
  const pages = CL.isShell(text) ? 0 : await measureNote(this.app, current, text, {MarkdownRenderer, Component});
  // 顺手清掉已经不在的笔记，缓存不跟着删改名涨。
  const kept = Object.fromEntries(Object.entries(this.data.notePages || {}).filter(([path]) => this.app.vault.getAbstractFileByPath(path)));
  this.data.notePages = {...kept, [current.path]: {mtime, pages}};
  await this.save();
  const note = CN.parseNotePath(current.path);
  if (note && pages > CL.TARGET_PAGES) await this.closeClassTask(note.course, note.key);
  return pages;
};
/**
 * 笔记写满两页：勾掉这节课的「总结笔记」任务。只往一个方向走——
 * 之后笔记删短了也不自动重开，任务列表不跟着页数来回跳。
 */
//
// 一个一个排队勾，每次都重新读任务：重载之后打开页面、文件变动、量完页数会前后脚各刷新一次，
// 每次都看见同一条任务还开着。并排去勾的话第一次勾上了，第二次按旧的那一行去找就对不上，
// 捕获插件报「任务已变化」，一路冒到刷新外面弹成通知（2026-09-26 实机）。
// 这是后台顺手做的事，永远不弹通知：勾失败了再查一遍，已经勾上就算了，真没勾上只记日志。
LOSWorkbench.prototype.closeClassTask = function (course, key) {
  const tag = CN.taskTag(key, course.id);
  const run = async () => {
    const capture = this.app.plugins.getPlugin('l-os-capture');
    if (!capture?.index || !capture.updateTask) return 0;
    const isOpen = task => !task.done && !task.deleted && CN.hasTaskTag(task, tag);
    let closed = 0;
    for (const task of (await capture.index.all()).filter(isOpen)) {
      try { await capture.updateTask(task, 'done'); closed++; }
      catch (error) {
        const now = (await capture.index.all()).find(t => t.id ? t.id === task.id : t.raw === task.raw);
        if (now && isOpen(now)) console.warn('l-os-workbench: 没能自动勾掉总结任务', tag, error);
      }
    }
    return closed;
  };
  const next = (this.closeQueue || Promise.resolve()).then(run);
  this.closeQueue = next.catch(error => { console.warn('l-os-workbench: 自动勾总结任务出错', tag, error); return 0; });
  return this.closeQueue;
};
/**
 * 这门课记不记笔记。写在课表笔记的 frontmatter `no_notes` 里，和 hidden_courses 同一个地方：
 * 课表是唯一的数据源，插件不另存一份。
 */
LOSWorkbench.prototype.setNoteCourse = async function (id, on) {
  const t = await this.timetable();
  const file = t && this.app.vault.getAbstractFileByPath(t.path);
  if (!file) throw Error('库里还没有课表笔记');
  await this.app.fileManager.processFrontMatter(file, fm => {
    // YAML 可能把 082919 读成数字 82919，补回六位。
    const raw = Array.isArray(fm.no_notes) ? fm.no_notes : String(fm.no_notes || '').split(/[,\s]+/);
    const list = new Set(raw.map(x => String(x).trim()).filter(x => /^\d{1,6}$/.test(x)).map(x => x.padStart(6, '0')));
    if (on) list.delete(id); else list.add(id);
    if (list.size) fm.no_notes = [...list].sort(); else delete fm.no_notes;
  });
};

LOSWorkbench.prototype.classNotePaste = function (evt, editor, info) {
  const note = CN.parseNotePath(info?.file?.path);
  if (!note || evt.defaultPrevented || !evt.clipboardData) return;
  const images = [...evt.clipboardData.files].filter(f => f.type.startsWith('image/'));
  if (images.length) {
    evt.preventDefault();
    this.saveClassImages(images, note, info.file.path).then(text => editor.replaceSelection(text)).catch(e => new Notice(`图片没存上：${e.message}`));
    return;
  }
  const text = evt.clipboardData.getData('text/plain');
  const fixed = text && CN.normalizeMath(text);
  if (!text || fixed === text) return;
  evt.preventDefault();
  editor.replaceSelection(fixed);
};
LOSWorkbench.prototype.classNoteDrop = function (evt, editor, info) {
  const note = CN.parseNotePath(info?.file?.path);
  if (!note || evt.defaultPrevented || !evt.dataTransfer) return;
  const images = [...evt.dataTransfer.files].filter(f => f.type.startsWith('image/'));
  // 混着别的文件（PDF 之类）就整个交还给 Obsidian，免得拆成两半各走各的。
  if (!images.length || images.length !== evt.dataTransfer.files.length) return;
  evt.preventDefault();
  // 放到松手的位置。editor.cm 是 CodeMirror 6 的视图，拿不到就退回光标处。
  const at = editor.cm?.posAtCoords?.({x: evt.clientX, y: evt.clientY});
  this.saveClassImages(images, note, info.file.path).then(text => {
    if (at == null) editor.replaceSelection(text);
    else editor.replaceRange(text, editor.offsetToPos(at));
  }).catch(e => new Notice(`图片没存上：${e.message}`));
};
/** 存进「代码 课名/附件/」，名字是「日期 课名 时分秒」；返回要插进正文的嵌入链接。 */
LOSWorkbench.prototype.saveClassImages = async function (files, note, sourcePath) {
  const vault = this.app.vault, folder = CN.attachmentFolder(note.course);
  if (!vault.getAbstractFileByPath(folder)) {
    try { await vault.createFolder(folder); } catch (error) { if (!vault.getAbstractFileByPath(folder)) throw error; }
  }
  const links = [];
  for (const file of files) {
    const ext = ((/\.([A-Za-z0-9]+)$/.exec(file.name || '') || [])[1] || file.type.split('/')[1] || 'png').toLowerCase().replace('jpeg', 'jpg');
    const name = CN.imageName(note.course, note.key, new Date(), ext);
    let path = `${folder}/${name}`;
    for (let n = 2; vault.getAbstractFileByPath(path); n++) path = `${folder}/${name.replace(/(\.[^.]+)$/, `-${n}$1`)}`;
    const saved = await vault.createBinary(path, await file.arrayBuffer());
    links.push('!' + this.app.fileManager.generateMarkdownLink(saved, sourcePath));
  }
  return links.join('\n');
};
LOSWorkbench.prototype.normalizeEditorMath = function (editor) {
  const text = editor.getValue(), fixed = CN.normalizeMath(text);
  if (fixed === text) { new Notice('没有需要改的公式写法'); return; }
  const cursor = editor.getCursor();
  editor.setValue(fixed);
  editor.setCursor({line: Math.min(cursor.line, editor.lineCount() - 1), ch: 0});
  new Notice('公式已改成 $ / $$ 写法');
};
/**
 * 给 MathJax 定义一组常用宏（\dv \pdv \abs \R …，见 CN.MATH_PREAMBLE）。
 * MathJax 里 \newcommand 定义一次之后后面的公式都认；已经渲染过的阅读视图重画一遍。
 */
LOSWorkbench.prototype.loadMathPreamble = async function () {
  if (typeof loadMathJax !== 'function') return;
  try {
    await loadMathJax();
    if (!window.MathJax?.tex2chtml) return;
    window.MathJax.tex2chtml(CN.MATH_PREAMBLE);
    for (const leaf of this.app.workspace.getLeavesOfType('markdown')) leaf.view?.previewMode?.rerender?.(true);
  } catch (error) { console.warn('[l-os-workbench] 公式宏没加载上', error); }
};
LOSWorkbench.prototype.homeSnapshot = function (now = new Date()) {
  return HomeBridge.homeSnapshot(this, now);
};
LOSWorkbench.prototype.runHomeAction = function (action) {
  return HomeBridge.runHomeAction(this, action);
};
LOSWorkbench.prototype.webeepAvailable = function () {
  return WB.available(this.app);
};
LOSWorkbench.prototype.isWeBeepRunning = function () {
  return WB.running();
};
LOSWorkbench.prototype.onWeBeepChange = function (fn) {
  return WB.onChange(fn);
};
LOSWorkbench.prototype.toggleWeBeep = function () {
  return WB.toggle(this, {
    notice: (text, ms) => new Notice(text, ms),
    onDone: () => {
      this.refresh().catch(console.error);
      this.app.workspace.trigger('l-os-webeep:changed');
    },
  });
};
LOSWorkbench.prototype.openWeBeepRecord = async function () {
  if (!this.app.vault.getAbstractFileByPath(WB.RECORD)) {
    throw Error('库里还没有 WeBeep 同步记录（课程文件/WeBeep 同步记录.md）');
  }
  return this.open(WB.RECORD);
};
LOSWorkbench.prototype.openWeBeepGuide = function () {
  new WeBeepGuideModal(this).open();
};
LOSWorkbench.prototype.syncPracticeStatusBar = function (extraDoc = null) {
  const docs = new Set(this._prStatusDocs || []);
  if (typeof document !== 'undefined' && document?.body) docs.add(document);
  if (extraDoc?.body) docs.add(extraDoc);
  for (const v of this.views || []) {
    const d = v.contentEl?.ownerDocument;
    if (d?.body) docs.add(d);
  }
  const activeDocs = new Set();
  for (const v of this.views || []) {
    if (v.closed || v.tab !== 'practice' || !v._practiceActive) continue;
    const root = v.contentEl;
    if (!root?.isConnected) continue;
    const host = v.leaf?.containerEl || root;
    const win = host.ownerDocument?.defaultView;
    const hiddenByStyle = win?.getComputedStyle ? win.getComputedStyle(host).display === 'none' : host.style?.display === 'none';
    if (hiddenByStyle) continue;
    const bodyH = host.ownerDocument?.body?.getBoundingClientRect?.().height || 0;
    if (bodyH > 0 && host.getBoundingClientRect().height <= 0) continue;
    if (root.ownerDocument?.body) activeDocs.add(root.ownerDocument);
  }
  this._prStatusDocs = new Set(activeDocs);
  for (const doc of docs) {
    if (!doc?.body) continue;
    doc.body.classList.toggle('os-pr-hide-status', activeDocs.has(doc));
  }
  for (const v of this.views || []) {
    if (!v.closed && v.tab === 'practice') v.syncPracticeFoot?.();
  }
};
LOSWorkbench.prototype.openWeBeepFolder = function () {
  return WB.openInSystem(this.app, WB.DIR);
};
module.exports = LOSWorkbench;
