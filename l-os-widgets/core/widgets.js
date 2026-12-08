"use strict";

/**
 * 挂件的全部判断都在这里，没有一行碰 DOM 或网络。
 *
 * 分出来的理由和 timer-core 一样：「还有几天」「今天该显示哪一句」这种事
 * 一旦写在渲染函数里，就只能靠开着 Obsidian 盯屏幕来验证。跨年、跨月、
 * 夏令时、只有一条语录、语录被删空——这些情况不会在你盯屏幕的那天发生。
 */

const { day } = require("../../shared/date");

/** 四个挂件的固定顺序上限：id 不在这张表里的一律丢弃，避免旧数据带进未知项。 */
const KINDS = ["clock", "quote", "countdown", "weather"];
const LABELS = { clock: "时间", quote: "每日一言", countdown: "倒计日", weather: "天气" };

// 默认语录全部取自公有领域的古籍，不带出处争议，也不需要联网拉取。
// 保留给本地自定义语录与旧版兼容；联网或离线双语模式默认优先使用下方双语精选库。
const DEFAULT_QUOTES = [
  "不积跬步，无以至千里。——《荀子》",
  "学而不思则罔，思而不学则殆。——《论语》",
  "知之者不如好之者，好之者不如乐之者。——《论语》",
  "博学之，审问之，慎思之，明辨之，笃行之。——《中庸》",
  "业精于勤，荒于嬉；行成于思，毁于随。——韩愈",
  "读书之法，在循序而渐进，熟读而精思。——朱熹",
  "路漫漫其修远兮，吾将上下而求索。——屈原",
];

// 离线兜底双语精选库：短小精炼、适合顶栏双行对照与中英轮替。
const BUILTIN_BILINGUAL_QUOTES = [
  { en: "What I cannot create, I do not understand.", zh: "凡我不能创造的，我就不算真正理解。", author: "Richard Feynman", source: "builtin" },
  { en: "Somewhere, something incredible is waiting to be known.", zh: "在某个地方，总有不可思议的真相正等待被发现。", author: "Carl Sagan", source: "builtin" },
  { en: "Simplicity is the ultimate sophistication.", zh: "至繁归于至简。", author: "Leonardo da Vinci", source: "builtin" },
  { en: "Chance favors the prepared mind.", zh: "机遇只偏爱有准备的头脑。", author: "Louis Pasteur", source: "builtin" },
  { en: "Nothing in life is to be feared, it is only to be understood.", zh: "生活中没有什么可怕的东西，只有需要去理解的东西。", author: "Marie Curie", source: "builtin" },
  { en: "We are what we repeatedly do. Excellence is a habit.", zh: "重复成就自我，卓越是一种习惯。", author: "Will Durant", source: "builtin" },
  { en: "It is not that we have a short time to live, but that we waste much of it.", zh: "人生并非短暂，而是我们浪费了太多光阴。", author: "Seneca", source: "builtin" },
  { en: "Mathematics is the art of giving the same name to different things.", zh: "数学是赋予不同事物以相同名称的艺术。", author: "Henri Poincaré", source: "builtin" },
  { en: "Stay hungry, stay foolish.", zh: "求知若饥，虚心若愚。", author: "Steve Jobs", source: "builtin" },
  { en: "The journey of a thousand miles begins with a single step.", zh: "千里之行，始于足下。", author: "老子 · Laozi", source: "builtin" },
  { en: "To learn without thinking is labor lost; to think without learning is perilous.", zh: "学而不思则罔，思而不学则殆。", author: "孔子 · Confucius", source: "builtin" },
  { en: "Well begun is half done.", zh: "良好的开端是成功的一半。", author: "Aristotle", source: "builtin" },
  { en: "Measure what is measurable, and make measurable what is not so.", zh: "测量一切可测之物，并使不可测之物变得可测。", author: "Galileo Galilei", source: "builtin" },
  { en: "Little by little, one travels far.", zh: "积跬步，致千里。", author: "J.R.R. Tolkien", source: "builtin" },
  { en: "In the middle of difficulty lies opportunity.", zh: "困难之中往往孕育着转机。", author: "Albert Einstein", source: "builtin" },
  { en: "Clarity precedes mastery.", zh: "清晰是精通的前提。", author: "Robin Sharma", source: "builtin" },
  { en: "The best way to predict the future is to invent it.", zh: "预测未来的最好方式，就是亲手创造它。", author: "Alan Kay", source: "builtin" },
  { en: "Discipline is choosing between what you want now and what you want most.", zh: "自律是在眼前的欲望与长远的目标之间做出选择。", author: "Abraham Lincoln", source: "builtin" },
  { en: "Knowledge speaks, but wisdom listens.", zh: "知识善于言说，智慧懂得倾听。", author: "Jimi Hendrix", source: "builtin" },
  { en: "Do not dwell in the past, do not dream of the future, concentrate the mind on the present.", zh: "不念过往，不畏将来，专注当下。", author: "Buddha", source: "builtin" },
  { en: "An investment in knowledge pays the best interest.", zh: "对知识的投资总能带来最丰厚的回报。", author: "Benjamin Franklin", source: "builtin" },
  { en: "First principles are the quiet foundation of every deep answer.", zh: "第一性原理是一切深刻答案的静默基石。", author: "L-OS", source: "builtin" },
  { en: "Patience and persistence have a magical effect before which difficulties disappear.", zh: "耐心与毅力具有神奇的力量，困难终将在其面前消融。", author: "John Quincy Adams", source: "builtin" },
  { en: "Study the science of art. Study the art of science.", zh: "研习艺术中的科学，也研习科学中的艺术。", author: "Leonardo da Vinci", source: "builtin" },
];

