"use strict";
/*
 * 起 Octave / MATLAB 跑一份作答，读回变量，交给 code-judge.js。工作台的覆盖编辑器和内核的工具（check-code.cjs）共用这一份。
 *
 * 能取消：传 AbortSignal。杀进程是异步的（matlab.exe 只是启动器，要按进程树杀），不卡 Obsidian 的主线程。
 * 这里没有沙盒：解释器有整机权限（system 一句话的事）。挡得住的只有「谁能发起运行」，所以只有工作台能调它，
 * 页面消息永远到不了这里；规格和初始代码也只从磁盘读（checkConf）。
 */
const {checkSpec, judge} = require('./code-judge');
const {OUT, buildFiles, parseResult, usedIdentifiers, splitSource} = require('./code-driver');
const {highlight} = require('../l-os-code/core/matlab');

const RUNTIMES = {
  octave: {exe: 'octave-cli', args: ['--no-gui', '--quiet', '--no-window-system', '--eval', 'los_driver'], timeoutSec: 20, label: 'Octave'}, // 脚本里作图时 gnuplot 首次约 9 s
  matlab: {exe: 'matlab', args: ['-batch', 'los_driver'], timeoutSec: 180, label: 'MATLAB'},
};
/** 命令行输出留多少。死循环里 disp 能在几秒内打出几百 MB，不能全攒在内存里。 */
const KEEP_BYTES = 256 * 1024;
const TERM_CHARS = 64000;
const node = () => ({fs: require('node:fs'), path: require('node:path'), os: require('node:os'), cp: require('node:child_process')});

/** 只动这次起的这一棵进程树。 */
function killTree(child) {
  const {cp} = node();
  return new Promise(resolve => {
    if (process.platform !== 'win32') { child.kill('SIGKILL'); resolve(); return; }
    const killer = cp.spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], {stdio: 'ignore', windowsHide: true});
    killer.once('error', () => resolve());
    killer.once('close', () => resolve());
  });
}

/** 留尾巴的缓冲：按字节攒，最后一次解码，多字节字符不会被 chunk 切坏。 */
function tailBuffer() {
  let parts = [], size = 0;
  return {
    push(d) { parts.push(d); size += d.length; while (size > KEEP_BYTES && parts.length > 1) { size -= parts[0].length; parts.shift(); } },
    text() { return Buffer.concat(parts).toString('utf8'); },
  };
}

function runProcess(runtime, cwd, timeoutSec, signal) {
  const {cp} = node(), cmd = RUNTIMES[runtime];
  return new Promise(resolve => {
    const out = tailBuffer(), err = tailBuffer();
    let timedOut = false, stopped = false, killing = null, child;
    const finish = extra => { clearTimeout(timer); signal?.removeEventListener('abort', onAbort); resolve({...extra, stdout: out.text(), stderr: err.text(), timedOut, stopped}); };
    const stop = () => { if (!killing && child?.pid) killing = killTree(child); };
    const onAbort = () => { stopped = true; stop(); };
    const timer = setTimeout(() => { timedOut = true; stop(); }, timeoutSec * 1000);
    if (signal?.aborted) { stopped = true; finish({code: null}); return; }
    signal?.addEventListener('abort', onAbort, {once: true});
    child = cp.spawn(cmd.exe, cmd.args, {cwd, windowsHide: true, shell: false});
    child.stdout.on('data', d => out.push(d));
    child.stderr.on('data', d => err.push(d));
    child.once('error', e => finish({failed: e.message}));
    child.once('close', code => { Promise.resolve(killing).then(() => finish({code})); });
  });
}

