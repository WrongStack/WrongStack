import * as fs from 'node:fs/promises';
import path from 'node:path';
import type { AgentContext } from '@wrongstack/contracts/types/context';
import type { PermissionPolicy } from '@wrongstack/contracts/types/permission';
import type { Tool } from '@wrongstack/contracts/types/tool';
import {
  type ArchitectureDecisionContent,
  type ArchitectureDecisionStore,
  validateDecisionContent,
} from '@wrongstack/core/storage';
import { toErrorMessage } from '@wrongstack/core/utils';
import { ADR_DOCS_INDEX, resolveAdrDocsDir } from './adr-docs.js';

/** Files read per run and bytes per file: a docs folder, not a dump. */
export const ADR_DOCS_IMPORT_MAX_FILES = 64;
export const ADR_DOCS_IMPORT_MAX_BYTES = 256 * 1024;

/**
 * Field limits for imported text. The decision, its constraints and its revisit trigger go into
 * every model request once accepted, so they stay short; the file keeps the full record.
 */
const CAP = {
  context: 6000,
  decision: 3000,
  alternative: 1500,
  consequence: 600,
  constraint: 400,
  constraints: 8,
  revisitWhen: 1200,
  items: 32,
} as const;

const GENERATED = /^<!-- wrongstack-adr (id=|index)/;

export type AdrDocsImportAction = 'import' | 'imported' | 'skipped' | 'proposed' | 'failed';

export interface AdrDocsImportFile {
  /** Project-relative, forward slashes. */
  path: string;
  action: AdrDocsImportAction;
  reason?: string | undefined;
  title?: string | undefined;
  /** What the file says, e.g. "Accepted (audit predictions confirmed)". Never acted on. */
  documentedStatus?: string | undefined;
  /** The proposal this file became (or already became). */
  id?: string | undefined;
  /** Sections with no matching field; they stay only in the file. */
  dropped: string[];
  /** Fields cut to their limit, each ending with a pointer to the file. */
  truncated: string[];
  /** Characters per field, so a reviewer sees what would reach every request. */
  sizes?: Record<string, number> | undefined;
  proposal?: ArchitectureDecisionContent | undefined;
}

export interface AdrDocsImportPlan {
  dir: string;
  files: AdrDocsImportFile[];
}

interface Section {
  name: string;
  lines: string[];
}