const QUOTE_DISPLAY_MODES = ["bilingual", "alternate", "zh", "en"];
const QUOTE_DISPLAY_LABELS = {
  bilingual: "双语对照",
  alternate: "中英轮替",
  zh: "仅中文",
  en: "仅英文",
};
const QUOTE_SOURCES = ["auto", "bilingual_daily", "mixed", "custom"];
const QUOTE_SOURCE_LABELS = {
  auto: "智能双语（精译 + 名言）",
  bilingual_daily: "每日精译（扇贝 / 词霸）",
  mixed: "名言随机（DummyJSON / 一言）",
  custom: "仅本地自定义",
};
const QUOTE_ROTATE_OPTIONS = [0, 15, 30, 60];
const QUOTE_SOURCE_BADGES = {
  shanbay: "扇贝每日一句",
  iciba: "词霸每日一句",
  hitokoto: "一言",
  dummyjson: "DummyJSON",
  zenquotes: "ZenQuotes",
  custom: "自定义",
  builtin: "精选双语",
};

const CITY_PRESETS = [
  { name: "米兰", lat: 45.46, lon: 9.19 },
  { name: "北京", lat: 39.9, lon: 116.4 },
  { name: "上海", lat: 31.23, lon: 121.47 },
  { name: "深圳", lat: 22.54, lon: 114.06 },
  { name: "杭州", lat: 30.27, lon: 120.15 },
  { name: "东京", lat: 35.68, lon: 139.77 },
  { name: "伦敦", lat: 51.51, lon: -0.13 },
  { name: "苏黎世", lat: 47.37, lon: 8.54 },
];

const clamp = (value, min, max, fallback) => {
  const n = Math.round(Number(value));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};
const text = (value) => String(value ?? "").replace(/\s+/g, " ").trim();
const wallpaperVisibility = (value) => clamp(value, 0, 100, 14);
const glassBlurPx = (value) => clamp(value, 0, 40, 28);
/**
 * 玻璃浓度，0 = 极清透，100 = 全着色（iOS 27 设置里那个滑块）。默认 50，正好落在
 * 7.0 定下的玻璃浓度上，装上之后什么都不变，拖了才变。
 * 这里只把百分比换成 0–1；每套主题把它映射到自己的不透明度区间（见 shared/tokens.css），
 * 区间的下端由 tools/legibility.cjs 在最清透那一档量定。
 */
const glassTint = (value) => clamp(value, 0, 100, 50);

/** 合法的 YYYY-MM-DD，并且真的存在这一天（2026-02-30 不算）。 */
function validDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ""));
  if (!match) return "";
  const [, y, m, d] = match.map(Number);
  const probe = new Date(y, m - 1, d, 12, 0, 0, 0);
  return probe.getFullYear() === y && probe.getMonth() === m - 1 && probe.getDate() === d ? value : "";
}

/**
 * 相差几天。两端都取当天正午再相减——取零点会在夏令时切换的那一周
 * 少算或多算一天，而倒计日恰恰是那种差一天就没意义的东西。
 */
function daysUntil(dateString, now = Date.now()) {
  if (!validDate(dateString)) return null;
  const [y, m, d] = dateString.split("-").map(Number);
  const target = new Date(y, m - 1, d, 12, 0, 0, 0);
  const today = new Date(now);
  const base = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 12, 0, 0, 0);
  return Math.round((target - base) / 86400000);
}

/** 天数 -> 人话。过去的日子也留着：纪念日和截止日用同一个挂件。 */
function countdownLabel(days) {
  if (days === null) return "日期无效";
  if (days === 0) return "就是今天";
  if (days === 1) return "明天";
  if (days === -1) return "昨天";
  return days > 0 ? `还有 ${days} 天` : `已过 ${-days} 天`;
}

/**
 * 按日期散列出一个下标。语录和壁纸共用这一套——
 * 随机的话每次刷新工作台都换，「每日一言」会变成「每秒一言」。
 */
function dayIndex(key, count) {
  if (!(count > 0)) return -1;
  let hash = 0;
  for (const ch of String(key)) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return hash % count;
}

