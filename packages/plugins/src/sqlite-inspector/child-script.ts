/**
 * The program `sqlite-inspector` runs in a child process, plus the parent-side
 * checks on the SQL it is handed.
 *
 * Why a child process: `node:sqlite` and Bun's implementation of it are
 * synchronous, so a runaway statement (an unbounded recursive CTE, a huge cross
 * join) would block the agent's event loop and nothing could cancel it. In a
 * child, the run's abort signal and the timeout kill the process tree.
 *
 * Why an authorizer: a read-only handle still lets `ATTACH` read any SQLite
 * file on disk and `VACUUM INTO` write a new one (both verified on Node 26 and
 * Bun 1.4). The authorizer allows only reads, `SELECT`, recursive CTEs, scalar
 * and aggregate functions other than `load_extension`, and a fixed list of
 * read-only pragmas. Everything else is denied when the statement is prepared.
 */

/** Pragmas whose argument names a table or index: reading them changes nothing. */
const ARGUMENT_PRAGMAS = [
  'table_info',
  'table_xinfo',
  'index_list',
  'index_info',
  'index_xinfo',
  'foreign_key_list',
] as const;

/** Pragmas allowed only without an argument: with one, they would write. */
const BARE_PRAGMAS = [
  'user_version',
  'schema_version',
  'application_id',
  'page_count',
  'page_size',
  'freelist_count',
  'encoding',
] as const;

export interface SqliteChildInput {
  mode: 'query' | 'schema';
  file: string;
  sql?: string;
  params?: Array<string | number | null>;
  maxRows: number;
  maxCellChars: number;
  maxBytes: number;
  maxObjects: number;
  maxColumns: number;
}

/**
 * Build the child's `-e` program. The input is embedded as a JSON literal, the
 * same way `migration-rehearsal` passes its SQL, because the shared runner
 * forwards neither stdin nor extra environment variables.
 */
