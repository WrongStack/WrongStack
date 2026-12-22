import { spawn } from 'node:child_process';
import * as fsp from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import type { Context } from '@wrongstack/core/agent';
import { buildChildEnv, projectSlug } from '@wrongstack/core/utils';
import { gitIsolationEnv } from '@wrongstack/primitives';
import { emitReviewIfChanged, getCompletedReviewSnapshots } from './review-claim-registry.js';
import {
  buildReviewContext,
  extractSessionIntentSnippets,
  isIgnoredReviewNoisePath,
  prioritizeReviewCandidates,
} from './review-context-builder.js';
import { readReviewFile } from './review-file-read.js';
import { executeFindingCommand } from './review-finding-commands.js';
import type { ReviewContextBundle, ReviewSkippedFile } from './review-types.js';

// ── Git helpers (minimal copy — same logic as chimera-plugin) ────────────
async function runGit(args: string[], cwd: string): Promise<{ stdout: string; code: number }> {
  // The repository's config names programs `status` runs (fsmonitor,
  // `.gitattributes` filters); when they cannot be switched off, git does not run.
  const isolation = await gitIsolationEnv(cwd);
  if (!isolation) return { stdout: '', code: 1 };
  return new Promise((resolve) => {
    const child = spawn('git', args, {
      cwd,
      env: { ...buildChildEnv(), ...isolation },
      stdio: ['ignore', 'pipe', 'pipe'],
      signal: AbortSignal.timeout(10_000),
      windowsHide: true,
    });
    let stdout = '';
    // Decode across chunks: `+= chunk` decodes each Buffer alone and turns a
    // multibyte UTF-8 character split at a pipe-chunk boundary into U+FFFD.
    child.stdout?.setEncoding('utf8');
    child.stdout?.on('data', (d) => {
      stdout += d;
    });
    child.on('error', () => resolve({ stdout, code: 1 }));
    // `code` is null only when git was killed by a signal — never a success.
    child.on('close', (code) => resolve({ stdout, code: code ?? 1 }));
  });
}

async function getChangedFiles(
  cwd: string,
): Promise<Array<{ path: string; status: 'added' | 'modified' }>> {
  // -z: line output C-quotes names with spaces/non-ASCII (`"my notes.ts"`), which
  // then fail fs.access and drop out of review. -uall: a new directory is one
  // `?? dir/` entry otherwise, and the files inside it were never reviewed.
  const r = await runGit(['status', '--porcelain', '-z', '--untracked-files=all'], cwd);
  if (r.code !== 0) return [];
  // Porcelain paths are repository-root relative whatever the cwd; a project
  // opened in a subdirectory keeps its own entries, made cwd-relative.
  const prefixRun = await runGit(['rev-parse', '--show-prefix'], cwd);
  if (prefixRun.code !== 0) return [];
  const prefix = prefixRun.stdout.trim();
  const files: Array<{ path: string; status: 'added' | 'modified' }> = [];
  const records = r.stdout.split('\0');
  for (let i = 0; i < records.length; i++) {
    const record = records[i] ?? '';
    if (record.length < 4) continue;
    const statusCode = record.slice(0, 2).trim();
    const repoPath = record.slice(3);
    // A rename/copy record is followed by its source path.
    const renamed = statusCode.includes('R') || statusCode.includes('C');
    if (renamed) i++;
    if (!repoPath.startsWith(prefix)) continue;
    const filePath = repoPath.slice(prefix.length);
    if (statusCode === 'A' || statusCode === 'A ' || statusCode === ' A' || statusCode === '??') {
      files.push({ path: filePath, status: 'added' });
    } else if (statusCode.includes('M') || renamed) {
      // A staged rename (`R `) is how `git mv` + edits shows up — git reports
      // the move, not an `M`, yet the destination's content is what changed.
      files.push({ path: filePath, status: 'modified' });
    }
  }
  return files;
}

/**
 * `/review`: start a manual Chimera review, or query the stored findings.
 *
 * The CLI built-in and the Chimera plugin both register `/review`, and the
 * plugin's registration wins when it is enabled, so both run this function.
 */