/** 今天显示哪一句（保留旧版字符串接口）。 */
function pickQuote(lines, key = day()) {
  const pool = (Array.isArray(lines) ? lines : []).map(text).filter(Boolean);
  const at = dayIndex(key, pool.length);
  return at < 0 ? "" : pool[at];
}

/** 粗判语种：汉字占比达到一定比例视为中文，否则英文。 */
function detectLang(value) {
  const s = text(value);
  if (!s) return "zh";
  const cjk = (s.match(/[\u3400-\u9fff]/g) || []).length;
  const latin = (s.match(/[A-Za-z]/g) || []).length;
  if (cjk === 0 && latin > 0) return "en";
  return cjk * 2 >= latin ? "zh" : "en";
}

/** 拆出句尾「——作者 / — Author」，便于双语展示时避免重复署名。 */
function splitAuthor(raw) {
  const s = text(raw);
  const m = /^(.*?)\s*(?:——|--|—)\s*([^—-]{1,40})$/.exec(s);
  if (m && m[1].trim()) return { body: m[1].trim(), author: m[2].trim() };
  return { body: s, author: "" };
}

/** 解析用户自定义的语录行：支持单语，也支持「English | 中文」双语格式。 */
function parseCustomQuoteLine(line) {
  const raw = text(line);
  if (!raw) return null;
  const parts = raw.split(/\s*[|｜]\s*/).map(text).filter(Boolean);
  if (parts.length >= 2) {
    const a = splitAuthor(parts[0]);
    const b = splitAuthor(parts[1]);
    const aLang = detectLang(a.body);
    const bLang = detectLang(b.body);
    const author = b.author || a.author || "";
    if (aLang === "en" && bLang === "zh") return { en: a.body, zh: b.body, author, source: "custom" };
    if (aLang === "zh" && bLang === "en") return { en: b.body, zh: a.body, author, source: "custom" };
    return { en: a.body, zh: b.body, author, source: "custom" };
  }
  const { body, author } = splitAuthor(raw);
  if (!body) return null;
  return detectLang(body) === "en"
    ? { en: body, zh: "", author, source: "custom" }
    : { en: "", zh: body, author, source: "custom" };
}

function normalizeQuoteEntry(entry) {
  if (!entry || typeof entry !== "object") return null;
  const en = text(entry.en).slice(0, 260);
  const zh = text(entry.zh).slice(0, 260);
  if (!en && !zh) return null;
  const author = text(entry.author).slice(0, 60);
  const source = text(entry.source).slice(0, 24) || "online";
  const date = validDate(entry.date);
  const fetchedAt = Number.isFinite(Number(entry.fetchedAt)) ? Number(entry.fetchedAt) : 0;
  return { en, zh, author, source, date, fetchedAt };
}

function quoteKey(entry) {
  const a = text(entry?.en).toLowerCase();
  const b = text(entry?.zh);
  return a || b;
}

function mergeQuoteCache(existing, incoming, limit = 30) {
  const seen = new Set();
  const out = [];
  for (const raw of [...(Array.isArray(incoming) ? incoming : []), ...(Array.isArray(existing) ? existing : [])]) {
    const item = normalizeQuoteEntry(raw);
    if (!item) continue;
    const key = quoteKey(item);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(item);
    if (out.length >= limit) break;
  }
  return out;
}

function quoteFromShanbay(body, now = Date.now()) {
  const src = body?.data && typeof body.data === "object" ? body.data : body;
  if (!src || typeof src !== "object") return null;
  const en = text(src.content);
  const zh = text(src.translation);
  if (!en && !zh) return null;
  return normalizeQuoteEntry({
    en,
    zh,
    author: text(src.author),
    source: "shanbay",
    date: validDate(src.assign_date) || day(new Date(now)),
    fetchedAt: now,
  });
}

function quoteFromIciba(body, now = Date.now()) {
  if (!body || typeof body !== "object") return null;
  const en = text(body.content);
  const zh = text(body.note);
  if (!en && !zh) return null;
  const rawAuthor = text(body.author);
  return normalizeQuoteEntry({
    en,
    zh,
    author: rawAuthor,
    source: "iciba",
    date: validDate(body.dateline) || day(new Date(now)),
    fetchedAt: now,
  });
}

function quoteFromHitokoto(body, now = Date.now()) {
  if (!body || typeof body !== "object") return null;
  const zh = text(body.hitokoto);
  if (!zh) return null;
  const who = text(body.from_who);
  const from = text(body.from);
  const author = who && from && who !== from ? `${who} ·《${from}》` : who || (from ? `《${from}》` : "");
  return normalizeQuoteEntry({
    en: "",
    zh,
    author,
    source: "hitokoto",
    date: day(new Date(now)),
    fetchedAt: now,
  });
}

