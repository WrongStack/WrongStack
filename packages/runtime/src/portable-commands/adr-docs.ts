import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import type { AgentContext } from '@wrongstack/contracts/types/context';
import type { PermissionPolicy } from '@wrongstack/contracts/types/permission';
import type { Tool } from '@wrongstack/contracts/types/tool';
import type { ArchitectureDecision, ArchitectureDecisionCheck } from '@wrongstack/core/storage';
import { toErrorMessage } from '@wrongstack/core/utils';

/** Where `/adr docs-write` puts the register's Markdown unless told otherwise. */
export const ADR_DOCS_DEFAULT_DIR = 'docs/adr';
/** The generated index: rewritten only while it carries the index marker. */
export const ADR_DOCS_INDEX = 'README.md';

const MARKER = 'wrongstack-adr';
const DECISION_MARKER = /^<!-- wrongstack-adr id=(\S+) -->/;
const INDEX_MARKER = `<!-- ${MARKER} index -->`;

function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}
const NOTE =
  '> Generated from the WrongStack ADR register. Review and change decisions with `/adr` or ' +
  'the Architecture decisions panel: edits to this file are overwritten and never change a ' +
  'decision.';

export type AdrDocsAction = 'create' | 'update' | 'unchanged' | 'blocked';

export interface AdrDocsFile {
  /** Project-relative, with forward slashes. */
  path: string;
  /** The decision the file records; absent for the index. */
  id?: string | undefined;
  action: AdrDocsAction;
  reason?: string | undefined;
}

export interface AdrDocsPlan {
  /** Project-relative directory, forward slashes. */
  dir: string;
  files: AdrDocsFile[];
  /** Generated files for decisions this register does not hold (another machine's, say). */
  unknown: string[];
}

interface PlannedFile extends AdrDocsFile {
  absolute: string;
  content: string;
}

/** Decisions worth a document: everything a person resolved. Pending proposals are not yet decisions. */
export function adrDocsRecords(records: readonly ArchitectureDecision[]): ArchitectureDecision[] {
  return records
    .filter((record) => record.status !== 'proposed')
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
}

/**
 * Lowercase Latin letters that NFKD leaves whole, so the slug would otherwise cut the word at
 * them ("Ørsted" became "rsted"). Everything else is reduced by NFKD and mark stripping.
 */
const LATIN_WITHOUT_DECOMPOSITION: Readonly<Record<string, string>> = {
  ø: 'o',
  đ: 'd',
  ł: 'l',
  ß: 'ss',
  æ: 'ae',
  œ: 'oe',
  þ: 'th',
  ð: 'd',
  ı: 'i',
  ħ: 'h',
  ŧ: 't',
};

/** `adr-<first 8 hex of the id>-<title words>.md`: the id keeps it unique across machines. */
export function adrDocsFileName(record: Pick<ArchitectureDecision, 'id' | 'title'>): string {
  const hex = /[0-9a-f]{8}/i.exec(record.id)?.[0]?.toLowerCase() ?? 'record';
  const slug = record.title
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[øđłßæœþðıħŧ]/g, (letter) => LATIN_WITHOUT_DECOMPOSITION[letter] ?? '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/g, '');
  return `adr-${hex}${slug ? `-${slug}` : ''}.md`;
}

function describeCheck(check: ArchitectureDecisionCheck): string {
  const where = `\`${check.path}\``;
  switch (check.kind) {
    case 'file_exists':
      return `${where} exists`;
    case 'contains_text':
      return `${where} contains \`${check.text}\``;
    case 'excludes_text':
      return `${where} does not contain \`${check.text}\``;
    case 'json_equals':
      return `${where} has \`${check.pointer || '/'}\` = \`${JSON.stringify(check.value)}\``;
  }
}

const cell = (value: string) => value.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
const list = (values: readonly string[]) =>
  values.length ? values.map((value) => `- ${value}`).join('\n') : '_None recorded._';

