// Tool-aware one-line input summary — the single source of truth shared by the
// WebUI chat bubbles and the HQ dashboard chat-history sidebar.
//
// The whole point: 8 parallel `read` calls should NOT look identical, and a
// TodoWrite with 8 todos shouldn't dump 800 chars of JSON when "8 todos · 3
// done" tells the whole story.
//
// PURE DATA + PURE FUNCTION — no node imports — so it is safe to import from the
// browser (WebUI). The HQ dashboard is a served template-literal string that
// cannot `import` at runtime, so it embeds `SUMMARIZE_TOOL_INPUT_BROWSER_SRC`
// (an authored-once browser-JS transcription of the same logic) instead of a
// second hand-rolled copy. A test (`tool-summary.parity`) runs both against one
// fixture table to guarantee they never drift.
//
// Cases that earn a custom branch:
//   - TodoWrite          -> "8 todos · 3 done · 2 in-progress"
//   - batch/parallel     -> "N sub-tools · read, grep +2"
//   - patch (unified diff) -> "patch · 3 files"
//   - edit / str_replace -> "edit foo.ts (3 → 5 lines)"
//   - write / create     -> "write foo.ts · 12 lines"
//   - bash / shell / exec -> "$ <command snippet>"
//   - fetch / http / web -> "GET https://…"
//   - grep / search      -> "grep <pattern> in <scope>"
//   - glob / find        -> "glob <pattern>"
//   - tree               -> "tree path (depth N)"
//   - diff               -> "diff a..b" / "diff N files"
//   - replace            -> "replace <pattern> in <scope>"
//   - read               -> "read path (N…M)"
//   - fallback           -> first non-empty head field, else compact JSON.

/** Head-field lookup order for the generic fallback. */
export const FALLBACK_HEAD_FIELDS = [
  'path',
  'file_path',
  'pattern',
  'symbol',
  'command',
  'cmd',
  'url',
  'query',
  'description',
  'content',
] as const;

export {
  TOOLFLOW_LABEL,
  toolDisplayName,
  toolFlowInput,
  toolFlowMetrics,
  toolFlowMetricsLabel,
  toolFlowReductionPercent,
} from './toolflow-presentation.js';

function clip(s: string, n: number): string {
  if (s.length <= n) return s;
  // Never end on the high half of a surrogate pair: a lone half renders as U+FFFD. Keep this in
  // lockstep with `__clip` in SUMMARIZE_TOOL_INPUT_BROWSER_SRC (the parity test enforces it).
  let end = n - 1;
  const last = s.charCodeAt(end - 1);
  if (end > 0 && last >= 0xd800 && last <= 0xdbff) end -= 1;
  return `${s.slice(0, end)}…`;
}

function pickPath(obj: Record<string, unknown>): string {
  const p = obj.file_path ?? obj.path ?? obj.filepath;
  return typeof p === 'string' ? p : '';
}

function safeJson(v: unknown): string {
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
}

/**
 * Normalize the two shapes callers hold: WebUI passes a parsed object; HQ holds
 * a JSON *string*. A string that parses to an object is treated as that object;
 * a string that does not parse is returned clipped as-is.
 */
function coerceInput(input: unknown): { obj: Record<string, unknown> | null; raw: unknown } {
  if (typeof input === 'string') {
    const s = input.trim();
    if (s.startsWith('{') || s.startsWith('[')) {
      try {
        const parsed = JSON.parse(s);
        if (parsed && typeof parsed === 'object')
          return { obj: parsed as Record<string, unknown>, raw: parsed };
      } catch {
        // fall through — non-JSON string
      }
    }
    return { obj: null, raw: input };
  }
  if (input && typeof input === 'object')
    return { obj: input as Record<string, unknown>, raw: input };
  return { obj: null, raw: input };
}

/**
 * One-line, tool-aware summary of a tool call's input.
 *
 * @param toolName canonical or aliased tool name (case-insensitive).
 * @param input    the tool input — a parsed object OR a JSON string.
 */
