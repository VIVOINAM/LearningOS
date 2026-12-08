"use strict";

/**
 * 融合主页桥接层（只读聚合 + 统一动作分发）。
 * 复用 L-OS 既有的 timetable-model / class-ledger / today-model / course-home-model /
 * practice-store / own-books-model，避免在首页画布里重复维护第二套解析与状态。
 */

const TT = require("./timetable-model");
const TM = require("./task-model");
const CN = require("./class-notes");
const CL = require("./class-ledger");
const CH = require("./course-home-model");
const OB = require("./own-books-model");
const PS = require("./practice-store");
const PM = require("./practice-model");
const M = require("./today-model");
const WB = require("./webeep-sync");
const { isSummaryNote } = require("./summary-notes");
const { dayKey, focusSnapshot, studySnapshot, rankTodayTasks, heatmapData } = require("./console-model");

const NOTE_LABEL = {
  missing: "未建",
  empty: "空壳",
  short: "不足两页",
  done: "已总结",
  measuring: "量页中",
};

function baseTitle(path) {
  return String(path || "").split("/").pop().replace(/\.(md|pdf)$/i, "");
}

function shortCourseName(title) {
  const text = String(title || "").trim();
  const cut = text.indexOf("与");
  return cut > 1 ? text.slice(0, cut) : text.slice(0, 6);
}

function dateForDay(key) {
  return new Date(`${key}T12:00:00`);
}

function readWidgetsInfo(app, today) {
  const widgets = app?.plugins?.getPlugin?.("l-os-widgets");
  const data = widgets?.data || {};
  const w = data.weather || {};
  const cache = w.cache || null;
  const weather =
    cache && typeof cache.temp === "number" && Number.isFinite(cache.temp)
      ? {
          temp: Math.round(cache.temp),
          code: Number.isFinite(Number(cache.code)) ? Number(cache.code) : 0,
          place: String(w.place || "米兰").trim() || "本地",
          at: Number(cache.at) || 0,
        }
      : null;

  const countdowns = (Array.isArray(data.countdown?.items) ? data.countdown.items : [])
    .filter((item) => item && item.name && /^\d{4}-\d{2}-\d{2}$/.test(item.date || ""))
    .map((item) => ({
      name: String(item.name).trim(),
      date: item.date,
      days: M.daysBetween(today, item.date),
    }))
    .sort((a, b) => (a.days < 0) - (b.days < 0) || Math.abs(a.days) - Math.abs(b.days));

  const quotes = (Array.isArray(data.quote?.lines) ? data.quote.lines : [])
    .map((line) => String(line || "").trim())
    .filter(Boolean);

  return { weather, countdowns, quotes };
}

async function readOwnBooksSummary(app, studyRecords = {}, today = "") {
  try {
    const file = app?.vault?.getAbstractFileByPath?.(OB.REGISTRY);
    if (!file) return { total: 0, doneCount: 0, writing: [], books: [] };
    const text = await app.vault.cachedRead(file);
    const series = OB.parseRegistry(text);
    const pdfs = (app.vault.getFiles?.() || [])
      .filter((f) => /\.pdf$/i.test(f.path))
      .map((f) => f.path);
    const resolve = (target) => {
      if (!target) return "";
      const direct = app.vault.getAbstractFileByPath(target);
      if (direct) return direct.path;
      const dest = app.metadataCache?.getFirstLinkpathDest?.(target, OB.REGISTRY);
      return dest?.path || "";
    };
    const groups = OB.buildShelf({ series, pdfs, resolve });
    const all = groups.flatMap((g) =>
      g.books.map((b) => {
        const rec = b.pdf ? studyRecords?.[b.pdf] : null;
        const todaySeconds = today && rec?.daily ? Number(rec.daily[today]) || 0 : 0;
        const page = Number(rec?.position?.page) || 0;
        const totalPages = Number(rec?.totalPages) || 0;
        return {
          title: b.title,
          series: b.series,
          status: b.status,
          progressText: b.progress
            ? b.progress.total
              ? `${b.progress.done}/${b.progress.total}${b.progress.unit}`
              : `${b.progress.done}${b.progress.unit}`
            : "",
          pagesText: b.pages
            ? b.pages.total
              ? `${b.pages.done}/${b.pages.total} 页`
              : `${b.pages.done} 页`
            : "",
          done: b.done,
          pdf: b.pdf,
          planPath: b.planPath,
          todaySeconds,
          todayMinutes: todaySeconds > 0 ? Math.max(1, Math.round(todaySeconds / 60)) : 0,
          page,
          totalPages,
        };
      })
    );
    const writing = all.filter((b) => b.status === "编写中");
    return {
      total: all.length,
      doneCount: all.filter((b) => b.status === "已完成").length,
      writing,
      books: all,
    };
  } catch {
    return { total: 0, doneCount: 0, writing: [], books: [] };
  }
}