/** One decision as a reviewable document. Deterministic: rewriting unchanged content is a no-op. */
export function renderAdrDocument(
  record: ArchitectureDecision,
  linkTo: (id: string) => string,
): string {
  const statusLine = record.status[0]!.toUpperCase() + record.status.slice(1);
  // `user:<session id>` names a conversation on one machine: the committed file says `user`.
  const reviewer = (record.resolvedBy ?? '').replace(/^user:.*/, 'user');
  const rows: [string, string][] = [
    ['Status', statusLine],
    ['Decision id', `\`${record.id}\``],
    ['Revision', `r${record.revision}`],
    ['Proposed', `${record.createdAt.slice(0, 10)} by ${record.proposedBy}`],
    ...(record.resolvedBy
      ? ([['Reviewed', `${record.updatedAt.slice(0, 10)} by ${reviewer}`]] as [string, string][])
      : []),
    ...(record.resolutionReason
      ? ([['Review reason', record.resolutionReason]] as [string, string][])
      : []),
    ['Supersedes', record.supersedes ? linkTo(record.supersedes) : '—'],
    ['Superseded by', record.supersededBy ? linkTo(record.supersededBy) : '—'],
  ];
  return [
    `<!-- ${MARKER} id=${record.id} -->`,
    `# ${record.title}`,
    NOTE,
    ['| Field | Value |', '|---|---|', ...rows.map(([k, v]) => `| ${k} | ${cell(v)} |`)].join('\n'),
    `## Context\n\n${record.context}`,
    `## Decision\n\n${record.decision}`,
    `## Alternatives considered\n\n${list(record.alternatives)}`,
    `## Consequences\n\n${list(record.consequences)}`,
    `## Constraints\n\n${list(record.constraints)}`,
    `## Scope\n\n${record.scope.length ? record.scope.map((p) => `- \`${p}\``).join('\n') : '_The whole project._'}`,
    ...(record.revisitWhen.trim() ? [`## Revisit when\n\n${record.revisitWhen}`] : []),
    ...(record.checks?.length
      ? [
          `## Compliance checks\n\n${record.checks.map((check) => `- **${check.id}**: ${describeCheck(check)}`).join('\n')}`,
        ]
      : []),
    `---\n\nContent hash \`${record.contentHash}\``,
  ]
    .join('\n\n')
    .concat('\n');
}

/** One row of the index. */
export interface AdrDocsIndexEntry {
  title: string;
  status: string;
  /** `YYYY-MM-DD`, or empty when a file does not say. */
  date: string;
  file: string;
}