function quoteFromDummyJson(body, now = Date.now()) {
  if (!body || typeof body !== "object") return null;
  const en = text(body.quote);
  if (!en) return null;
  return normalizeQuoteEntry({
    en,
    zh: "",
    author: text(body.author),
    source: "dummyjson",
    date: day(new Date(now)),
    fetchedAt: now,
  });
}

function quoteFromZenQuotes(body, now = Date.now()) {
  const item = Array.isArray(body) ? body[0] : body;
  if (!item || typeof item !== "object") return null;
  const en = text(item.q);
  if (!en || /too many requests/i.test(en)) return null;
  return normalizeQuoteEntry({
    en,
    zh: "",
    author: text(item.a),
    source: "zenquotes",
    date: day(new Date(now)),
    fetchedAt: now,
  });
}

function translationFromMyMemory(body, original = "") {
  const translated = text(body?.responseData?.translatedText);
  if (!translated) return "";
  if (/MYMEMORY WARNING|QUERY LENGTH LIMIT|PLEASE SELECT TWO DISTINCT/i.test(translated)) return "";
  if (translated.toLowerCase() === text(original).toLowerCase()) return "";
  return translated.slice(0, 260);
}

function isDefaultLines(lines) {
  if (!Array.isArray(lines) || lines.length !== DEFAULT_QUOTES.length) return false;
  return lines.every((l, i) => text(l) === DEFAULT_QUOTES[i]);
}

/** 构造当前生效的语录池：优先使用联网缓存，再用内置精选双语兜底。 */
function buildQuotePool(quoteData = {}) {
  const source = QUOTE_SOURCES.includes(quoteData.source) ? quoteData.source : "auto";
  const customEntries = (Array.isArray(quoteData.lines) ? quoteData.lines : [])
    .map(parseCustomQuoteLine)
    .filter(Boolean);
  if (source === "custom" || quoteData.online === false) {
    if (customEntries.length && !isDefaultLines(quoteData.lines)) return customEntries;
    if (source === "custom") return customEntries.length ? customEntries : BUILTIN_BILINGUAL_QUOTES.slice();
    return mergeQuoteCache(BUILTIN_BILINGUAL_QUOTES, customEntries, 80);
  }
  const cached = (Array.isArray(quoteData.cache) ? quoteData.cache : [])
    .map(normalizeQuoteEntry)
    .filter(Boolean);
  const extraCustom = isDefaultLines(quoteData.lines) ? [] : customEntries;
  return mergeQuoteCache(BUILTIN_BILINGUAL_QUOTES, [...cached, ...extraCustom], 80);
}

/**
 * 将一条语录按展示模式格式化为可渲染结构：
 * - bilingual：英文在上、中文对照在下（缺少一语时自动退回单行）
 * - alternate：按轮次中英轮替（偶数轮英文、奇数轮中文，悬停仍可看完整对照）
 * - zh / en：固定单语
 */
function formatQuoteDisplay(item, { displayMode = "bilingual", turn = 0 } = {}) {
  const entry = normalizeQuoteEntry(item);
  if (!entry) return { primary: "", secondary: "", author: "", source: "", fullEn: "", fullZh: "", activeLang: "zh" };
  const mode = QUOTE_DISPLAY_MODES.includes(displayMode) ? displayMode : "bilingual";
  const en = entry.en;
  const zh = entry.zh;
  const author = entry.author;
  const withAuthor = (s) => (author && s && !s.includes(author) ? `${s} ——${author}` : s);
  if (mode === "bilingual") {
    if (en && zh) {
      if (entry.source === "hitokoto") {
        return { primary: withAuthor(zh), secondary: en, author, source: entry.source, fullEn: en, fullZh: zh, activeLang: "bi" };
      }
      return { primary: en, secondary: withAuthor(zh), author, source: entry.source, fullEn: en, fullZh: zh, activeLang: "bi" };
    }
    const single = en || zh;
    return { primary: withAuthor(single), secondary: "", author, source: entry.source, fullEn: en, fullZh: zh, activeLang: en ? "en" : "zh" };
  }
  if (mode === "en") {
    const pick = en || zh;
    return { primary: withAuthor(pick), secondary: "", author, source: entry.source, fullEn: en, fullZh: zh, activeLang: en ? "en" : "zh" };
  }
  if (mode === "zh") {
    const pick = zh || en;
    return { primary: withAuthor(pick), secondary: "", author, source: entry.source, fullEn: en, fullZh: zh, activeLang: zh ? "zh" : "en" };
  }
  // alternate：中英轮替
  const preferEn = Math.abs(Math.trunc(Number(turn) || 0)) % 2 === 0;
  const pick = preferEn ? (en || zh) : (zh || en);
  const activeLang = preferEn ? (en ? "en" : "zh") : (zh ? "zh" : "en");
  return { primary: withAuthor(pick), secondary: "", author, source: entry.source, fullEn: en, fullZh: zh, activeLang };
}