async function readLedgerReadOnly(plugin, timetable, now) {
  if (!timetable) return null;
  const vault = plugin.app.vault;
  const today = dayKey(now.getTime());
  const classNotes = (vault.getMarkdownFiles?.() || []).filter((f) => CN.isClassNote(f.path));
  const since = classNotes.map((f) => CN.parseNotePath(f.path).key).sort()[0] || "";
  const from = dayKey(now.getTime() - (CL.BACKLOG_DAYS + 50) * 86400000);
  const texts = new Map();
  for (const file of classNotes) {
    if (CN.parseNotePath(file.path).key >= from) {
      texts.set(file.path, await vault.cachedRead(file));
    }
  }
  const ledger = CL.buildLedger({
    timetable,
    today,
    since,
    note: (course, key) => {
      const path = CN.notePath(course, key);
      const file = vault.getAbstractFileByPath(path);
      if (!file) return { path, exists: false, shell: false, pages: null };
      const text = texts.has(path) ? texts.get(path) : "";
      const shell = CL.isShell(text);
      const cached = shell ? 0 : plugin.cachedPages?.(file);
      // 首页聚合完全只读，不触发后台离屏 MathJax 量页；未量过但已有正文则按存在对待。
      const pages = cached != null ? cached : shell ? 0 : CL.TARGET_PAGES + 1;
      return { path, exists: true, shell, pages, failed: false };
    },
  });
  for (const row of ledger.next.rows) {
    const last = classNotes
      .map((f) => ({ path: f.path, ...CN.parseNotePath(f.path) }))
      .filter((n) => n.course.id === row.course.id && n.key <= today)
      .sort((a, b) => b.key.localeCompare(a.key))[0];
    row.last = last ? { key: last.key, path: last.path } : null;
  }
  return ledger;
}