export async function runReviewCommand(
  args: string | undefined,
  ctx: Context | undefined,
  deps: Parameters<typeof emitReviewIfChanged>[0],
): Promise<{ message: string }> {
  const cwd = ctx?.cwd ?? process.cwd();
  const projectDir = path.join(os.homedir(), '.wrongstack', 'projects', projectSlug(cwd));

  const tokens = (args ?? '').trim().split(/\s+/).filter(Boolean);
  const first = tokens[0];
  if (first === 'help') return { message: await executeFindingCommand([], { projectDir, cwd }) };
  // Options start a review; a word is a query on the stored findings.
  if (first && (!first.startsWith('-') || first === '--help' || first === '-h')) {
    return { message: await executeFindingCommand(tokens, { projectDir, cwd }) };
  }

  if (!ctx) return { message: 'Open a session first: a review uses its provider and model.' };

  // Parse flags: --limit <n> overrides the 30-file cap; --files <substr>
  // filters the changed set by path substring.
  let limit = 30;
  let fileFilter: string | undefined;
  for (let i = 0; i < tokens.length; i++) {
    const tok = (tokens[i] ?? '').toLowerCase();
    if ((tok === '--limit' || tok === '-n') && tokens[i + 1]) {
      const raw = tokens[++i] ?? '';
      if (!/^\d+$/.test(raw)) {
        return { message: `Invalid --limit "${raw}". Use a positive integer.` };
      }
      const n = Number(raw);
      if (!Number.isFinite(n)) {
        return { message: `Invalid --limit "${raw}". Use a positive integer.` };
      }
      if (n > 0) limit = Math.min(200, n);
    } else if ((tok === '--files' || tok === '--file') && tokens[i + 1]) {
      fileFilter = (tokens[++i] ?? '').toLowerCase();
    }
  }

  const allChanged = await getChangedFiles(cwd);
  const existing: Array<{ path: string; status: 'added' | 'modified' }> = [];
  const skippedFiles: ReviewSkippedFile[] = [];
  for (const f of allChanged) {
    if (f.path.startsWith('.wrongstack/')) continue;
    if (fileFilter && !f.path.toLowerCase().includes(fileFilter)) continue;
    if (!fileFilter) {
      const noiseDetail = isIgnoredReviewNoisePath(f.path);
      if (noiseDetail) {
        skippedFiles.push({
          path: f.path,
          reason: 'ignored_non_source',
          detail: noiseDetail,
        });
        continue;
      }
    }
    try {
      await fsp.access(path.join(cwd, f.path));
      existing.push(f);
    } catch {
      /* deleted */
    }
  }

  if (existing.length === 0) {
    return {
      message: fileFilter
        ? `No changed files matching "${fileFilter}" to review.`
        : 'No changed files to review.',
    };
  }

  const prioritized = prioritizeReviewCandidates(existing, limit);
  const truncated = existing.length > limit;
  for (const capped of prioritized.capped) {
    skippedFiles.push({ path: capped.path, reason: 'max_files_cap' });
  }
  // Read files and build full enriched ReviewContextBundle (diffs, deltas, symbols, prior findings)
  const filesWithContent: Array<{
    path: string;
    status: 'added' | 'modified';
    content: string;
  }> = [];
  for (const f of prioritized.selected) {
    try {
      const content = await readReviewFile(cwd, f.path);
      filesWithContent.push({ ...f, content });
    } catch {
      skippedFiles.push({ path: f.path, reason: 'unreadable' });
    }
  }

  if (filesWithContent.length === 0) {
    return {
      message: `None of the ${prioritized.selected.length} changed file(s) could be read for a review. Symbolic links are skipped.`,
    };
  }

  // Emit custom event — execution.ts picks this up. Claims are installed
  // in the shared ledger BEFORE the event fires (like the automatic
  // paths), so a concurrent session cannot review the same content and the
  // execution owner can release the claims if no Director is present.
  const payload: ReviewContextBundle = await buildReviewContext({
    cwd,
    projectDir,
    previousSnapshots: getCompletedReviewSnapshots(deps.events, cwd),
    skippedFiles,
    activeTodos: ctx.todos,
    sessionIntent: extractSessionIntentSnippets({ messages: ctx.messages }),
    config: {
      enabled: true,
      provider: ctx.provider.id,
      model: ctx.model,
      maxFiles: limit,
      autoFix: 'off',
      cascadeOn: 'off',
      maxCascadeDepth: 0,
      fallbackModels: [],
      fallbackProfile: undefined,
    },
    files: filesWithContent,
  });
  payload.manualTrigger = true;

  const emitted = await emitReviewIfChanged(deps, payload);
  if (!emitted) {
    return {
      message: '🦂 Chimera review skipped — this file content already has a review in progress.',
    };
  }

  const skipped = filesWithContent.length - emitted.files.length;
  const note = truncated
    ? `\n${existing.length - limit} more changed file(s) were not included — raise the cap with /review --limit ${existing.length}.`
    : '';
  const skippedNote = skipped > 0 ? ` ${skipped} file(s) already under review were skipped.` : '';
  return {
    message: `🦂 Chimera review triggered for ${emitted.files.length} file(s).${skippedNote}\nThe review report will appear in chat history shortly.${note}`,
  };
}