/**
 * 从 JPEG 文件头里读出宽高。
 *
 * Windows 聚焦把横版壁纸和竖版（手机用）混在同一堆文件里，文件名只有一串数字，
 * 绝大多数连尺寸后缀都没有——不解析就分不出哪张能用。
 *
 * 只认 SOF 段（0xFFC0–0xFFCF，跳过 C4/C8/CC 这三个不是 SOF 的）。
 * 传进来的可以只是文件开头几十 KB：SOF 一定在图像数据之前。
 */
function jpegSize(buffer) {
  if (!buffer || buffer.length < 4 || buffer[0] !== 0xFF || buffer[1] !== 0xD8) return null;
  let i = 2;
  while (i < buffer.length - 8) {
    if (buffer[i] !== 0xFF) { i += 1; continue; }
    const marker = buffer[i + 1];
    if (marker >= 0xC0 && marker <= 0xCF && marker !== 0xC4 && marker !== 0xC8 && marker !== 0xCC) {
      return { height: buffer.readUInt16BE(i + 5), width: buffer.readUInt16BE(i + 7) };
    }
    const length = buffer.readUInt16BE(i + 2);
    if (!(length > 0)) return null;   // 段长为 0 会原地死循环
    i += 2 + length;
  }
  return null;
}

/** 够宽、是横版，才当得了背景。竖版是手机壁纸，铺开会糊成一团。 */
function usableWallpaper(size) {
  return !!size && size.width > size.height && size.width >= 1000;
}

/**
 * 今天用哪一张。列表先按路径排序再取，是为了让同一天多次打开拿到同一张——
 * 目录读出来的顺序不保证稳定。
 *
 * shift 是「手动换一张」用的偏移量。在这之前它不存在，于是那个按钮只能
 * 清掉插件里「当前是哪张」的记忆再调一遍——而这个函数是 (列表, 日期) 的
 * 纯函数，同一天怎么算都是同一张。按钮重读了几 MB 的同一个文件，
 * 重新建了一个 blob URL，界面一点没变，还弹「已换一张」。
 *
 * 偏移在池子里绕圈，所以按到底会回到起点，不会有「换不动了」的死角。
 */
function pickWallpaper(paths, key = day(), shift = 0) {
  const pool = (Array.isArray(paths) ? paths : []).filter(Boolean).slice().sort();
  const at = dayIndex(key, pool.length);
  if (at < 0) return "";
  const step = Math.trunc(Number(shift)) || 0;
  return pool[(((at + step) % pool.length) + pool.length) % pool.length];
}

/**
 * 当前该用的偏移量。手动挑的那张只在当天有效：第二天回到「今天该是哪张」，
 * 否则今天往后拨的三张会永久跟着你，而「每天换一张」就成了「每天换一张、
 * 但永远差三格」——一个没人能解释的状态。
 */
function wallpaperShift(wallpaper = {}, key = day()) {
  if (!wallpaper || wallpaper.shiftDay !== key) return 0;
  return Math.trunc(Number(wallpaper.shift)) || 0;
}

/**
 * 二十四小时制，小时补零。7.0 起没有第二种。
 *
 * 6.4 最初把「上午 」拼在前面，结果在 196px 的左栏里「上午 7:55:50」放不下，
 * 27px 的大字折成两行、卡片从 62px 长到 99px，四个挂件加起来溢出 11px，
 * 挂件区冒出一条滚动条。时段是限定语，不该和读数抢同一行的宽度。
 *
 * 7.0 把十二小时制这个开关也删了，同一个理由的另一面：**补零和时段是一件事**。
 * 时钟用 --os-display 那支高反差衬线展示号，十二小时制不补零，于是 9:59 跳到
 * 10:00 的那一刻读数宽一位——196px 的固定左栏、27px 的大字，那是看得见的抖动。
 * 一个读数不该因为到了整点就改变自己占的宽度。
 *
 * 旧数据里的 clock.hour12 由 normalize 直接丢掉，不需要迁移代码。
 */
function clockText(date, { seconds = false } = {}) {
  const pad = (n) => String(n).padStart(2, "0");
  const parts = [pad(date.getHours()), pad(date.getMinutes())];
  if (seconds) parts.push(pad(date.getSeconds()));
  return parts.join(":");
}

function dateText(date) {
  return date.toLocaleDateString("zh-CN", { month: "long", day: "numeric", weekday: "long" });
}

// WMO 天气代码表。Open-Meteo 返回的是这套编号，不是文字。
const WMO = [
  [[0], "晴"], [[1], "大致晴朗"], [[2], "多云"], [[3], "阴"],
  [[45, 48], "雾"], [[51, 53, 55], "毛毛雨"], [[56, 57], "冻毛毛雨"],
  [[61, 63, 65], "雨"], [[66, 67], "冻雨"], [[71, 73, 75], "雪"], [[77], "雪粒"],
  [[80, 81, 82], "阵雨"], [[85, 86], "阵雪"], [[95], "雷阵雨"], [[96, 99], "雷阵雨伴冰雹"],
];