const FRAME = /^(\s*(?:出错|Error in)\s+(?:==>\s*)?)([^\s>(]+)((?:>[^\s(]+)?)(\s*\((?:第\s*\d+\s*行|line\s*\d+)\).*)$/;
const OURS = name => name === 'run' || (/^los_/.test(name) && name !== 'los_student');

/** 语法错没有堆栈，行号写在话里。 */
function syntaxLine(text) {
  const m = /(?:文件|File):[^\n]*?los_student\.m\s+(?:行|Line):\s*(\d+)/.exec(text)
    || /(?:parse|syntax) error near line (\d+)/i.exec(text);
  return m ? Number(m[1]) : 0;
}

/** 和 desk-record 对命令行原话的处理一样：换行符、行尾空白、换页符。 */
const cleanOutput = s => String(s).replace(/\r\n?/g, '\n').replace(/[ \t]+$/gm, '').replace(/\f/g, '');

/**
 * 整理成和 `matlab -batch <脚本名>` 一样的 stderr，页面读它开段、标行（desk-core.parseStack）。
 * - 脚本在 los_student.m、函数拆成了单独的文件：改回 `<脚本名>`、`<脚本名>>函数名`，就是学生在 MATLAB 里看到的名字；
 * - 驱动自己的几层（run、los_*）去掉，它们下面跟着的源码行一起去掉；
 * - 工具箱的层（ode45 等）留着，那是原话。
 * Octave 没有 getReport，按 stack 排同样的格式；报错的话本身是 Octave 的原文。
 */
function formatError({error, errorText, frames}, {script, functions = []}) {
  if (!error) return '';
  const fns = new Set(functions), rename = name => (name === 'los_student' ? script : fns.has(name) ? `${script}>${name}` : name);
  const scrub = s => String(s).split('los_student.m').join(`${script}.m`).split('los_student').join(script);
  let lines;
  if (errorText) {
    lines = [];
    let dropping = false;
    for (const line of String(errorText).replace(/\r\n?/g, '\n').split('\n')) {
      const m = FRAME.exec(line);
      if (m) {
        dropping = OURS(m[2]);
        if (!dropping) lines.push(`${m[1]}${m[3] ? (m[2] === 'los_student' ? script : m[2]) + m[3] : rename(m[2])}${m[4]}`);
      } else if (dropping) { if (!line.trim()) dropping = false; }
      else lines.push(scrub(line));
    }
  } else {
    lines = [scrub(error), ''];
    // 语法错时 Octave 的 stack 是它解析文件那一路（which 之类），和作答无关。
    if (!syntaxLine(error)) frames.filter(f => !OURS(f.name) && f.line > 0).forEach(f => lines.push(`Error in ${rename(f.name)} (line ${f.line})`));
  }
  let text = lines.join('\n').replace(/\s+$/, '');
  if (!lines.some(l => FRAME.test(l))) {
    const at = syntaxLine(errorText || error);
    if (at) text += `\n\n${/[一-鿿]/.test(text) ? `出错 ${script} (第 ${at} 行)` : `Error in ${script} (line ${at})`}`;
  }
  return text;
}

/**
 * 跑一份。返回 {report, submission, stdout, term:{stdout,stderr}, exit, ms, stopped, timedOut}。
 * stopped 时 report 是 null：用户自己停的，没有结论，不算错。
 * script 是作答脚本在页面上的名字（老师原件的脚本名），用来整理报错；不给就按「作答」说。
 */
async function runCode(spec, source, {runtime = 'octave', timeoutSec, signal, script} = {}) {
  if (!RUNTIMES[runtime]) throw Error(`不认识的解释器：${runtime}`);
  const problems = checkSpec(spec);
  if (problems.length) throw Error(`规格有问题：\n${problems.join('\n')}`);
  const {fs, path, os} = node();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'los-calc-'));
  try {
    Object.entries(buildFiles(spec, source, highlight, {runtime})).forEach(([name, text]) => fs.writeFileSync(path.join(dir, name), text));
    const t0 = Date.now();
    const r = await runProcess(runtime, dir, timeoutSec || spec.timeoutSec || RUNTIMES[runtime].timeoutSec, signal);
    const ms = Date.now() - t0;
    const outFile = path.join(dir, OUT);
    const text = fs.existsSync(outFile) ? fs.readFileSync(outFile, 'utf8') : '';
    let sub;
    try { sub = parseResult(text, source, highlight, runtime); }
    catch (error) { sub = parseResult('', source, highlight, runtime); sub.error = `读不回结果：${error.message}`; }
    sub.timedOut = r.timedOut;
    if (r.failed) sub.error = `起不来 ${RUNTIMES[runtime].exe}：${r.failed}`;
    else if (!r.timedOut && !r.stopped && !sub.finished && !sub.error) sub.error = (r.stderr || r.stdout || '程序中途退出').trim().slice(0, 300);
    // 报错里的临时目录对作答人没有意义。
    const named = script ? `${script}.m` : '作答';
    const clean = s => String(s).split(dir + path.sep).join('').split(dir).join('').replace(/los_student\.m/g, named);
    const stderr = formatError(sub, {script: script || '作答', functions: splitSource(source, highlight).functions});
    sub.error = clean(sub.error);
    Object.keys(sub.callErrors).forEach(k => { sub.callErrors[k] = clean(sub.callErrors[k]); });
    const term = {stdout: cleanOutput(r.stdout).slice(-TERM_CHARS), stderr: stderr ? clean(stderr) : cleanOutput(clean(r.stderr)).trim().slice(-TERM_CHARS)};
    const failedToStart = !!r.failed;
    return {
      report: r.stopped ? null : judge(spec, sub), submission: sub, stdout: r.stdout.slice(-4000), term,
      exit: sub.error || r.timedOut || !sub.finished ? 1 : 0, ms, stopped: !!r.stopped, timedOut: !!r.timedOut, failedToStart,
    };
  } finally {
    // 刚杀掉的进程可能还占着文件；留一个临时目录不要紧，别让清理的错盖住结果。
    try { fs.rmSync(dir, {recursive: true, force: true, maxRetries: 3, retryDelay: 100}); } catch { /* 系统临时目录，下次清 */ }
  }
}