/** `## ` sections of a Markdown document, ignoring headings inside fenced code. */
function sections(text: string): { title: string; head: string[]; sections: Section[] } {
  let fence: string | null = null;
  let title = '';
  const head: string[] = [];
  const found: Section[] = [];
  for (const line of text.split('\n')) {
    const marker = /^\s*(```|~~~)/.exec(line)?.[1];
    if (marker) {
      // An opening fence starts code; only the same marker closes it.
      if (fence === null) fence = marker;
      else if (fence === marker) fence = null;
    }
    const heading = !marker && fence === null ? /^(#{1,2}) (.+?)\s*#*\s*$/.exec(line) : null;
    if (heading) {
      if (heading[1] === '#' && !title) {
        title = heading[2]!.trim();
        continue;
      }
      if (heading[1] === '##') {
        found.push({ name: heading[2]!.trim(), lines: [] });
        continue;
      }
    }
    (found.at(-1)?.lines ?? head).push(line);
  }
  return { title, head, sections: found };
}

const clean = (lines: readonly string[]) =>
  lines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

/**
 * Items of a list section: its bullets; under `###` subsections each bullet is prefixed with the
 * subsection, and a subsection without bullets is one item; with neither, its paragraphs.
 * `grouped` keeps each subsection whole as one item (an option with its pros and cons).
 */
function items(lines: readonly string[], grouped = false): string[] {
  const groups: { label: string; lines: string[] }[] = [{ label: '', lines: [] }];
  let fence: string | null = null;
  for (const line of lines) {
    const marker = /^\s*(```|~~~)/.exec(line)?.[1];
    if (marker) {
      if (fence === null) fence = marker;
      else if (fence === marker) fence = null;
    }
    const sub = fence === null && !marker ? /^###+ (.+)$/.exec(line) : null;
    if (sub) groups.push({ label: sub[1]!.replace(/\*\*/g, '').trim(), lines: [] });
    else groups.at(-1)!.lines.push(line);
  }
  const out: string[] = [];
  for (const group of groups) {
    const bullets: string[] = [];
    // A fenced example is code, not the list: its `- ` / `1. ` lines are not items, and a fence
    // never continues the bullet above it. The `clean(group.lines)` paths below keep the whole
    // fence for a section that has no real list.
    let groupFence: string | null = null;
    for (const line of group.lines) {
      const marker = /^\s*(```|~~~)/.exec(line)?.[1];
      if (marker) {
        if (groupFence === null) groupFence = marker;
        else if (groupFence === marker) groupFence = null;
        continue;
      }
      if (groupFence !== null) continue;
      const bullet = /^(?:[-*+]|\d+[.)])\s+(.*)$/.exec(line);
      if (bullet) bullets.push(bullet[1]!.trim());
      else if (bullets.length && /^\s+\S/.test(line))
        bullets[bullets.length - 1] += ` ${line.trim()}`;
    }
    const prefix = group.label ? `${group.label}: ` : '';
    if (grouped && group.label) {
      const body = clean(group.lines);
      out.push(body ? `${prefix}${body}` : group.label);
    } else if (bullets.length) out.push(...bullets.map((bullet) => `${prefix}${bullet}`));
    else {
      const body = clean(group.lines);
      if (!body) continue;
      if (group.label) out.push(`${prefix}${body}`);
      else out.push(...body.split(/\n\s*\n/).map((paragraph) => paragraph.trim()));
    }
  }
  return out.filter(Boolean);
}

function fit(text: string, cap: number, source: string, field: string, cut: Set<string>): string {
  if (text.length <= cap) return text;
  cut.add(field);
  const note = ` … (continues in ${source})`;
  if (note.length >= cap) return `${text.slice(0, Math.max(0, cap - 1)).trimEnd()}…`;
  return `${text.slice(0, cap - note.length).trimEnd()}${note}`;
}

const FIELDS: [
  RegExp,
  'context' | 'decision' | 'alternatives' | 'consequences' | 'constraints' | 'revisitWhen',
][] = [
  [/^(context|background|problem( statement)?)$/i, 'context'],
  [/^decision\b/i, 'decision'],
  [/^(alternatives( considered)?|options( considered)?|considered options)$/i, 'alternatives'],
  [/^(consequences|risks?)$/i, 'consequences'],
  [/^(enforcement|constraints|rules)$/i, 'constraints'],
  [/(re-?evaluat|revisit)/i, 'revisitWhen'],
];

/**
 * Why a file with a title cannot be imported for want of sections. When it has `##` headings that
 * were not recognized, say which and that the names are matched in English only, so a heading in
 * another language does not read as a missing section.
 */
function missingSectionsReason(
  parts: ReadonlyMap<string, string[]>,
  dropped: readonly string[],
): string {
  const missing = (['context', 'decision'] as const)
    .filter((field) => !parts.has(field))
    .map((field) => (field === 'context' ? '"## Context"' : '"## Decision"'));
  const base = 'Needs a "## Context" and a "## Decision" section.';
  if (dropped.length === 0) return base;
  const shown = dropped
    .slice(0, 5)
    .map((name) => `"${name}"`)
    .join(', ');
  const more = dropped.length > 5 ? ` and ${dropped.length - 5} more` : '';
  return `${base} No heading was recognized as ${missing.join(' or ')}; section names are matched in English only (found: ${shown}${more}).`;
}

/**
 * A hand-written ADR as a proposal: the title without its "Architecture Decision Record — 001:"
 * prefix, the Context and Decision sections, and the lists it has. What the file says its status
 * is goes into the context as a note; it never decides anything.
 */
export function parseAdrMarkdown(
  text: string,
  source: string,
): Omit<AdrDocsImportFile, 'path' | 'action'> & { reason?: string } {
  const doc = sections(text.replace(/\r\n?/g, '\n'));
  const title = doc.title
    .replace(/^architecture decision record\s*[—–-]+\s*\d+\s*[:.]\s*/i, '')
    .replace(/^adr[\s-]*\d+\s*[:.—–-]\s*/i, '')
    .replace(/`/g, '')
    .trim();
  const cell = (name: string) =>
    doc.head
      .map(
        (line) => new RegExp(`^\\|\\s*\\**${name}\\**\\s*\\|\\s*(.+?)\\s*\\|`, 'i').exec(line)?.[1],
      )
      .find(Boolean)
      ?.replace(/\*\*/g, '')
      .trim();
  const documentedStatus = cell('Status');
  const date = cell('Date');
  const parts = new Map<string, string[]>();
  const dropped: string[] = [];
  for (const section of doc.sections) {
    const field = FIELDS.find(([pattern]) => pattern.test(section.name))?.[1];
    if (!field) {
      dropped.push(section.name);
      continue;
    }
    parts.set(field, [
      ...(parts.get(field) ?? []),
      ...(parts.has(field) ? [''] : []),
      ...section.lines,
    ]);
  }
  const base = { title, documentedStatus, dropped, truncated: [] as string[] };
  if (!title) return { ...base, reason: 'No "# " title.' };
  if (!parts.has('context') || !parts.has('decision'))
    return { ...base, reason: missingSectionsReason(parts, dropped) };
  const cut = new Set<string>();
  const note = `Imported from \`${source}\`${
    documentedStatus || date
      ? ` (the file says: ${[documentedStatus, date].filter(Boolean).join(', ')})`
      : ''
  }. The file remains the full record; this proposal takes effect only when reviewed here.`;
  const list = (field: string, cap: number, max: number = CAP.items) => {
    const all = items(parts.get(field) ?? [], field === 'alternatives');
    if (all.length > max) cut.add(field);
    return all.slice(0, max).map((item) => fit(item, cap, source, field, cut));
  };
  const proposal: ArchitectureDecisionContent = {
    title: title.slice(0, 200).replace(/[\uD800-\uDBFF]$/, ''),
    context: fit(`${note}\n\n${clean(parts.get('context')!)}`, CAP.context, source, 'context', cut),
    decision: fit(clean(parts.get('decision')!), CAP.decision, source, 'decision', cut),
    alternatives: list('alternatives', CAP.alternative),
    consequences: list('consequences', CAP.consequence),
    constraints: list('constraints', CAP.constraint, CAP.constraints),
    scope: [],
    revisitWhen: fit(
      clean(parts.get('revisitWhen') ?? []),
      CAP.revisitWhen,
      source,
      'revisitWhen',
      cut,
    ),
  };
  let valid: ArchitectureDecisionContent;
  try {
    valid = validateDecisionContent(proposal);
  } catch (error) {
    return { ...base, reason: toErrorMessage(error) };
  }
  return {
    ...base,
    truncated: [...cut],
    proposal: valid,
    sizes: {
      context: valid.context.length,
      decision: valid.decision.length,
      alternatives: valid.alternatives.join('').length,
      consequences: valid.consequences.join('').length,
      constraints: valid.constraints.join('').length,
      revisitWhen: valid.revisitWhen.length,
    },
  };
}

/** The proposer recorded on an import; its first revision keeps it, so an import happens once. */
export const adrDocsImportActor = (projectPath: string) => `user:docs-import:${projectPath}`;

interface ReadGuard {
  policy?: Pick<PermissionPolicy, 'explain'> | undefined;
  readTool?: Tool | undefined;
  ctx?: AgentContext | undefined;
}

/** What `/adr docs-import` would propose from the hand-written ADRs in a folder. */
export async function planAdrDocsImport(
  projectRoot: string,
  requestedDir: string,
  store: Pick<ArchitectureDecisionStore, 'list' | 'getRevision'>,
  guard?: ReadGuard,
): Promise<AdrDocsImportPlan> {
  const dir = await resolveAdrDocsDir(projectRoot, requestedDir);
  const relative = (file: string) =>
    path.relative(path.resolve(projectRoot), file).split(path.sep).join('/');
  const imported = new Map<string, string>();
  for (const record of store.list()) {
    const first = record.revision === 1 ? record : store.getRevision(record.id, 1);
    if (first?.proposedBy.startsWith('user:docs-import:'))
      imported.set(first.proposedBy, record.id);
  }
  let names: string[] = [];
  try {
    names = (await fs.readdir(dir)).filter(
      (name) =>
        name.toLowerCase().endsWith('.md') && name.toLowerCase() !== ADR_DOCS_INDEX.toLowerCase(),
    );
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  names.sort();
  const files: AdrDocsImportFile[] = [];
  for (const [index, name] of names.entries()) {
    const absolute = path.join(dir, name);
    const source = relative(absolute);
    const skip = (reason: string): AdrDocsImportFile => ({
      path: source,
      action: 'skipped',
      reason,
      dropped: [],
      truncated: [],
    });
    if (index >= ADR_DOCS_IMPORT_MAX_FILES) {
      files.push(skip(`Only the first ${ADR_DOCS_IMPORT_MAX_FILES} files are read in one run.`));
      continue;
    }
    const stat = await fs.lstat(absolute);
    if (!stat.isFile()) {
      files.push(skip('Not a regular file.'));
      continue;
    }
    if (stat.size > ADR_DOCS_IMPORT_MAX_BYTES) {
      files.push(skip(`Larger than ${ADR_DOCS_IMPORT_MAX_BYTES / 1024} KiB.`));
      continue;
    }
    if (guard?.policy?.explain && guard.readTool && guard.ctx) {
      const trace = await guard.policy
        .explain(guard.readTool, { path: absolute }, guard.ctx)
        .catch(() => undefined);
      if (trace?.decision.permission === 'deny') {
        files.push(skip('The permission policy denies reading this path.'));
        continue;
      }
    }
    // An editor may save with a byte-order mark; it would hide the marker and the title.
    const text = (await fs.readFile(absolute, 'utf8')).replace(/^\uFEFF/, '');
    if (GENERATED.test(text)) continue; // written from the register: already a decision there
    const parsed = parseAdrMarkdown(text, source);
    const existing = imported.get(adrDocsImportActor(source));
    files.push({
      path: source,
      ...parsed,
      action: existing ? 'imported' : parsed.reason ? 'skipped' : 'import',
      ...(existing ? { id: existing, reason: 'Already imported as a proposal.' } : {}),
    });
  }
  return { dir: relative(dir), files };
}

/**
 * Proposes each importable file. A person runs this; every result is a pending proposal that
 * guides nothing until someone reviews and accepts it. One failure does not stop the rest.
 */
export async function importAdrDocs(
  projectRoot: string,
  requestedDir: string,
  store: Pick<ArchitectureDecisionStore, 'list' | 'getRevision' | 'propose'>,
  guard?: ReadGuard,
): Promise<AdrDocsImportPlan> {
  const plan = await planAdrDocsImport(projectRoot, requestedDir, store, guard);
  const files = plan.files.map((file): AdrDocsImportFile => {
    if (file.action !== 'import' || !file.proposal) return file;
    try {
      const record = store.propose(file.proposal, adrDocsImportActor(file.path));
      return { ...file, action: 'proposed', id: record.id };
    } catch (error) {
      return {
        ...file,
        action: 'failed',
        reason: toErrorMessage(error),
      };
    }
  });
  return { ...plan, files };
}

/** A terminal summary of an import plan or result. */
export function formatAdrDocsImport(plan: AdrDocsImportPlan, done: boolean): string {
  if (!plan.files.length) return `No hand-written ADR files in ${plan.dir}/.`;
  const lines = plan.files.map((file) => {
    const head = `  ${file.action.padEnd(8)} ${file.path}${file.title ? ` — ${file.title}` : ''}`;
    const notes = [
      file.documentedStatus ? `file says: ${file.documentedStatus}` : '',
      file.dropped.length ? `not imported: ${file.dropped.join(', ')}` : '',
      file.truncated.length ? `shortened: ${file.truncated.join(', ')}` : '',
      file.reason ?? '',
    ].filter(Boolean);
    return notes.length ? `${head}\n           ${notes.join(' · ')}` : head;
  });
  const ready = plan.files.filter((file) => file.action === 'import').length;
  return [
    `${done ? 'Imported from' : 'Hand-written ADRs in'} ${plan.dir}/ (as pending proposals; nothing is accepted):`,
    ...lines,
    ...(!done && ready ? [`Run /adr docs-import ${plan.dir} to propose ${ready}.`] : []),
  ].join('\n');
}