async function homeSnapshot(plugin, now = new Date()) {
  const app = plugin.app;
  const today = dayKey(now.getTime());
  const catalog = plugin.courseCatalog?.() || [];
  const byId = new Map(catalog.map((c) => [c.id, c]));

  const timetable = await Promise.resolve(plugin.timetable?.(now)).catch(() => null);
  const slots = timetable?.slots || [];
  const colorMap = TT.palette(slots);
  const colorOf = (id) => {
    if (!id) return 0;
    if (colorMap.has(id)) return colorMap.get(id);
    const idx = catalog.findIndex((c) => c.id === id);
    return idx >= 0 ? (idx % 6) + 1 : 0;
  };

  const ledger = await readLedgerReadOnly(plugin, timetable, now).catch(() => null);
  const files = app.vault.getFiles?.() || [];
  const notes = files.filter(isSummaryNote);

  const capture = app.plugins.getPlugin("l-os-capture");
  const allTasks = capture?.index?.all
    ? await Promise.resolve(capture.index.all()).catch(() => [])
    : [];
  const courseOf = (task) => plugin.courseIdFor?.(task) || "";
  const courseInfo = (task) => {
    const id = courseOf(task);
    return id ? byId.get(id) || { id, title: id } : null;
  };

  const agenda = timetable ? TT.todayAgenda(slots, now) : [];
  const next = timetable ? TT.nextClass(slots, now) : null;
  const { now: currentCourses } = CH.splitSemester(catalog, {
    semester: plugin.data.courseSemester || 1,
    timetableIds: new Set(slots.map((s) => s.course.id)),
  });

  const hiddenCourses = new Set(timetable?.hidden || []);
  const activeCourses = currentCourses.filter((c) => !hiddenCourses.has(c.id));

  const classToday = new Set(agenda.map((a) => a.slot.course.id));
  const lastNote = (id) => {
    const hit = CH.courseNotes(notes, id).find(
      (n) => n.date && (classToday.has(id) ? n.date < today : n.date <= today)
    );
    return hit ? { key: hit.date, path: hit.path } : null;
  };

  const ranked = rankTodayTasks({
    tasks: allTasks.filter(TM.isOpen),
    courses: plugin.courseUrgencyMap?.() || {},
    courseOf,
    currentTask: plugin.data.timer?.task || "",
    now: now.getTime(),
  });
  const urgentTasks = M.urgentTasks(ranked, { today, isToday: TM.isToday });

  const exams = activeCourses
    .map((c) => ({ course: c, date: String(plugin.courseStateFor?.(c)?.exam || "") }))
    .filter((e) => /^\d{4}-\d{2}-\d{2}$/.test(e.date))
    .map((e) => ({ ...e, days: M.daysBetween(today, e.date) }));
  const examDays = Object.fromEntries(exams.map((e) => [e.course.id, e.days]));

  const practice = await PS.loadPractice(plugin).catch(() => ({ pages: [], days: {} }));
  const practiceRows = PM.practiceDebts(practice.pages || [], examDays).map((r) => ({
    ...r,
    course: r.page.course ? byId.get(r.page.course) || { id: r.page.course, title: r.page.course } : null,
  }));

  const unfinished = M.unfinishedNotes(ledger, { agenda });
  const recall = app.plugins.getPlugin("l-os-recall");
  const cards = recall?.list ? recall.list() : [];
  const dueCards = cards.filter((c) => c.due <= now.getTime()).length;
  const openQuestions = CH.openQuestions(plugin.study?.data?.records || {}).length;

  const rawNow = M.nowCard({
    now,
    today,
    agenda,
    next,
    rooms: timetable?.rooms || {},
    tasks: urgentTasks,
    exams,
    quiz: null,
    practice: practiceRows,
    notes: unfinished,
    lastNote,
    courseInfo,
  });
  const nowCard = rawNow
    ? { ...rawNow, color: rawNow.course ? colorOf(rawNow.course.id) : 0 }
    : null;

  const debts = M.debts({
    now,
    today,
    tasks: urgentTasks,
    exams,
    notes: unfinished,
    quiz: null,
    practice: practiceRows,
    weak: [],
    due: dueCards,
    questions: openQuestions,
    courseInfo,
  }).map((d) => ({ ...d, color: d.course ? colorOf(d.course.id) : 0 }));

  const ledgerByCourse = new Map((ledger?.today?.rows || []).map((r) => [r.course.id, r]));
  const classes = agenda.map(({ slot, state, startsIn, endsIn }) => {
    const row = ledgerByCourse.get(slot.course.id);
    const status = row?.status || "";
    const pages = row?.note?.pages ?? null;
    const noteLabel =
      status === "short" && pages != null
        ? `${Math.round(pages * 10) / 10}/2 页`
        : NOTE_LABEL[status] || "";
    return {
      course: slot.course,
      color: colorOf(slot.course.id),
      start: slot.start,
      end: slot.end,
      room: slot.room,
      state,
      startsIn,
      endsIn,
      status,
      pages,
      noteLabel,
    };
  });

  const nextDay = ledger?.next?.key
    ? {
        key: ledger.next.key,
        label: M.dayLabel(ledger.next.key),
        rows: ledger.next.rows.map((r) => ({
          course: r.course,
          color: colorOf(r.course.id),
          start: r.sessions[0]?.start || "",
          room: r.sessions[0]?.room || "",
          last: r.last || null,
        })),
      }
    : null;

  const recordedPath =
    plugin.data.lastClassNote?.path && app.vault.getAbstractFileByPath?.(plugin.data.lastClassNote.path)
      ? plugin.data.lastClassNote.path
      : "";
  const latestNotePath =
    recordedPath ||
    notes
      .map((f) => ({ path: f.path, ...CN.parseNotePath(f.path) }))
      .filter((n) => n.key && n.key <= today)
      .sort((a, b) => b.key.localeCompare(a.key))[0]?.path ||
    "";
  const parsedNote = latestNotePath ? CN.parseNotePath(latestNotePath) : null;

  const studyRecords = plugin.study?.data?.records || {};
  const study = studySnapshot({
    records: studyRecords,
    now: now.getTime(),
  });
  const ownBooks = await readOwnBooksSummary(app, studyRecords, today);

  let lastBookPath =
    plugin.data.lastTextbook && app.vault.getAbstractFileByPath?.(plugin.data.lastTextbook)
      ? plugin.data.lastTextbook
      : "";
  if (!lastBookPath) {
    const recEntries = Object.entries(studyRecords)
      .filter(([p, r]) => r && /\.pdf$/i.test(p) && app.vault.getAbstractFileByPath?.(p))
      .sort((a, b) => {
        const at = Number(a[1]?.daily?.[today]) || 0;
        const bt = Number(b[1]?.daily?.[today]) || 0;
        if (at !== bt) return bt - at;
        const ao = Number(a[1]?.lastOpened || a[1]?.updatedAt) || 0;
        const bo = Number(b[1]?.lastOpened || b[1]?.updatedAt) || 0;
        if (ao !== bo) return bo - ao;
        return (Number(b[1]?.totalSeconds) || 0) - (Number(a[1]?.totalSeconds) || 0);
      });
    lastBookPath =
      recEntries[0]?.[0] ||
      ownBooks.writing.find((b) => b.pdf && app.vault.getAbstractFileByPath?.(b.pdf))?.pdf ||
      "";
  }
  const bookRecord = lastBookPath ? studyRecords[lastBookPath] : null;
  const cont = {
    note: latestNotePath
      ? {
          path: latestNotePath,
          title: parsedNote?.course
            ? `${M.md(parsedNote.key)} ${parsedNote.course.title}`
            : baseTitle(latestNotePath),
          course: parsedNote?.course || null,
          color: parsedNote?.course ? colorOf(parsedNote.course.id) : 0,
          recorded: !!recordedPath,
        }
      : null,
    pdf: lastBookPath
      ? {
          path: lastBookPath,
          title: baseTitle(lastBookPath),
          page: Number(bookRecord?.position?.page) || 0,
          total: Number(bookRecord?.totalPages) || 0,
          todayMinutes:
            bookRecord?.daily?.[today] > 0
              ? Math.max(1, Math.round(Number(bookRecord.daily[today]) / 60))
              : 0,
        }
      : null,
  };

  const courses = activeCourses.map((c) => {
    const mine = CH.courseNotes(notes, c.id);
    const exam = String(plugin.courseStateFor?.(c)?.exam || "");
    const eDays = /^\d{4}-\d{2}-\d{2}$/.test(exam) ? M.daysBetween(today, exam) : null;
    return {
      id: c.id,
      title: c.title,
      short: shortCourseName(c.title),
      color: colorOf(c.id),
      noteCount: mine.length,
      latestNote: mine[0]?.path || "",
      exam,
      examDays: eDays,
    };
  });

  const focusOwner = app.plugins.getPlugin("l-os-focus");
  const focusSessions = focusOwner?.sessions?.() || plugin.data.sessions || [];
  const focus = focusSnapshot({
    sessions: focusSessions,
    timer: focusOwner?.state?.() || plugin.data.timer || {},
    settings: focusOwner?.settings?.() || {},
    now: now.getTime(),
  });
  const hm = heatmapData(focusSessions, { weeks: 18, now: now.getTime() });
  const focusHeatmap = {
    weeks: hm.weeks,
    activeDays: hm.activeDays,
    totalMinutes: Math.round((hm.totalSeconds || 0) / 60),
    days: hm.days.map((d) => ({ key: d.key, minutes: d.minutes, count: d.count, level: d.level })),
  };

  const openTasks = ranked.slice(0, 8).map((t) => {
    const c = courseInfo(t);
    return {
      id: t.id || `${t.path}:${t.index}`,
      text: t.text,
      due: t.due || "",
      course: c,
      color: c ? colorOf(c.id) : 0,
      task: t,
    };
  });

  const week = timetable ? TT.weekNumber(slots, now) : 0;
  const widgets = readWidgetsInfo(app, today);
  const [webeepAvailable, webeepRecord] = await Promise.all([
    WB.available(app).catch(() => false),
    WB.readRecord(app).catch(() => null),
  ]);
  const webeep = {
    available: webeepAvailable,
    running: WB.running(),
    recordPath: WB.RECORD,
    record: webeepRecord,
    summary: WB.formatRecordSummary(webeepRecord, today),
  };

  return {
    today,
    week,
    status: M.statusLine({ now, agenda, next, week }),
    hasTimetable: !!timetable,
    now: nowCard,
    classes,
    nextDay,
    debts,
    counts: {
      tasks: urgentTasks.length,
      notes: unfinished.length,
      practice: practiceRows.length,
      recall: dueCards,
      questions: openQuestions,
      total: debts.length,
    },
    cont,
    courses,
    openTasks,
    focus,
    focusHeatmap,
    study,
    ownBooks,
    widgets,
    webeep,
  };
}