// 同一套 WMO 码的图标名。页头那一行只有一行高，靠一个字形比靠「多云」两个字快。
// 用的是 Obsidian 内置的 lucide 名，拿不到 setIcon 时整段跳过，不留空位。
const WMO_ICON = [
  [[0], "sun"], [[1], "cloud-sun"], [[2], "cloud"], [[3], "cloudy"],
  [[45, 48], "cloud-fog"], [[51, 53, 55, 56, 57], "cloud-drizzle"],
  [[61, 63, 65, 66, 67, 80, 81, 82], "cloud-rain"],
  [[71, 73, 75, 77, 85, 86], "cloud-snow"],
  [[95], "cloud-lightning"], [[96, 99], "cloud-hail"],
];

function weatherIcon(code) {
  const hit = WMO_ICON.find(([codes]) => codes.includes(Number(code)));
  return hit ? hit[1] : "cloud";
}

/**
 * 自绘图标画哪一幕。和 WMO_ICON 一一对应，分组也一样——
 * 两张表分不开：lucide 那套是退路，退路和正路必须画的是同一件事，
 * 否则「画不出来就退回 lucide」会在某些天气下换掉图的含义。
 * weatherScenesCoverIcons() 把这一点钉死。
 *
 * 为什么是 id 而不是 SVG 字符串：core 不碰 DOM（见文件头）。图形由 main.js
 * 用 createElementNS 建，这里只回答「画哪一幕」。顺带也避开 innerHTML。
 */
const WMO_SCENE = [
  [[0], "sun"], [[1], "sun-cloud"], [[2], "cloud"], [[3], "overcast"],
  [[45, 48], "fog"], [[51, 53, 55, 56, 57], "drizzle"],
  [[61, 63, 65, 66, 67, 80, 81, 82], "rain"],
  [[71, 73, 75, 77, 85, 86], "snow"],
  [[95], "thunder"], [[96, 99], "hail"],
];

const SCENES = WMO_SCENE.map(([, id]) => id);

function weatherScene(code) {
  const hit = WMO_SCENE.find(([codes]) => codes.includes(Number(code)));
  return hit ? hit[1] : "cloud";
}

/** 两张表的分组必须逐组相同。测试拿它当断言，不是拿来运行时判的。 */
function weatherScenesCoverIcons() {
  if (WMO_SCENE.length !== WMO_ICON.length) return false;
  return WMO_SCENE.every(([codes], i) =>
    codes.length === WMO_ICON[i][0].length && codes.every((c, j) => c === WMO_ICON[i][0][j]));
}

/**
 * 图标该不该动。
 *
 * 三条里最要紧的是 stale：缓存过期、取数失败、没填坐标的时候，读数其实
 * 是旧的，而一个还在下雨的图标会让人以为它是刚取回来的。**用动效表达一个
 * 没更新的读数，就是用展示效果编数据**——协作规则第四条挡的正是这件事。
 *
 * reduced 走 prefers-reduced-motion；hidden 走文档可见性：窗口不在前台时
 * 不必让合成器一直转，6.6.1 那一轮刚为同类开销付过账。
 */
function weatherAnimated({ stale = false, reduced = false, hidden = false } = {}) {
  return !stale && !reduced && !hidden;
}

function weatherText(code) {
  const hit = WMO.find(([codes]) => codes.includes(Number(code)));
  return hit ? hit[1] : "未知天气";
}

/** 缓存过期没有。没坐标、没缓存、超过间隔都算该重新取。 */
function weatherStale(cache, refreshMinutes, now = Date.now()) {
  if (!cache || !Number.isFinite(Number(cache.at))) return true;
  return now - Number(cache.at) >= Math.max(1, Number(refreshMinutes) || 60) * 60000;
}

/**
 * Number(null)、Number('')、Number([]) 全是 0，而 0 是一个合法纬度、也是一个
 * 合法气温。这一层不加，没填过坐标的全新安装会去查 0,0 点的天气，
 * 接口少返回一个字段则显示成「0°」。
 */