export function summarizeToolInput(toolName: string | undefined, input: unknown): string {
  if (input === null || input === undefined || input === '') return '';
  const { obj, raw } = coerceInput(input);
  if (!obj) return clip(String(raw), 120);

  const name = (toolName ?? '').toLowerCase();

  if (name === 'tool_use' && obj.tool === 'tool_script')
    return summarizeToolInput('tool_script', obj.input);
  if (name === 'tool_script') {
    const lines =
      typeof obj.script === 'string' && obj.script.trim()
        ? obj.script.trim().split(/\r?\n/).length
        : 0;
    const purpose =
      typeof obj.description === 'string' && obj.description.trim()
        ? `${clip(obj.description.trim(), 80)} · `
        : '';
    return `ToolFlow · ${purpose}${lines} script line${lines === 1 ? '' : 's'}${typeof obj.max_calls === 'number' ? ` · max ${obj.max_calls} calls` : ''}`;
  }

  // ---- TodoWrite ----------------------------------------------------
  if (/^todo(_?write)?$|^todos$/.test(name) || Array.isArray(obj.todos)) {
    const todos = (obj.todos ?? []) as Array<{ status?: string | undefined }>;
    if (Array.isArray(todos)) {
      const done = todos.filter((t) => t?.status === 'completed').length;
      const wip = todos.filter((t) => t?.status === 'in_progress').length;
      const parts = [`${todos.length} todo${todos.length === 1 ? '' : 's'}`];
      if (done > 0) parts.push(`${done} done`);
      if (wip > 0) parts.push(`${wip} in-progress`);
      return parts.join(' · ');
    }
  }

  // ---- batch_tool_use / parallel_tool_use ---------------------------
  if (/batch|parallel/.test(name) || Array.isArray(obj.tool_uses) || Array.isArray(obj.calls)) {
    const list = (obj.tool_uses ?? obj.calls ?? obj.batch) as unknown[];
    if (Array.isArray(list)) {
      const subNames = new Set<string>();
      for (const item of list) {
        if (item && typeof item === 'object' && 'name' in item) {
          subNames.add(String((item as { name: unknown }).name));
        } else if (item && typeof item === 'object' && 'tool' in item) {
          subNames.add(String((item as { tool: unknown }).tool));
        }
      }
      const preview = [...subNames].slice(0, 3).join(', ');
      const more = subNames.size > 3 ? ` +${subNames.size - 3}` : '';
      return `${list.length} sub-tool${list.length === 1 ? '' : 's'}${preview ? ` · ${preview}${more}` : ''}`;
    }
  }

  // ---- patch (unified diff body) ------------------------------------
  // The real patch tool takes a `patch` string that can touch many files —
  // it must not render as a single-file edit. A patch-named call WITHOUT a
  // `patch` body (old/new-shaped alias input) still falls to the edit branch.
  if (name === 'patch' && typeof obj.patch === 'string' && obj.patch) {
    const fileCount = (obj.patch.match(/^\+\+\+ /gm) ?? []).length;
    if (fileCount > 0) return `patch · ${fileCount} file${fileCount === 1 ? '' : 's'}`;
    return `patch · ${obj.patch.split('\n').length} lines`;
  }

  // ---- edit / str_replace / patch -----------------------------------
  if (/^(edit|str_replace|edit_file|patch)$/.test(name)) {
    const fp = pickPath(obj);
    const oldS = typeof obj.old_string === 'string' ? obj.old_string : '';
    const newS = typeof obj.new_string === 'string' ? obj.new_string : '';
    const oldLines = oldS ? oldS.split('\n').length : 0;
    const newLines = newS ? newS.split('\n').length : 0;
    return `edit ${fp || '(file)'}${oldLines || newLines ? ` (${oldLines} → ${newLines} lines)` : ''}`;
  }

  // ---- write / create -----------------------------------------------
  if (/^(write|write_file|create_file|new_file)$/.test(name)) {
    const fp = pickPath(obj);
    const c = typeof obj.content === 'string' ? obj.content : '';
    const lines = c ? c.split('\n').length : 0;
    return `write ${fp || '(file)'}${lines ? ` · ${lines} lines` : ''}`;
  }

  // ---- bash / shell / exec / run ------------------------------------
  if (/^(bash|shell|sh|exec|run|run_command|run_shell|command)$/.test(name)) {
    const cmd = (obj.command ?? obj.cmd ?? obj.script) as string | undefined;
    if (typeof cmd === 'string') return `$ ${clip(cmd, 110)}`;
  }

  // ---- fetch / http / web -------------------------------------------
  if (/^(fetch|http|web|web_fetch|web_search|webfetch|curl|request)$/.test(name)) {
    const url = obj.url as string | undefined;
    if (typeof url === 'string') {
      const method = (obj.method as string | undefined) ?? 'GET';
      return `${method.toUpperCase()} ${clip(url, 100)}`;
    }
  }

  // ---- grep / search ------------------------------------------------
  if (/^(grep|search|ripgrep|rg)$/.test(name)) {
    const pattern = obj.pattern as string | undefined;
    const scope = (obj.path ?? obj.glob ?? obj.type) as string | undefined;
    if (typeof pattern === 'string') {
      return scope ? `grep ${clip(pattern, 60)} in ${scope}` : `grep ${clip(pattern, 100)}`;
    }
  }

  // ---- glob / find --------------------------------------------------
  if (/^(glob|find)$/.test(name)) {
    const p = (obj.pattern ?? obj.glob) as string | undefined;
    if (typeof p === 'string') return `glob ${clip(p, 80)}`;
  }

  // ---- tree ---------------------------------------------------------
  if (/^tree$/.test(name)) {
    const p = typeof obj.path === 'string' ? obj.path : '';
    const d = typeof obj.depth === 'number' ? obj.depth : null;
    return `tree ${p || '.'}${d !== null ? ` (depth ${d})` : ''}`;
  }

  // ---- diff ---------------------------------------------------------
  if (/^diff$/.test(name)) {
    const a = typeof obj.a === 'string' ? obj.a : '';
    const b = typeof obj.b === 'string' ? obj.b : '';
    if (a || b) return `diff ${a && b ? `${a}..${b}` : a || b}`;
    const fl: string[] = [];
    if (Array.isArray(obj.files)) {
      for (const f of obj.files) if (typeof f === 'string') fl.push(f);
    } else if (typeof obj.files === 'string') {
      for (const part of obj.files.split(',')) {
        const t = part.trim();
        if (t) fl.push(t);
      }
    }
    if (fl.length === 1) return `diff ${clip(String(fl[0]), 80)}`;
    if (fl.length > 1) return `diff ${fl.length} files`;
  }

  // ---- replace (bulk regex replace) ---------------------------------
  if (/^replace$/.test(name)) {
    const pattern = typeof obj.pattern === 'string' ? obj.pattern : '';
    if (pattern) {
      let scope = '';
      if (typeof obj.files === 'string') {
        const parts = obj.files
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        scope = parts.length > 1 ? `${parts.length} files` : (parts[0] ?? '');
      } else if (Array.isArray(obj.files) && obj.files.length > 0) {
        scope = obj.files.length === 1 ? String(obj.files[0]) : `${obj.files.length} files`;
      }
      return `replace ${clip(pattern, 60)}${scope ? ` in ${clip(scope, 50)}` : ''}`;
    }
  }

  // ---- read with offset/limit --------------------------------------
  if (/^(read|read_file|cat|view)$/.test(name)) {
    const fp = pickPath(obj);
    const offset = obj.offset as number | undefined;
    const limit = obj.limit as number | undefined;
    if (fp && (typeof offset === 'number' || typeof limit === 'number')) {
      const start = offset ?? 0;
      const end = typeof limit === 'number' ? start + limit : '';
      return `read ${fp} (${start}…${end})`;
    }
    if (fp) return `read ${fp}`;
  }

  // ---- design_reference (DESIGN.md & Design DNA synthesis/compare/inspect) --
  if (name === 'design_reference') {
    const act = typeof obj.action === 'string' ? obj.action : 'extract';
    const target =
      typeof obj.url === 'string' && obj.url
        ? clip(obj.url, 60)
        : typeof obj.file === 'string' && obj.file
          ? clip(obj.file, 60)
          : typeof obj.against === 'string' && obj.against
            ? clip(obj.against, 40)
            : '';
    if (act === 'extract') {
      const mp =
        typeof obj.maxPages === 'number' && obj.maxPages > 1
          ? ` · up to ${obj.maxPages} pages`
          : '';
      const vps = Array.isArray(obj.viewports) ? obj.viewports.length : 5;
      return `extract DESIGN.md${target ? ` · ${target}` : ''}${mp} · ${vps} breakpoints`;
    }
    if (act === 'compare') {
      const ref = typeof obj.reference === 'string' && obj.reference ? obj.reference : 'ref';
      return `compare fidelity · ${ref}${target ? ` ↔ ${target}` : ''}`;
    }
    if (act === 'inspect') {
      const surf = typeof obj.surface === 'string' && obj.surface ? ` (${obj.surface})` : '';
      return `inspect rendered quality${target ? ` · ${target}` : ''}${surf}`;
    }
  }

  // ---- design (Design Studio kits, capture, materialize, document) ---
  if (name === 'design') {
    const act = typeof obj.action === 'string' && obj.action ? obj.action : 'list';
    const kit = typeof obj.kit === 'string' && obj.kit ? obj.kit : '';
    const stk = typeof obj.stack === 'string' && obj.stack ? obj.stack : '';
    const out = typeof obj.out === 'string' && obj.out ? obj.out : '';
    if (act === 'materialize') {
      return `materialize${stk ? ` ${stk}` : ''}${out ? ` → ${clip(out, 60)}` : ''}`;
    }
    if (act === 'use') {
      return `use ${kit || '(kit)'}${stk ? ` (${stk})` : ''}`;
    }
    if (act === 'capture') {
      const f =
        typeof obj.files === 'string'
          ? obj.files
          : Array.isArray(obj.files) && typeof obj.files[0] === 'string'
            ? obj.files[0]
            : '';
      return `capture${f ? ` · ${clip(f, 60)}` : ' tokens'}`;
    }
    if (act === 'document') {
      return `document → ${out ? clip(out, 60) : 'DESIGN.md'}`;
    }
    return `design ${act}${kit ? ` · ${kit}` : ''}`;
  }

  // ---- Fallback: first non-empty headline string field --------------
  for (const k of FALLBACK_HEAD_FIELDS) {
    const v = obj[k];
    if (typeof v === 'string' && v.length > 0) {
      return `${k}: ${clip(v, 100)}`;
    }
  }
  // Last resort: compact JSON.
  return clip(safeJson(raw), 120);
}