/** The row a generated decision file describes, read back from its header. */
export function adrDocsIndexEntry(file: string, text: string): AdrDocsIndexEntry | undefined {
  const header = text.split(/^## /m, 1)[0] ?? text;
  const title = /^# (.+)$/m.exec(header)?.[1]?.trim();
  if (!title) return undefined;
  const status = /^\| Status \| ([A-Za-z]+) \|/m.exec(header)?.[1]?.toLowerCase() ?? 'unknown';
  // `Proposed` always precedes `Reviewed` in rendered documents, so look for `Reviewed` first
  // instead of alternating in one regex (which would match `Proposed` first every time).
  const date =
    /^\| Reviewed \| (\d{4}-\d{2}-\d{2})/m.exec(header)?.[1] ??
    /^\| Proposed \| (\d{4}-\d{2}-\d{2})/m.exec(header)?.[1] ??
    '';
  return { title, status, date, file };
}

/**
 * The index: every generated decision in the folder with its status, newest first within each
 * status. It lists files written from other registers too, so exports from two machines into one
 * repository agree on it instead of taking turns removing each other's decisions.
 */
export function renderAdrIndex(entries: readonly AdrDocsIndexEntry[]): string {
  const order = ['accepted', 'superseded', 'deprecated', 'rejected'];
  const rank = (status: string) => (order.includes(status) ? order.indexOf(status) : order.length);
  const sorted = [...entries].sort(
    (a, b) =>
      rank(a.status) - rank(b.status) ||
      b.date.localeCompare(a.date) ||
      a.file.localeCompare(b.file),
  );
  return [
    INDEX_MARKER,
    '# Architecture decisions',
    NOTE,
    'Only accepted decisions guide agents. Superseded, deprecated and rejected decisions stay ' +
      'here as the record of what was weighed.',
    sorted.length
      ? [
          '| Decision | Status | Reviewed |',
          '|---|---|---|',
          ...sorted.map(
            (entry) =>
              `| [${cell(entry.title)}](${entry.file}) | ${entry.status} | ${entry.date || '—'} |`,
          ),
        ].join('\n')
      : '_No reviewed decisions yet._',
  ]
    .join('\n\n')
    .concat('\n');
}

async function lstatOrNull(target: string) {
  try {
    return await fs.lstat(target);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

/**
 * The output directory inside the project, refused when it leaves the project, is the project
 * root itself, or reaches its place through a symbolic link or junction.
 */
export async function resolveAdrDocsDir(projectRoot: string, requested: string): Promise<string> {
  const relative = (requested.trim() || ADR_DOCS_DEFAULT_DIR).replace(/\\/g, '/');
  if (path.isAbsolute(relative) || /^[a-z]:/i.test(relative))
    throw new Error('ADR docs directory must be a path inside the project, such as docs/adr.');
  const root = path.resolve(projectRoot);
  const dir = path.resolve(root, relative);
  const fromRoot = path.relative(root, dir);
  if (
    !fromRoot ||
    fromRoot === '..' ||
    fromRoot.startsWith(`..${path.sep}`) ||
    path.isAbsolute(fromRoot)
  )
    throw new Error('ADR docs directory must be a folder inside the project, such as docs/adr.');
  let current = root;
  for (const segment of fromRoot.split(path.sep)) {
    current = path.join(current, segment);
    const stat = await lstatOrNull(current);
    if (!stat) break;
    if (stat.isSymbolicLink())
      throw new Error(`ADR docs directory goes through a link (${segment}); choose a real folder.`);
    if (!stat.isDirectory()) throw new Error(`ADR docs path ${segment} is not a folder.`);
  }
  return dir;
}

const toProjectPath = (root: string, absolute: string) =>
  path.relative(path.resolve(root), absolute).split(path.sep).join('/');

/** What `/adr docs-write` would do, without writing anything. */
export async function planAdrDocs(
  projectRoot: string,
  requestedDir: string,
  register: readonly ArchitectureDecision[],
): Promise<{ plan: AdrDocsPlan; planned: PlannedFile[] }> {
  const dir = await resolveAdrDocsDir(projectRoot, requestedDir);
  const generated = new Map<string, string>();
  const generatedText = new Map<string, string>();
  let indexGenerated = false;
  const names = (await lstatOrNull(dir)) ? await fs.readdir(dir) : [];
  for (const name of names) {
    if (!name.toLowerCase().endsWith('.md')) continue;
    const file = path.join(dir, name);
    const stat = await lstatOrNull(file);
    if (!stat?.isFile()) continue;
    // An editor may save a generated file with a byte-order mark; it would hide
    // the marker and block the file as foreign (F2970).
    const text = stripBom(await fs.readFile(file, 'utf8'));
    const head = text.slice(0, 200);
    const id = DECISION_MARKER.exec(head)?.[1];
    if (id && !generated.has(id)) {
      generated.set(id, name);
      generatedText.set(id, text);
    }
    if (name === ADR_DOCS_INDEX && head.startsWith(INDEX_MARKER)) indexGenerated = true;
  }
  const records = adrDocsRecords(register);
  const known = new Set(register.map((record) => record.id));
  const fileOf = new Map(
    records.map((record) => [record.id, generated.get(record.id) ?? adrDocsFileName(record)]),
  );
  const linkTo = (id: string) => {
    const file = fileOf.get(id);
    return file ? `[${id}](${file})` : `\`${id}\``;
  };
  const taken = new Set<string>();
  const planned: PlannedFile[] = [];
  const plan = async (name: string, content: string, id: string | undefined, ours: boolean) => {
    const absolute = path.join(dir, name);
    const entry: PlannedFile = {
      path: toProjectPath(projectRoot, absolute),
      ...(id ? { id } : {}),
      absolute,
      content,
      action: 'create',
    };
    const stat = await lstatOrNull(absolute);
    if (taken.has(name.toLowerCase())) {
      entry.action = 'blocked';
      entry.reason = 'Another decision already uses this file name.';
    } else if (stat && !stat.isFile()) {
      entry.action = 'blocked';
      entry.reason = 'Something other than a file has this name.';
    } else if (stat && !ours) {
      entry.action = 'blocked';
      entry.reason = 'A file not generated from the register has this name; it is left alone.';
    } else if (stat) {
      const onDisk = stripBom(await fs.readFile(absolute, 'utf8')).replace(/\r\n/g, '\n');
      entry.action = onDisk === content ? 'unchanged' : 'update';
    }
    taken.add(name.toLowerCase());
    planned.push(entry);
  };
  for (const record of records) {
    const name = fileOf.get(record.id)!;
    await plan(
      name,
      renderAdrDocument(record, linkTo),
      record.id,
      generated.get(record.id) === name,
    );
  }
  const exported = new Set(records.map((record) => record.id));
  const indexEntries: AdrDocsIndexEntry[] = [
    ...records.map((record) => ({
      title: record.title,
      status: record.status,
      date: record.updatedAt.slice(0, 10),
      file: fileOf.get(record.id)!,
    })),
    ...[...generated]
      .filter(([id]) => !exported.has(id))
      .flatMap(([id, name]) => adrDocsIndexEntry(name, generatedText.get(id) ?? '') ?? []),
  ];
  await plan(ADR_DOCS_INDEX, renderAdrIndex(indexEntries), undefined, indexGenerated);
  return {
    plan: {
      dir: toProjectPath(projectRoot, dir),
      files: planned.map(({ absolute: _a, content: _c, ...file }) => file),
      unknown: [...generated]
        .filter(([id]) => !known.has(id))
        .map(([, name]) => toProjectPath(projectRoot, path.join(dir, name))),
    },
    planned,
  };
}

/**
 * Writes the planned files. A person runs this command, so running it is the go-ahead; a path
 * the permission policy denies for the write tool is still left alone. Each file is written to a
 * temporary name and renamed into place, and its target is checked again just before.
 */
export async function writeAdrDocs(
  projectRoot: string,
  requestedDir: string,
  register: readonly ArchitectureDecision[],
  guard?: {
    policy?: Pick<PermissionPolicy, 'explain'> | undefined;
    writeTool?: Tool | undefined;
    ctx?: AgentContext | undefined;
  },
): Promise<AdrDocsPlan> {
  const { plan, planned } = await planAdrDocs(projectRoot, requestedDir, register);
  const result: AdrDocsFile[] = [];
  let made = false;
  for (const file of planned) {
    const { absolute, content, ...entry } = file;
    if (entry.action !== 'create' && entry.action !== 'update') {
      result.push(entry);
      continue;
    }
    if (guard?.policy?.explain && guard.writeTool && guard.ctx) {
      const trace = await guard.policy
        .explain(guard.writeTool, { path: absolute, content }, guard.ctx)
        .catch(() => undefined);
      if (trace?.decision.permission === 'deny') {
        result.push({
          ...entry,
          action: 'blocked',
          reason: 'The permission policy denies writing this path.',
        });
        continue;
      }
    }
    if (!made) {
      // The folder is resolved again right before the first write: no link may appear meanwhile.
      await resolveAdrDocsDir(projectRoot, requestedDir);
      await fs.mkdir(path.dirname(absolute), { recursive: true });
      made = true;
    }
    const stat = await lstatOrNull(absolute);
    if (stat && !stat.isFile()) {
      result.push({ ...entry, action: 'blocked', reason: 'The target changed into a non-file.' });
      continue;
    }
    const temporary = `${absolute}.${randomUUID()}.tmp`;
    try {
      await fs.writeFile(temporary, content, { encoding: 'utf8', flag: 'wx' });
      await fs.rename(temporary, absolute);
      result.push(entry);
    } catch (error) {
      await fs.rm(temporary, { force: true }).catch(() => {});
      result.push({
        ...entry,
        action: 'blocked',
        reason: `Could not write it: ${toErrorMessage(error)}`,
      });
    }
  }
  return { ...plan, files: result };
}

/** A terminal summary of a plan or of what was written. */
export function formatAdrDocsPlan(plan: AdrDocsPlan, written: boolean): string {
  const count = (action: AdrDocsAction) => plan.files.filter((f) => f.action === action).length;
  const lines = [
    `${written ? 'Wrote' : 'Would write'} ${plan.dir}/: ${count('create')} new, ${count('update')} updated, ${count('unchanged')} unchanged, ${count('blocked')} left alone.`,
    ...plan.files
      .filter((file) => file.action !== 'unchanged')
      .map(
        (file) =>
          `  ${file.action.padEnd(9)} ${file.path}${file.reason ? ` — ${file.reason}` : ''}`,
      ),
    ...(plan.unknown.length
      ? [
          'Generated files for decisions this register does not hold (kept, not deleted):',
          ...plan.unknown.map((file) => `  ${file}`),
        ]
      : []),
  ];
  if (!written && (count('create') || count('update')))
    lines.push(`Run /adr docs-write ${plan.dir} to write them.`);
  return lines.join('\n');
}