// 能操作整台电脑的调用。规格和初始代码是磁盘上的文件，写文件的人也能往里放这些：加载时拒绝。
// 这挡的是误写和低级问题，不是沙盒：字符串拼函数名之类绕得过去。学生自己写的代码不查，那是他自己按的运行。
const DANGER = new Set(['system', 'dos', 'unix', 'shell_cmd', 'popen', 'popen2', 'pclose', 'perl', 'python', 'pyrun', 'pyrunfile', 'pyenv',
  'loadlibrary', 'calllib', 'mex', 'exec', 'fork', 'java', 'javaMethod', 'javaObject', 'actxserver', 'winopen', 'eval', 'evalc', 'evalin', 'assignin', 'builtin']);
const scanDanger = source => usedIdentifiers(source, highlight).filter(name => DANGER.has(name));

/**
 * 查题组的代码配置（<页面名>.code.json）。返回问题清单，空数组表示能用。构建时查一遍，工作台加载时再查一遍。
 * {v, id, script, runtime, spec, segments:[{id,label}], starts:{起点:{段:文字}}, questions:[{id,start,segs,tabs}]}
 */
function checkConf(conf) {
  const problems = [];
  if (!conf || typeof conf !== 'object') return ['不是一份配置'];
  if (conf.v !== 1) problems.push(`版本 ${conf.v} 不认识`);
  // 全组的 runtime、spec 和每问的二选一：每问都写了，全组的可以不写。
  const qs = Array.isArray(conf.questions) ? conf.questions : [];
  const everyQ = key => qs.length > 0 && qs.every(q => q[key]);
  if (!RUNTIMES[conf.runtime] && !everyQ('runtime')) problems.push(`runtime 要写 ${Object.keys(RUNTIMES).join(' 或 ')}（题组自己定，没有默认值）`);
  qs.forEach(q => { if (q.runtime && !RUNTIMES[q.runtime]) problems.push(`第 ${q.id} 问的 runtime 不认识：${q.runtime}`); });
  if (!/^[A-Za-z]\w*$/.test(conf.script || '')) problems.push('script 不是合法脚本名');
  if (!Array.isArray(conf.segments) || !conf.segments.length) problems.push('没有段表');
  if (!Array.isArray(conf.questions) || !conf.questions.length) problems.push('没有写码题');
  const specs = [];
  if (conf.spec || !everyQ('spec')) specs.push(['spec', conf.spec || {}]);
  qs.forEach(q => { if (q.spec) specs.push([`第 ${q.id} 问的 spec`, q.spec]); });
  specs.forEach(([where, spec]) => {
    problems.push(...checkSpec(spec).map(p => `${where}：${p}`));
    (spec.calls || []).forEach(c => { const bad = scanDanger(String(c.call || '')); if (bad.length) problems.push(`${where}.calls ${c.id} 调用了 ${bad.join('、')}`); });
  });
  for (const [id, texts] of Object.entries(conf.starts || {})) {
    for (const [seg, text] of Object.entries(texts || {})) {
      if (typeof text !== 'string') { problems.push(`starts.${id}.${seg} 不是文字`); continue; }
      const bad = scanDanger(text);
      if (bad.length) problems.push(`起点 ${id} 的「${seg}」段调用了 ${bad.join('、')}`);
    }
  }
  (conf.questions || []).forEach(q => { if (!conf.starts?.[q.start]) problems.push(`第 ${q.id} 问的起点 ${q.start} 没定义`); });
  return problems;
}

module.exports = {RUNTIMES, runCode, killTree, formatError, scanDanger, checkConf};