export function buildChildScript(input: SqliteChildInput): string {
  return `'use strict';
const {DatabaseSync,constants:C}=require('node:sqlite');
const I=${JSON.stringify(input)};
const ARG=new Set(${JSON.stringify(ARGUMENT_PRAGMAS)});
const BARE=new Set(${JSON.stringify(BARE_PRAGMAS)});
const out=(o)=>process.stdout.write(JSON.stringify(o)+'\\n');
let db;
try {
  // A read-only connection to a WAL database creates -wal and -shm files it
  // cannot remove again. Without a -wal file every change is checkpointed into
  // the main file, so open it immutable: no locks, no side files. With one, a
  // writer may be live and the side files already exist, so open it normally.
  const live=require('node:fs').existsSync(I.file+'-wal');
  const target=live?I.file:require('node:url').pathToFileURL(I.file).href+'?immutable=1';
  db=new DatabaseSync(target,{readOnly:true,allowExtension:false});
  if(typeof db.setAuthorizer!=='function') throw new Error('this runtime has no DatabaseSync.setAuthorizer, which sqlite-inspector needs to keep queries read-only; update Node or Bun');
  // The file is untrusted project content: do not run functions its schema
  // (views, triggers, defaults) names, and refuse schema-corrupting writes.
  if(typeof db.enableDefensive==='function') db.enableDefensive(true);
  db.exec('PRAGMA trusted_schema=OFF');
  db.setAuthorizer((code,a1,a2)=>{
    if(code===C.SQLITE_SELECT||code===C.SQLITE_READ||code===C.SQLITE_RECURSIVE) return C.SQLITE_OK;
    if(code===C.SQLITE_FUNCTION) return String(a2).toLowerCase()==='load_extension'?C.SQLITE_DENY:C.SQLITE_OK;
    if(code===C.SQLITE_PRAGMA){
      const name=String(a1).toLowerCase();
      if(ARG.has(name)) return C.SQLITE_OK;
      if(BARE.has(name)&&a2==null) return C.SQLITE_OK;
    }
    return C.SQLITE_DENY;
  });
  const cell=(v)=>{
    if(typeof v==='bigint') return v>=BigInt(Number.MIN_SAFE_INTEGER)&&v<=BigInt(Number.MAX_SAFE_INTEGER)?Number(v):v.toString();
    if(v instanceof Uint8Array) return {blobBytes:v.length,hexPrefix:Buffer.from(v.subarray(0,32)).toString('hex')};
    if(typeof v==='string'&&v.length>I.maxCellChars) return v.slice(0,I.maxCellChars)+'...['+(v.length-I.maxCellChars)+' more chars]';
    return v;
  };
  if(I.mode==='query'){
    const st=db.prepare(I.sql);
    st.setReadBigInts(true);
    const columns=st.columns().map((c)=>c.name);
    const rows=[]; let bytes=0; let truncatedBy=null;
    for(const raw of st.iterate(...I.params)){
      if(rows.length>=I.maxRows){truncatedBy='maxRows';break;}
      const row={}; for(const k of Object.keys(raw)) row[k]=cell(raw[k]);
      const size=JSON.stringify(row).length;
      if(bytes+size>I.maxBytes){truncatedBy='maxBytes';break;}
      bytes+=size; rows.push(row);
    }
    out({ok:true,columns,rows,rowCount:rows.length,truncated:truncatedBy!==null,truncatedBy});
  } else {
    const list=db.prepare("SELECT type,name,tbl_name,sql FROM sqlite_master WHERE type IN ('table','view','index','trigger') AND name NOT LIKE 'sqlite_%' ORDER BY type,name").all();
    const objects=list.slice(0,I.maxObjects);
    const sqlText=(s)=>typeof s==='string'&&s.length>I.maxCellChars?s.slice(0,I.maxCellChars)+'...':s;
    const tables=[]; let bytes=0; let truncated=list.length>objects.length;
    for(const o of objects){
      if(o.type!=='table'&&o.type!=='view') continue;
      const allColumns=db.prepare('SELECT name,type,"notnull",dflt_value,pk,hidden FROM pragma_table_xinfo(?)').all(o.name);
      const columns=allColumns.slice(0,I.maxColumns)
        .map((c)=>({name:cell(c.name),type:cell(c.type),notNull:c.notnull===1,default:cell(c.dflt_value),primaryKey:c.pk,hidden:c.hidden!==0}));
      const entry={type:o.type,name:o.name,columns,sql:sqlText(o.sql)};
      if(allColumns.length>columns.length){entry.columnCount=allColumns.length;truncated=true;}
      if(o.type==='table'){
        entry.indexes=db.prepare('SELECT name,"unique",origin,partial FROM pragma_index_list(?)').all(o.name)
          .map((i)=>({name:i.name,unique:i.unique===1,origin:i.origin,partial:i.partial===1}));
        entry.foreignKeys=db.prepare('SELECT "table","from","to",on_update,on_delete FROM pragma_foreign_key_list(?)').all(o.name)
          .map((f)=>({table:f.table,from:f.from,to:f.to,onUpdate:f.on_update,onDelete:f.on_delete}));
      }
      const size=JSON.stringify(entry).length;
      if(bytes+size>I.maxBytes){truncated=true;break;}
      bytes+=size; tables.push(entry);
    }
    const others=[];
    for(const o of objects){
      if(o.type!=='index'&&o.type!=='trigger') continue;
      const entry={type:o.type,name:o.name,table:o.tbl_name,sql:sqlText(o.sql)};
      const size=JSON.stringify(entry).length;
      if(bytes+size>I.maxBytes){truncated=true;break;}
      bytes+=size; others.push(entry);
    }
    out({ok:true,tables,others,objectCount:list.length,truncated});
  }
} catch (e) {
  out({ok:false,error:String(e&&e.message||e)});
} finally {
  try{db&&db.close();}catch{}
}
`;
}

/**
 * Return why `sql` is not exactly one statement, or `null` when it is.
 *
 * Both runtimes prepare only the first statement and silently ignore the rest,
 * so `SELECT 1; SELECT 2` would report one result as if it were the whole
 * input. Strings, quoted identifiers and comments are skipped; a `;` may only be
 * followed by whitespace and comments.
 */
export function singleStatementProblem(sql: string): string | null {
  let i = 0;
  let sawTerminator = false;
  const n = sql.length;
  while (i < n) {
    const ch = sql[i]!;
    const next = sql[i + 1];
    if (ch === '-' && next === '-') {
      const end = sql.indexOf('\n', i + 2);
      i = end === -1 ? n : end + 1;
      continue;
    }
    if (ch === '/' && next === '*') {
      const end = sql.indexOf('*/', i + 2);
      if (end === -1) return 'unterminated /* comment';
      i = end + 2;
      continue;
    }
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (sawTerminator) return 'only one SQL statement is allowed';
    if (ch === ';') {
      sawTerminator = true;
      i++;
      continue;
    }
    const close = ch === "'" ? "'" : ch === '"' ? '"' : ch === '`' ? '`' : ch === '[' ? ']' : null;
    if (close) {
      let j = i + 1;
      for (;;) {
        const at = sql.indexOf(close, j);
        if (at === -1) return 'unterminated quoted text';
        // A doubled quote inside a string or identifier is an escaped quote.
        if (close !== ']' && sql[at + 1] === close) {
          j = at + 2;
          continue;
        }
        i = at + 1;
        break;
      }
      continue;
    }
    i++;
  }
  return null;
}