function numberOrNull(value) {
  if (value === null || value === undefined || typeof value === "boolean" || String(value).trim() === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/**
 * 坐标降到两位小数再出门。两位约合 1 公里，足够查天气，
 * 但不足以指出你坐在哪栋楼里——这是这个插件唯一一处对外发请求的地方。
 */
function roundCoord(value) {
  const n = numberOrNull(value);
  return n === null ? null : Math.round(n * 100) / 100;
}

function weatherUrl({ lat, lon }) {
  const a = roundCoord(lat), o = roundCoord(lon);
  if (a === null || o === null || Math.abs(a) > 90 || Math.abs(o) > 180) return "";
  return `https://api.open-meteo.com/v1/forecast?latitude=${a}&longitude=${o}&current=temperature_2m,weather_code&timezone=auto`;
}

/** 把 Open-Meteo 的响应收成缓存条目；字段缺一个就当没取到。 */
function weatherFromResponse(body, now = Date.now()) {
  const current = body && typeof body === "object" ? body.current : null;
  if (!current) return null;
  // 同样躲 Number(null)===0：字段缺失时气温会变成一个看起来很正常的 0 度。
  const temp = numberOrNull(current.temperature_2m), code = numberOrNull(current.weather_code);
  if (temp === null || code === null) return null;
  return { at: now, temp: Math.round(temp), code };
}

function normalizeCountdownItems(value) {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => ({ name: text(item?.name).slice(0, 40), date: validDate(item?.date) }))
    .filter((item) => item.name && item.date)
    .slice(0, 20);
}

/**
 * 挂件顺序与开关。写成一个数组而不是 {clock:true,...}，
 * 因为顺序也是设置的一部分——拖动排序时不必再存第二份字段。
 */
/**
 * 挂件能去的三个地方。
 *
 * top / bottom 在左栏，分别是导航上方和下方；header 是今日页标题那一行的右端。
 * 三档而不是两档的理由是天气：它一行就说完（17° 多云 · 米兰），塞进左栏得竖着摆成
 * 一张 85px 的卡，而页头那一行本来就空着一大段。
 */
const SLOTS = ["top", "bottom", "header"];
const SLOT_LABELS = { top: "导航上", bottom: "导航下", header: "页头" };

// 时间在左栏顶部——那是视线第一个落点，而时间是一眼扫过去就要读到的东西。
// 语录和倒计日是「有空才看」，留在导航下方那段空档。天气去页头，横着排。
const DEFAULT_SLOT = { clock: "top", quote: "bottom", countdown: "bottom", weather: "header" };
const DEFAULT_ON = { clock: true, quote: true, countdown: true, weather: false };
const DEFAULT_ORDER = KINDS.map((id) => ({ id, on: DEFAULT_ON[id], slot: DEFAULT_SLOT[id] }));

// 6.4 早期只有两档，用一个 top 布尔存，默认值是这张表。
const LEGACY_TOP = { clock: true, quote: false, countdown: false, weather: false };

/**
 * 认三种写法：现在的 slot 字符串、早期的 top 布尔、以及都没有的最早那版。
 * 迁移在读的时候做，不写迁移脚本——这份数据小到重算一遍比维护一段迁移代码便宜。
 *
 * top 布尔那一档要分清「用户按过按钮」和「这只是当时的默认值」：
 * 天气当时默认 top:false，照字面迁移就是 bottom，可它从来不是谁选的——
 * 三档之后天气的默认位置是页头，那条存档该走新默认，而不是被一个没人做过的
 * 选择钉在左栏里。只有和当时默认不同的值才是真的选择，那种才照搬。
 */
function slotOf(entry, id) {
  if (SLOTS.includes(entry?.slot)) return entry.slot;
  if (typeof entry?.top === "boolean" && entry.top !== LEGACY_TOP[id]) return entry.top ? "top" : "bottom";
  return DEFAULT_SLOT[id];
}

function normalizeOrder(value) {
  const seen = new Set();
  const out = [];
  for (const entry of Array.isArray(value) ? value : []) {
    const id = typeof entry === "string" ? entry : entry?.id;
    if (!KINDS.includes(id) || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, on: entry?.on !== false, slot: slotOf(entry, id) });
  }
  // 一项都认不出来（空数组、整段损坏）就退回默认，而不是交出一个四项全关的侧栏——
  // 那种状态下界面上没有任何入口能改回来。
  if (!seen.size) return DEFAULT_ORDER.map((entry) => ({ ...entry }));
  // 数据里没提到的挂件补在末尾，默认关闭：新增一个挂件不该在所有人的侧栏里自己冒出来。
  for (const id of KINDS) if (!seen.has(id)) out.push({ id, on: false, slot: DEFAULT_SLOT[id] });
  return out;
}

