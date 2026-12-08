/*
 * 把一份规格和一段作答代码变成 Octave / MATLAB 都能跑的一组 .m，再把结果读回来。
 * 2026-11-04 从 060112 内核挪到工作台（code-runner.js 用它起进程），内核的工具直接引这一份。
 *
 * .m 这边不判题，只把要查的变量吐成一行行 JSON，判题全在 code-judge.js。
 * 配置不放进工作区变量：老师的脚本开头常写 clear all，放进去就没了，所以都直接写死在生成的代码里；
 * 跑完要用的错误变量同样可能被清，用之前补回来。
 * highlight 是 l-os-code/core/matlab.js 的扫描器，由调用方传进来。
 */
(function (root) {
  'use strict';

  const OUT = 'los_result.jsonl';
  const lit = s => `'${String(s).replace(/'/g, "''")}'`;
  const cellOf = names => `{${names.map(lit).join(', ')}}`;

  function matrix(v) {
    if (!Array.isArray(v)) return String(v);
    return `[${v.map(x => (Array.isArray(x) ? x.join(' ') : x)).join(Array.isArray(v[0]) ? '; ' : ' ')}]`;
  }

  /** 代码里真的用到的标识符：注释和字符串不算，结构体字段 s.sum 也不算。 */
  function usedIdentifiers(source, highlight) {
    const used = new Set();
    highlight(source).forEach(line => line.tokens.forEach(t => {
      if (t.t !== 'text') return;
      for (const m of t.v.matchAll(/(?<![\w.])[A-Za-z_]\w*/g)) used.add(m[0]);
    }));
    return [...used];
  }

  /**
   * 拆开作答：脚本段留在 los_student.m，每个函数单独一个文件。
   * Octave 不认脚本末尾的局部函数，局部函数在 MATLAB 里又不能从外面调，拆开后两边行为一样。
   * 拆开处留空行、函数文件前面补空行，报错的行号还是作答人看到的行号。
   */
  function splitSource(source, highlight) {
    const lines = highlight(source);
    const text = String(source).replace(/\r\n?/g, '\n').split('\n');
    const starts = [];
    lines.forEach((line, i) => {
      const first = line.tokens.find(t => t.v.trim() && t.t !== 'com');
      if (first && first.t === 'kw' && first.v === 'function') {
        const def = line.tokens.find(t => t.t === 'def');
        if (def) starts.push({ line: i, name: def.v });
      }
    });
    const files = {}, cut = starts.length ? starts[0].line : text.length;
    const hasScript = lines.slice(0, cut).some(l => l.tokens.some(t => t.t !== 'com' && t.t !== 'sec' && t.v.trim()));
    starts.forEach((s, i) => {
      const end = i + 1 < starts.length ? starts[i + 1].line : text.length;
      files[`${s.name}.m`] = '\n'.repeat(s.line) + text.slice(s.line, end).join('\n') + '\n';
    });
    if (hasScript) files['los_student.m'] = text.slice(0, cut).join('\n') + '\n';
    return { files, hasScript, functions: starts.map(s => s.name) };
  }

  const PACK = `function p = los_pack(v)
  p = struct('class', class(v), 'size', size(v));
  if (isnumeric(v) && isreal(v)) || islogical(v)
    p.class = 'number';
    p.value = double(v(:)');
  end
end
`;

  /**
   * 生成全部文件。入口是 los_driver.m。
   * MATLAB 下没有函数调用题时不拆，局部函数留在脚本里：拆成文件就丢了局部函数的最高优先级，
   * 和工具箱撞名时会调错（2026-11-04 老师 NaftaTanks.m 的 bernoulli 进了 @sym/bernoulli.m）。
   * Octave 不认脚本末尾的局部函数，有 calls 时要从外面调，这两种还是拆。
   */
  function buildFiles(spec, source, highlight, { runtime } = {}) {
    const split = splitSource(source, highlight);
    const keepLocal = runtime === 'matlab' && !(spec.calls || []).length && split.hasScript;
    const { hasScript } = split;
    const files = keepLocal ? { 'los_student.m': `${String(source).replace(/\r\n?/g, '\n').replace(/\n+$/, '')}\n` } : split.files;
    const given = Object.entries(spec.given || {}).map(([k, v]) => `  ${k} = ${matrix(v)};`).join('\n');
    // watch：工作区要显示、但不判的变量，只读回来。
    const names = (spec.outputs || []).map(o => o.name).concat(spec.watch || []);
    files['los_pack.m'] = PACK;
    files['los_emit.m'] = `function los_emit(r)
  fid = fopen(${lit(OUT)}, 'a', 'n', 'UTF-8');
  fprintf(fid, '%s\\n', jsonencode(r));
  fclose(fid);
end
`;
    // 报错详情：MATLAB 的 getReport 是命令行上那段原话（含堆栈和源码行），Octave 没有它，只有 stack。code-runner.js 再整理成页面读的样子。
    files['los_detail.m'] = `function d = los_detail(e)
  d = struct('text', '');
  try
    d.text = getReport(e, 'extended', 'hyperlinks', 'off');
  catch
  end
  s = e.stack;
  frames = cell(1, numel(s));
  for i = 1:numel(s)
    frames{i} = struct('name', s(i).name, 'line', s(i).line);
  end
  d.frames = frames;
end
`;
    files['los_capture.m'] = `function los_capture(err, detail)
  names = ${cellOf(names)};
  r = struct('kind', 'script', 'error', err);
  r.detail = detail;
  vars = struct();
  for i = 1:numel(names)
    if evalin('caller', sprintf('exist(''%s'', ''var'') == 1', names{i}))
      vars.(names{i}) = los_pack(evalin('caller', names{i}));
    end
  end
  r.vars = vars;
  los_emit(r);
end
`;
    files['los_run_script.m'] = `function los_run_script()
${given}
  zz_los_err = '';
  zz_los_detail = struct('text', '', 'frames', {{}});
  try
    run('los_student.m');
  catch zz_los_e
    zz_los_err = zz_los_e.message;
    zz_los_detail = los_detail(zz_los_e);
  end
  if ~exist('zz_los_err', 'var')
    zz_los_err = '';
  end
  if ~exist('zz_los_detail', 'var')
    zz_los_detail = struct('text', '', 'frames', {{}});
  end
  los_capture(zz_los_err, zz_los_detail);
end
`;
    files['los_run_call.m'] = `function los_run_call(zz_los_id, zz_los_stmt, zz_los_names)
  zz_los_r = struct('kind', 'call', 'id', zz_los_id, 'error', '');
  zz_los_v = struct();
  try
    eval([zz_los_stmt ';']);
    for zz_los_i = 1:numel(zz_los_names)
      zz_los_n = zz_los_names{zz_los_i};
      if exist(zz_los_n, 'var') == 1
        zz_los_v.(zz_los_n) = los_pack(eval(zz_los_n));
      end
    end
  catch zz_los_e
    zz_los_r.error = zz_los_e.message;
  end
  zz_los_r.vars = zz_los_v;
  los_emit(zz_los_r);
end
`;
    const steps = [];
    if (hasScript) steps.push('  los_run_script();');
    (spec.calls || []).forEach(c => {
      steps.push(`  los_run_call(${lit(c.id)}, ${lit(c.call)}, ${cellOf(c.outputs.map(o => o.name))});`);
    });
    files['los_driver.m'] = `function los_driver()
  set(0, 'DefaultFigureVisible', 'off');
${steps.join('\n')}
  los_emit(struct('kind', 'done'));
end
`;
    return files;
  }

  const normal = p => {
    if (p.class !== 'number') return { class: p.class, size: p.size };
    // jsonencode 把单个数写成数字、NaN / Inf 写成 null，这里统一成数组。
    const raw = p.value === undefined || p.value === null ? (p.size && p.size[0] * p.size[1] === 0 ? [] : [NaN]) : p.value;
    return { class: 'number', size: p.size, value: (Array.isArray(raw) ? raw : [raw]).map(x => (x === null ? NaN : Number(x))) };
  };

  /** 读回结果文件。没有 done 这一行表示中途崩了或被杀了。 */
  function parseResult(text, source, highlight, runtime) {
    const sub = { runtime, answers: {}, callErrors: {}, error: '', errorText: '', frames: [], used: usedIdentifiers(source, highlight), finished: false };
    String(text).split('\n').filter(Boolean).forEach(line => {
      const r = JSON.parse(line);
      if (r.kind === 'done') { sub.finished = true; return; }
      if (r.kind === 'script') {
        sub.error = r.error || '';
        const d = r.detail || {};
        sub.errorText = String(d.text || '');
        // jsonencode：一个元素的元胞写成对象，空元胞写成 []。
        sub.frames = (Array.isArray(d.frames) ? d.frames : d.frames ? [d.frames] : []).map(f => ({ name: String(f.name || ''), line: Number(f.line) || 0 }));
        Object.entries(r.vars || {}).forEach(([k, p]) => { sub.answers[k] = normal(p); });
      } else if (r.kind === 'call') {
        if (r.error) sub.callErrors[r.id] = r.error;
        Object.entries(r.vars || {}).forEach(([k, p]) => { sub.answers[`${r.id}.${k}`] = normal(p); });
      }
    });
    return sub;
  }

  const api = { OUT, usedIdentifiers, splitSource, buildFiles, parseResult };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.NWDriver = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