/**
 * Authored-once browser-JS transcription of `summarizeToolInput`, for surfaces
 * that cannot `import` at runtime (the HQ dashboard is a served template-literal
 * string). This is DELIBERATELY written with string concatenation and single
 * backslashes only: the HQ template literal escapes `\` and `` ` ``/`${` before
 * embedding, so this text must contain NO backticks and NO `${` sequences.
 *
 * Defines one global function: `toolInputSummary(name, rawInput)` where
 * rawInput is a JSON string (HQ's on-wire shape) or null.
 *
 * A parity test asserts this produces identical output to the TS function above.
 */
export const SUMMARIZE_TOOL_INPUT_BROWSER_SRC: string = [
  'function __clip(s,n){ s=String(s==null?"":s); if(s.length<=n) return s; var e=n-1; var c=s.charCodeAt(e-1); if(e>0 && c>=0xD800 && c<=0xDBFF) e--; return s.slice(0,e)+"\\u2026"; }',
  'function toolInputSummary(name, rawInput){',
  '  if(rawInput==null || rawInput==="") return "";',
  '  var obj=null, raw=rawInput;',
  '  if(typeof rawInput==="string"){',
  '    var s=rawInput.trim();',
  '    if(s.charAt(0)==="{" || s.charAt(0)==="["){ try{ var pj=JSON.parse(s); if(pj && typeof pj==="object"){ obj=pj; raw=pj; } }catch(_e){} }',
  '  } else if(rawInput && typeof rawInput==="object"){ obj=rawInput; raw=rawInput; }',
  '  if(!obj) return __clip(String(raw),120);',
  '  var n=String(name==null?"":name).toLowerCase();',
  '  if(n==="tool_use" && obj.tool==="tool_script") return toolInputSummary("tool_script",obj.input);',
  '  if(n==="tool_script"){ var lines=typeof obj.script==="string" && obj.script.trim() ? obj.script.trim().split(/\\r?\\n/).length : 0; var purpose=typeof obj.description==="string" && obj.description.trim() ? __clip(obj.description.trim(),80)+" · " : ""; return "ToolFlow · "+purpose+lines+" script line"+(lines===1 ? "" : "s")+(typeof obj.max_calls==="number" ? " · max "+obj.max_calls+" calls" : ""); }',
  '  if(/^todo(_?write)?$|^todos$/.test(n) || Array.isArray(obj.todos)){',
  '    var todos=obj.todos||[];',
  '    if(Array.isArray(todos)){',
  '      var done=0, wip=0, ti;',
  '      for(ti=0; ti<todos.length; ti++){ var st=todos[ti]&&todos[ti].status; if(st==="completed") done++; else if(st==="in_progress") wip++; }',
  '      var tp=[todos.length+" todo"+(todos.length===1?"":"s")];',
  '      if(done>0) tp.push(done+" done"); if(wip>0) tp.push(wip+" in-progress");',
  '      return tp.join(" \\u00b7 ");',
  '    }',
  '  }',
  '  if(/batch|parallel/.test(n) || Array.isArray(obj.tool_uses) || Array.isArray(obj.calls)){',
  '    var list=obj.tool_uses||obj.calls||obj.batch;',
  '    if(Array.isArray(list)){',
  '      var names=Object.create(null), ord=[], li, it, nm;',
  '      for(li=0; li<list.length; li++){ it=list[li]; if(it && typeof it==="object"){ nm=("name" in it)?it.name:(("tool" in it)?it.tool:null); if(nm!=null){ nm=String(nm); if(!names[nm]){ names[nm]=1; ord.push(nm); } } } }',
  '      var preview=ord.slice(0,3).join(", ");',
  '      var more=ord.length>3 ? " +"+(ord.length-3) : "";',
  '      return list.length+" sub-tool"+(list.length===1?"":"s")+(preview?(" \\u00b7 "+preview+more):"");',
  '    }',
  '  }',
  '  var fp;',
  '  if(n==="patch" && typeof obj.patch==="string" && obj.patch){',
  '    var pfm=obj.patch.match(/^\\+\\+\\+ /gm);',
  '    var pfc=pfm?pfm.length:0;',
  '    if(pfc>0) return "patch \\u00b7 "+pfc+" file"+(pfc===1?"":"s");',
  '    return "patch \\u00b7 "+obj.patch.split("\\n").length+" lines";',
  '  }',
  '  if(/^(edit|str_replace|edit_file|patch)$/.test(n)){',
  '    fp=(obj.file_path!=null?obj.file_path:(obj.path!=null?obj.path:obj.filepath));',
  '    var oldS=typeof obj.old_string==="string"?obj.old_string:"";',
  '    var newS=typeof obj.new_string==="string"?obj.new_string:"";',
  '    var ol=oldS?oldS.split("\\n").length:0, nl=newS?newS.split("\\n").length:0;',
  '    var efp=typeof fp==="string"?fp:"";',
  '    return "edit "+(efp||"(file)")+((ol||nl)?(" ("+ol+" \\u2192 "+nl+" lines)"):"");',
  '  }',
  '  if(/^(write|write_file|create_file|new_file)$/.test(n)){',
  '    fp=(obj.file_path!=null?obj.file_path:(obj.path!=null?obj.path:obj.filepath));',
  '    var wc=typeof obj.content==="string"?obj.content:"";',
  '    var wl=wc?wc.split("\\n").length:0;',
  '    var wfp=typeof fp==="string"?fp:"";',
  '    return "write "+(wfp||"(file)")+(wl?(" \\u00b7 "+wl+" lines"):"");',
  '  }',
  '  if(/^(bash|shell|sh|exec|run|run_command|run_shell|command)$/.test(n)){',
  '    var cmd=(obj.command!=null?obj.command:(obj.cmd!=null?obj.cmd:obj.script));',
  '    if(typeof cmd==="string") return "$ "+__clip(cmd,110);',
  '  }',
  '  if(/^(fetch|http|web|web_fetch|web_search|webfetch|curl|request)$/.test(n)){',
  '    if(typeof obj.url==="string"){ var mth=(typeof obj.method==="string"?obj.method:"GET"); return mth.toUpperCase()+" "+__clip(obj.url,100); }',
  '  }',
  '  if(/^(grep|search|ripgrep|rg)$/.test(n)){',
  '    var pat=obj.pattern, scope=(obj.path!=null?obj.path:(obj.glob!=null?obj.glob:obj.type));',
  '    if(typeof pat==="string"){ return scope ? ("grep "+__clip(pat,60)+" in "+scope) : ("grep "+__clip(pat,100)); }',
  '  }',
  '  if(/^(glob|find)$/.test(n)){',
  '    var gp=(obj.pattern!=null?obj.pattern:obj.glob);',
  '    if(typeof gp==="string") return "glob "+__clip(gp,80);',
  '  }',
  '  if(/^tree$/.test(n)){',
  '    var trp=typeof obj.path==="string"?obj.path:"";',
  '    var trd=typeof obj.depth==="number"?obj.depth:null;',
  '    return "tree "+(trp||".")+(trd!==null?(" (depth "+trd+")"):"");',
  '  }',
  '  if(/^diff$/.test(n)){',
  '    var da=typeof obj.a==="string"?obj.a:"", db=typeof obj.b==="string"?obj.b:"";',
  '    if(da||db) return "diff "+((da&&db)?(da+".."+db):(da||db));',
  '    var dfl=[], dfi, dpi;',
  '    if(Array.isArray(obj.files)){ for(dfi=0; dfi<obj.files.length; dfi++){ if(typeof obj.files[dfi]==="string") dfl.push(obj.files[dfi]); } }',
  '    else if(typeof obj.files==="string"){ var dparts=obj.files.split(","); for(dpi=0; dpi<dparts.length; dpi++){ var dt=dparts[dpi].trim(); if(dt) dfl.push(dt); } }',
  '    if(dfl.length===1) return "diff "+__clip(String(dfl[0]),80);',
  '    if(dfl.length>1) return "diff "+dfl.length+" files";',
  '  }',
  '  if(/^replace$/.test(n)){',
  '    var rpat=typeof obj.pattern==="string"?obj.pattern:"";',
  '    if(rpat){',
  '      var rscope="";',
  '      if(typeof obj.files==="string"){',
  '        var rparts=[], rsi;',
  '        var rraw=obj.files.split(",");',
  '        for(rsi=0; rsi<rraw.length; rsi++){ var rt=rraw[rsi].trim(); if(rt) rparts.push(rt); }',
  '        rscope=rparts.length>1?(rparts.length+" files"):(rparts.length===1?rparts[0]:"");',
  '      } else if(Array.isArray(obj.files) && obj.files.length>0){',
  '        rscope=obj.files.length===1?String(obj.files[0]):(obj.files.length+" files");',
  '      }',
  '      return "replace "+__clip(rpat,60)+(rscope?(" in "+__clip(rscope,50)):"");',
  '    }',
  '  }',
  '  if(/^(read|read_file|cat|view)$/.test(n)){',
  '    fp=(obj.file_path!=null?obj.file_path:(obj.path!=null?obj.path:obj.filepath));',
  '    if(typeof fp==="string" && fp){',
  '      var off=obj.offset, lim=obj.limit;',
  '      if(typeof off==="number" || typeof lim==="number"){ var start=(typeof off==="number"?off:0); var end=(typeof lim==="number"?(start+lim):""); return "read "+fp+" ("+start+"\\u2026"+end+")"; }',
  '      return "read "+fp;',
  '    }',
  '  }',
  '  if(n==="design_reference"){',
  '    var drAct=typeof obj.action==="string"?obj.action:"extract";',
  '    var drTgt=(typeof obj.url==="string"&&obj.url)?__clip(obj.url,60):((typeof obj.file==="string"&&obj.file)?__clip(obj.file,60):((typeof obj.against==="string"&&obj.against)?__clip(obj.against,40):""));',
  '    if(drAct==="extract"){',
  '      var drMp=(typeof obj.maxPages==="number"&&obj.maxPages>1)?(" \\u00b7 up to "+obj.maxPages+" pages"):"";',
  '      var drVps=Array.isArray(obj.viewports)?obj.viewports.length:5;',
  '      return "extract DESIGN.md"+(drTgt?(" \\u00b7 "+drTgt):"")+drMp+" \\u00b7 "+drVps+" breakpoints";',
  '    }',
  '    if(drAct==="compare"){',
  '      var drRef=(typeof obj.reference==="string"&&obj.reference)?obj.reference:"ref";',
  '      return "compare fidelity \\u00b7 "+drRef+(drTgt?(" \\u2194 "+drTgt):"");',
  '    }',
  '    if(drAct==="inspect"){',
  '      var drSurf=(typeof obj.surface==="string"&&obj.surface)?(" ("+obj.surface+")"):"";',
  '      return "inspect rendered quality"+(drTgt?(" \\u00b7 "+drTgt):"")+drSurf;',
  '    }',
  '  }',
  '  if(n==="design"){',
  '    var dAct=(typeof obj.action==="string"&&obj.action)?obj.action:"list";',
  '    var dKit=(typeof obj.kit==="string"&&obj.kit)?obj.kit:"";',
  '    var dStk=(typeof obj.stack==="string"&&obj.stack)?obj.stack:"";',
  '    var dOut=(typeof obj.out==="string"&&obj.out)?obj.out:"";',
  '    if(dAct==="materialize") return "materialize"+(dStk?(" "+dStk):"")+(dOut?(" \\u2192 "+__clip(dOut,60)):"");',
  '    if(dAct==="use") return "use "+(dKit||"(kit)")+(dStk?(" ("+dStk+")"):"");',
  '    if(dAct==="capture"){',
  '      var dFile=typeof obj.files==="string"?obj.files:((Array.isArray(obj.files)&&typeof obj.files[0]==="string")?obj.files[0]:"");',
  '      return "capture"+(dFile?(" \\u00b7 "+__clip(dFile,60)):" tokens");',
  '    }',
  '    if(dAct==="document") return "document \\u2192 "+(dOut?__clip(dOut,60):"DESIGN.md");',
  '    return "design "+dAct+(dKit?(" \\u00b7 "+dKit):"");',
  '  }',
  '  var HEAD=["path","file_path","pattern","symbol","command","cmd","url","query","description","content"], hi;',
  '  for(hi=0; hi<HEAD.length; hi++){ var hv=obj[HEAD[hi]]; if(typeof hv==="string" && hv.length>0){ return HEAD[hi]+": "+__clip(hv,100); } }',
  '  var jsonStr; try{ jsonStr=JSON.stringify(raw); }catch(_e2){ jsonStr=String(raw); }',
  '  return __clip(jsonStr,120);',
  '}',
].join('\n');