function normalize(raw) {
  const source = raw && typeof raw === "object" ? raw : {};
  const quote = source.quote || {};
  const weather = source.weather || {};
  const clock = source.clock || {};
  const home = source.home || {};
  const lines = Array.isArray(quote.lines) ? quote.lines.map(text).filter(Boolean) : null;
  const rotateRaw = Number(quote.autoRotateMinutes);
  return {
    schemaVersion: 1,
    // 第一次安装：时间和每日一言开着，倒计日和天气等你填了内容再说。
    order: normalizeOrder(source.order),
    clock: { seconds: clock.seconds === true, date: clock.date !== false },
    quote: {
      lines: lines && lines.length ? lines.slice(0, 200) : DEFAULT_QUOTES.slice(),
      online: quote.online !== false,
      displayMode: QUOTE_DISPLAY_MODES.includes(quote.displayMode) ? quote.displayMode : "bilingual",
      source: QUOTE_SOURCES.includes(quote.source) ? quote.source : "auto",
      autoRotateMinutes: QUOTE_ROTATE_OPTIONS.includes(rotateRaw) ? rotateRaw : 30,
      cache: mergeQuoteCache([], quote.cache, 30),
      lastFetchDay: validDate(quote.lastFetchDay),
    },
    countdown: { items: normalizeCountdownItems(source.countdown?.items), max: clamp(source.countdown?.max, 1, 8, 3) },
    // 默认开：用户要的就是这个。读不到聚焦目录时自己退回渐变，不会留下坏掉的界面。
    wallpaper: {
      on: source.wallpaper?.on !== false,
      visibility: wallpaperVisibility(source.wallpaper?.visibility),
      glassTint: glassTint(source.wallpaper?.glassTint),
      blurPx: glassBlurPx(source.wallpaper?.blurPx),
      allAesthetics: source.wallpaper?.allAesthetics === true,
      // 手动换一张的偏移，连同它属于哪一天。跨日作废，见 wallpaperShift。
      shift: clamp(source.wallpaper?.shift, 0, 999, 0),
      shiftDay: text(source.wallpaper?.shiftDay).slice(0, 10),
    },
    weather: {
      lat: roundCoord(weather.lat),
      lon: roundCoord(weather.lon),
      place: text(weather.place).slice(0, 24),
      refreshMinutes: clamp(weather.refreshMinutes, 10, 720, 60),
      showCondition: weather.showCondition !== false,
      cache: weather.cache && Number.isFinite(Number(weather.cache.at)) ? { at: Number(weather.cache.at), temp: Number(weather.cache.temp), code: Number(weather.cache.code) } : null,
    },
    home: {
      showGreeting: home.showGreeting !== false,
      showWeek: home.showWeek !== false,
      showAestheticSwitch: home.showAestheticSwitch !== false,
      defaultArchiveTab: home.defaultArchiveTab === "books" ? "books" : "evals",
      courseLimit: Number(home.courseLimit) === 8 ? 8 : 4,
      heatWeeks: [12, 16, 20].includes(Number(home.heatWeeks)) ? Number(home.heatWeeks) : 16,
      activeGoalMinutes: clamp(home.activeGoalMinutes, 60, 720, 240),
    },
  };
}

/**
 * 排好序、已启用、有内容可显示、并且属于这个槽位的挂件。
 * slot 省略时返回全部三个槽位——测试和「一个都没开吗」这种判断用得上。
 */
function activeWidgets(data, slot) {
  return data.order
    .filter((entry) => entry.on)
    .filter((entry) => slot === undefined || entry.slot === slot)
    .filter((entry) => {
      if (entry.id === "countdown") return data.countdown.items.length > 0;
      if (entry.id === "quote") return data.quote.lines.length > 0;
      if (entry.id === "weather") return weatherUrl(data.weather) !== "";
      return true;
    })
    .map((entry) => entry.id);
}

/** 倒计日按「离今天多近」排，已经过去的排在最后。 */
function sortedCountdowns(items, now = Date.now()) {
  return items
    .map((item) => ({ ...item, days: daysUntil(item.date, now) }))
    .sort((a, b) => (a.days < 0) - (b.days < 0) || Math.abs(a.days) - Math.abs(b.days));
}

module.exports = {
  KINDS, LABELS, DEFAULT_QUOTES, BUILTIN_BILINGUAL_QUOTES, DEFAULT_SLOT, SLOTS, SLOT_LABELS,
  QUOTE_DISPLAY_MODES, QUOTE_DISPLAY_LABELS, QUOTE_SOURCES, QUOTE_SOURCE_LABELS, QUOTE_ROTATE_OPTIONS, QUOTE_SOURCE_BADGES,
  CITY_PRESETS,
  normalize, normalizeOrder, normalizeCountdownItems, activeWidgets,
  validDate, daysUntil, countdownLabel, sortedCountdowns,
  pickQuote, dayIndex, clockText, dateText,
  detectLang, parseCustomQuoteLine, normalizeQuoteEntry, mergeQuoteCache, buildQuotePool, formatQuoteDisplay,
  quoteFromShanbay, quoteFromIciba, quoteFromHitokoto, quoteFromDummyJson, quoteFromZenQuotes, translationFromMyMemory,
  jpegSize, usableWallpaper, pickWallpaper, wallpaperShift, wallpaperVisibility, glassTint, glassBlurPx,
  weatherText, weatherIcon, weatherScene, weatherScenesCoverIcons, weatherAnimated, SCENES,
  weatherStale, weatherUrl, weatherFromResponse, roundCoord,
};