async function runHomeAction(plugin, action) {
  if (!action) return null;
  switch (action.id) {
    case "class-note":
      return plugin.openClassNote(action.course);
    case "task-focus":
      return plugin.startTaskFocus(action.task);
    case "task":
      return plugin.goTab("tasks");
    case "open-note":
      return plugin.open(action.path);
    case "course-home":
      return plugin.goTab("courses", { courseId: action.course?.id });
    case "practice":
      return plugin.goTab("practice", { practiceKey: action.key });
    case "practice-all":
      return plugin.goTab("practice");
    case "daily":
      return plugin.goTab("daily");
    case "schedule":
      return plugin.goTab("schedule");
    case "recall": {
      const recall = plugin.app.plugins.getPlugin("l-os-recall");
      const due = (recall?.list?.() || []).filter((c) => c.due <= Date.now());
      return due[0] ? recall.review(due[0].key || due[0].path) : plugin.goTab("outcomes");
    }
    case "books":
      return plugin.goTab("books");
    case "ownbooks":
      return plugin.goTab("ownbooks");
    case "map":
      return plugin.goTab("knowledge");
    case "note":
      return plugin.openClassNote(action.row.course, dateForDay(action.row.key));
    case "notereview":
      return action.path ? plugin.openStudy(action.path, "notereview") : plugin.goTab("notereview");
    case "pdf": {
      const f = action.path ? plugin.app.vault.getAbstractFileByPath(action.path) : null;
      return f && plugin.openTextbook ? plugin.openTextbook(f) : plugin.openLastTextbook();
    }
    case "webeep-sync":
      return plugin.toggleWeBeep();
    case "webeep-record":
      return plugin.openWeBeepRecord();
    case "webeep-guide":
      return plugin.openWeBeepGuide();
    default:
      return plugin.goTab(action.id || "today");
  }
}

module.exports = { homeSnapshot, runHomeAction };
