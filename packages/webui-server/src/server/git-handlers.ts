/**
 * Shared `git.info` WebSocket handler for both the standalone WebUI server and
 * the CLI's `--webui` embedded server. Extracted from the duplicated switch
 * cases in `index.ts` and `cli/src/webui-server.ts`, which had drifted (the
 * standalone copy transposed ahead/behind and never matched deletions). One
 * implementation here keeps both surfaces in lockstep.
 *
 *   case 'git.info': return handleGitInfo(ws, projectRoot);
 */

import nodePath from 'node:path';
import { toErrorMessage } from '@wrongstack/core/utils';
import { gitIsolationEnv } from '@wrongstack/primitives';
import type { WebSocket } from 'ws';
import { renamedFrom, restoreOrigins } from './git-discard-renames.js';
import { makeGit } from './git-history.js';
import {
  cacheRepoRoot,
  currentRepoPrefix,
  execGit,
  isUnsafeRelativePath,
  MAX_DIFF_BYTES,
  repoRelativePrefix,
} from './git-paths.js';
import { isPathInside } from './path-containment.js';
import { imageDiffPayload, looksLikeImagePath } from './project-image.js';
import { send } from './ws-utils.js';

/**
 * Read git branch, change stats, and upstream sync status from `projectRoot`
 * and broadcast a `git.info` message. Never throws — a non-repo / missing-git
 * directory yields an empty-but-valid payload.
 */
export async function handleGitInfo(ws: WebSocket, projectRoot: string): Promise<void> {
  const cwd = projectRoot || undefined;
  try {
    const { execFile: ef } = await import('node:child_process');
    // `status`/`diff` run the programs the repository's own config names
    // (fsmonitor, `.gitattributes` filters); they are switched off, and when
    // that is not possible no git runs (every field null).
    const isolation = await gitIsolationEnv(cwd ?? process.cwd(), { timeoutMs: 3000 });
    // null = git failed (not a repo, no git); '' = succeeded with no output.
    const gitOrNull = (args: string[]): Promise<string | null> =>
      new Promise((resolve) => {
        if (!isolation) {
          resolve(null);
          return;
        }
        ef(
          'git',
          args,
          { cwd, env: { ...process.env, ...isolation }, timeout: 3000 },
          (err: Error | null, stdout: string) => {
            resolve(err ? null : stdout.trim());
          },
        );
      });
    const git = async (args: string[]): Promise<string> => (await gitOrNull(args)) ?? '';

    const [branchRaw, diffRaw, statusRaw, upstreamRaw] = await Promise.all([
      gitOrNull(['branch', '--show-current']),
      // vs HEAD, like the TUI chip this mirrors: a bare `diff` sees only
      // unstaged changes, so `git add` dropped the counts to +0/-0.
      git(['diff', 'HEAD', '--shortstat']),
      git(['status', '--porcelain']),
      git(['rev-list', '--left-right', '--count', '@{upstream}...HEAD']),
    ]);

    // Only a SUCCESSFUL empty `--show-current` is a detached HEAD; a failure
    // means no repository, which the chip must not label '(detached)'.
    const branch = branchRaw === null ? '' : branchRaw || '(detached)';

    // `git diff --shortstat` line: "N files changed, X insertions(+), Y deletions(-)".
    // Deletions are formatted "Y deletions(-)" — the `+` only ever precedes
    // INSERTIONS, so a `\+`-anchored deletion regex never matches.
    const addMatch = /(\d+)\s+insertion/i.exec(diffRaw);
    const delMatch = /(\d+)\s+deletion/i.exec(diffRaw);
    const added = addMatch ? Number(addMatch[1]) : 0;
    const deleted = delMatch ? Number(delMatch[1]) : 0;

    // Untracked files from `git status --porcelain` (lines starting with "??").
    const untracked = statusRaw.split('\n').filter((l) => l.startsWith('??')).length;

    // `git rev-list --left-right --count @{upstream}...HEAD` prints "<behind>\t<ahead>":
    // left = commits in upstream not in HEAD (BEHIND), right = HEAD-only (AHEAD).
    const [behindRaw, aheadRaw] = (upstreamRaw || '0\t0').split('\t');
    const behind = Number(behindRaw) || 0;
    const ahead = Number(aheadRaw) || 0;

    send(ws, { type: 'git.info', payload: { branch, added, deleted, untracked, ahead, behind } });
  } catch {
    // Git not available or not a repo — send empty info silently.
    send(ws, {
      type: 'git.info',
      payload: { branch: '', added: 0, deleted: 0, untracked: 0, ahead: 0, behind: 0 },
    });
  }
}

/** One changed file in the working tree (vs HEAD). */
export interface GitChangedFile {
  /** Repo-relative path (POSIX separators, as git reports). */
  path: string;
  /**
   * Single-letter change kind for the badge:
   * `M` modified, `A` added/staged-new, `D` deleted, `R` renamed,
   * `?` untracked, `C` copied, `U` unmerged/conflict.
   */
  status: string;
  /** Lines added (best-effort; 0 for untracked-binary / unknown). */
  added: number;
  /** Lines removed (best-effort). */
  deleted: number;
  /** True when the change is at least partly staged. */
  staged: boolean;
  /** For a rename (`R`) or copy (`C`): the path it was renamed or copied from. */
  origPath?: string;
}

/**
 * Rank for aggregating a directory's badge status from its children:
 * conflict > deletion > modification > rename/copy > addition > untracked.
 */
const DIR_STATUS_RANK: Record<string, number> = { U: 6, D: 5, M: 4, R: 3, C: 3, A: 2, '?': 1 };

/**
 * Read the working-tree change set (everything that differs from HEAD:
 * staged, unstaged, and untracked) and broadcast a `git.changes` message.
 *
 * The file list comes from `git status --porcelain -z` (NUL-delimited so
 * paths with spaces/unicode survive intact, and renames are unambiguous).
 * Per-file line counts come from `--numstat` of both the unstaged and the
 * staged diff, summed. Untracked files intentionally report 0/0 here so the
 * list view does not read every untracked file; `git.diff` loads a selected
 * file lazily on demand.
 * Never throws — a non-repo yields an empty list.
 */
export async function handleGitChanges(ws: WebSocket, projectRoot: string): Promise<void> {
  const cwd = projectRoot || undefined;
  try {
    const git = makeGit(cwd);
    const [statusRaw, unstagedNumstat, stagedNumstat, toplevelRaw] = await Promise.all([
      git(['status', '--porcelain', '-z']),
      git(['diff', '--numstat', '-z']),
      git(['diff', '--cached', '--numstat', '-z']),
      git(['rev-parse', '--show-toplevel']),
    ]);
    // Porcelain paths are repo-root-relative; tree paths are
    // project-root-relative. Send the mapping prefix so the client does
    // not have to guess (see repoRelativePrefix). The trim matters: this
    // git helper (unlike handleGitInfo's) does not strip the trailing
    // newline rev-print emits, and a "\n" suffix breaks path.relative.
    const repoPrefix = repoRelativePrefix(toplevelRaw.trim(), projectRoot);

    // Seed the shared cache (see currentRepoPrefix): every changes
    // refresh re-warms the prefix for this project root, so the NEXT
    // stage/unstage/discard skips its rev-parse entirely. Only successful
    // lookups are cached — an empty toplevel (not a repo) must not pin ''
    // for the TTL window.
    const toplevel = toplevelRaw.trim();
    if (toplevel) {
      cacheRepoRoot(nodePath.resolve(projectRoot || '.'), toplevel);
    }

    // numstat -z format: "<added>\t<deleted>\t<path>\0" per entry. For a rename
    // git emits "<added>\t<deleted>\0<oldpath>\0<newpath>\0" (path field empty,
    // two extra NUL records). Parse defensively, keying counts by final path.
    const counts = new Map<string, { added: number; deleted: number }>();
    const parseNumstat = (raw: string): void => {
      const parts = raw.split('\0');
      for (let i = 0; i < parts.length; i++) {
        const entry = parts[i];
        if (!entry) continue;
        const m = /^(\d+|-)\t(\d+|-)\t(.*)$/.exec(entry);
        if (!m) continue;
        const added = m[1] === '-' ? 0 : Number(m[1]);
        const deleted = m[2] === '-' ? 0 : Number(m[2]);
        let path = m[3] ?? '';
        if (path === '') {
          // Rename: next two records are old, then new path.
          i += 1;
          path = parts[i + 1] ?? parts[i] ?? '';
          i += 1;
        }
        if (!path) continue;
        const prev = counts.get(path) ?? { added: 0, deleted: 0 };
        counts.set(path, { added: prev.added + added, deleted: prev.deleted + deleted });
      }
    };
    parseNumstat(unstagedNumstat);
    parseNumstat(stagedNumstat);

    // `git status --porcelain -z`: each record is "XY <path>" (no separator
    // after the 2-char code beyond the single space). Rename/copy records are
    // followed by a separate NUL record carrying the original path.
    const records = statusRaw.split('\0').filter((r) => r.length > 0);
    const files: GitChangedFile[] = [];
    for (let i = 0; i < records.length; i++) {
      const rec = records[i];
      if (!rec || rec.length < 3) continue;
      const x = rec[0] ?? ' ';
      const y = rec[1] ?? ' ';
      const path = rec.slice(3);
      const isRename = x === 'R' || x === 'C' || y === 'R' || y === 'C';
      // The original-path record follows a rename/copy; consume it and keep it.
      const origPath = isRename ? records[++i] : undefined;

      let status: string;
      if (x === '?' && y === '?') status = '?';
      else if (x === 'U' || y === 'U' || (x === 'A' && y === 'A') || (x === 'D' && y === 'D'))
        status = 'U';
      else if (x === 'R' || y === 'R') status = 'R';
      else if (x === 'C' || y === 'C') status = 'C';
      else if (x === 'A' || y === 'A') status = 'A';
      else if (x === 'D' || y === 'D') status = 'D';
      else status = 'M';

      const staged = x !== ' ' && x !== '?';

      let added = counts.get(path)?.added ?? 0;
      let deleted = counts.get(path)?.deleted ?? 0;
      if (status === '?') {
        // Untracked files are not present in numstat. Do not read every file
        // here: large generated/untracked trees made git.changes an N+1 file
        // scan. The diff endpoint loads a selected file on demand.
        added = 0;
        deleted = 0;
      }
      files.push({ path, status, added, deleted, staged, ...(origPath ? { origPath } : {}) });
    }

    // Aggregate per-directory status so the explorer can badge folders from
    // server data instead of client-side prefix scanning: every ancestor
    // directory of a changed file inherits the highest-ranked child status
    // (see DIR_STATUS_RANK). Keys are repo-relative like `files`; the client
    // aligns them with project-relative tree paths via repoPrefix. The
    // trailing-slash strip handles porcelain's collapsed untracked dirs
    // (`?? assets/`), which arrive as a single "file" record.
    const dirs = new Map<string, string>();
    for (const f of files) {
      const rank = DIR_STATUS_RANK[f.status] ?? 0;
      // A trailing slash means porcelain COLLAPSED a fully-untracked
      // directory into a single record (`?? assets/`): the path IS a
      // directory, not a file with a parent to pop. Register the directory
      // itself with its status — the client's tree paths carry no trailing
      // slash, so neither the file map nor the popped walk can badge it.
      const collapsedDir = f.path.endsWith('/');
      const segments = f.path.replace(/\/$/, '').split('/');
      if (!collapsedDir) segments.pop(); // drop the filename — files only
      for (let i = 1; i <= segments.length; i++) {
        const dir = segments.slice(0, i).join('/');
        const prev = dirs.get(dir);
        if (!prev || (DIR_STATUS_RANK[prev] ?? 0) < rank) dirs.set(dir, f.status);
      }
    }

    send(ws, {
      type: 'git.changes',
      payload: { files, dirs: Object.fromEntries(dirs), repoPrefix },
    });
  } catch (err) {
    send(ws, {
      type: 'git.changes',
      payload: {
        files: [],
        dirs: {},
        repoPrefix: '',
        error: toErrorMessage(err),
      },
    });
  }
} // 2 MB per side — guard the renderer

/**
 * Resolve the before/after text for a single file and broadcast a `git.diff`
 * message. `oldText` is the file at HEAD (`git show HEAD:<path>`), `newText`
 * is the current working-tree content. New/untracked files have empty
 * `oldText`; deleted files have empty `newText`. Binary or oversized files
 * are reported with a flag instead of content so the client can show a notice.
 */
export async function handleGitDiff(
  ws: WebSocket,
  projectRoot: string,
  path: string,
): Promise<void> {
  const cwd = projectRoot || undefined;
  const reply = (extra: Record<string, unknown>): void =>
    send(ws, { type: 'git.diff', payload: { path, ...extra } });

  // Same segment-based validator as the action handlers: a legal
  // `release..notes.md` filename must be diffable, not just stageable —
  // the old raw substring check rejected it here while staging accepted it.
  if (isUnsafeRelativePath(path)) {
    reply({ oldText: '', newText: '', error: 'invalid path' });
    return;
  }
  const normPath = normalizePathspec(path);
  if (normPath === '.' || path.endsWith('/') || path.endsWith('\\')) {
    reply({ oldText: '', newText: '', error: 'path is a directory' });
    return;
  }

  try {
    const git = makeGit(cwd);
    const { readFile, stat } = await import('node:fs/promises');
    const { join } = await import('node:path');

    // The client sends REPO-relative paths (the git.changes shape). The
    // `git show HEAD:<path>` rev syntax is itself repo-root-relative from
    // any cwd, so the original path is correct there — but the working-
    // tree readFile joins against projectRoot and would double-nest in a
    // subdirectory project (`<project>/packages/webui/packages/webui/…`),
    // making every file read as deleted. Translate ONLY the read side.
    const prefix = await currentRepoPrefix(projectRoot);
    if (prefix && !normPath.startsWith(prefix)) {
      reply({
        oldText: '',
        newText: '',
        error:
          normPath === prefix.slice(0, -1) ? 'path is a directory' : 'path outside project root',
      });
      return;
    }
    const treePath = prefix ? normPath.slice(prefix.length) : normPath;

    // HEAD version. `git show` writes nothing for a path absent at HEAD.
    const oldText = await git(['show', `HEAD:${normPath}`]);

    // Working-tree version (absent → deleted file → empty).
    let newText = '';
    try {
      const abs = cwd ? join(cwd, treePath) : treePath;
      let readPath = abs;
      if (cwd) {
        const { realpath } = await import('node:fs/promises');
        const realRoot = await realpath(cwd).catch(() => nodePath.resolve(cwd));
        try {
          readPath = await realpath(abs);
        } catch (err) {
          // ENOENT: deleted in the working tree — lexical containment only.
          // Never readFile(abs): that would follow a dangling-or-escaping symlink.
          // Any other realpath failure is fail-closed (no unresolved fallback).
          if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
            if (!isPathInside(nodePath.resolve(cwd), nodePath.resolve(abs))) {
              reply({ oldText: '', newText: '', error: 'path outside project root' });
              return;
            }
            newText = '';
            readPath = '';
          } else {
            reply({ oldText: '', newText: '', error: 'path outside project root' });
            return;
          }
        }
        if (readPath && !isPathInside(realRoot, readPath)) {
          reply({ oldText: '', newText: '', error: 'path outside project root' });
          return;
        }
      }
      if (readPath && (await stat(readPath)).isDirectory()) {
        reply({ oldText: '', newText: '', error: 'path is a directory' });
        return;
      }
      if (!readPath && oldText.startsWith(`tree HEAD:${normPath}\n`)) {
        if ((await git(['cat-file', '-t', `HEAD:${normPath}`])).trim() === 'tree') {
          reply({ oldText: '', newText: '', error: 'path is a directory' });
          return;
        }
      }
      // A changed image: send both versions to look at instead of "binary".
      if (looksLikeImagePath(normPath)) {
        reply(await imageDiffPayload(cwd, normPath, readPath));
        return;
      }
      if (readPath) {
        const buf = await readFile(readPath);
        if (buf.includes(0)) {
          reply({ oldText: '', newText: '', binary: true });
          return;
        }
        if (buf.length > MAX_DIFF_BYTES) {
          reply({ oldText: '', newText: '', tooLarge: true });
          return;
        }
        newText = buf.toString('utf8');
      }
    } catch {
      newText = '';
    }

    if (Buffer.byteLength(oldText, 'utf8') > MAX_DIFF_BYTES) {
      reply({ oldText: '', newText: '', tooLarge: true });
      return;
    }
    if (oldText.includes('\0')) {
      reply({ oldText: '', newText: '', binary: true });
      return;
    }

    reply({ oldText, newText });
  } catch (err) {
    reply({ oldText: '', newText: '', error: toErrorMessage(err) });
  }
}

/** Collapse `//` runs and trailing separators into a clean git pathspec. */
function normalizePathspec(p: string): string {
  const collapsed = p.replaceAll('\\', '/').replace(/\/+/g, '/').replace(/\/+$/, '');
  return collapsed || '.';
}

function validateAndFilterPaths(
  projectRoot: string,
  paths: string[],
): { safe: string[]; error?: string } {
  const safe: string[] = [];
  const root = nodePath.resolve(projectRoot || '.');
  for (const p of paths) {
    if (isUnsafeRelativePath(p)) {
      return { safe: [], error: `Invalid or unsafe path: ${p}` };
    }
    const abs = nodePath.resolve(root, p);
    if (!isPathInside(root, abs)) {
      return { safe: [], error: `Path outside project root: ${p}` };
    }
    safe.push(p);
  }
  return { safe };
}

/**
 * Translate REPO-relative pathspecs (the shape `git.changes` emits and the
 * Changes panel sends back) into pathspecs relative to `projectRoot`, the
 * cwd every path-consuming git action executes with.
 *
 * When a repo subdirectory is opened as the project, a repo-relative path
 * like `packages/webui/a.ts` resolved against projectRoot double-nests
 * (`<project>/packages/webui/packages/webui/a.ts`) — stage/unstage/discard
 * then fail or silently no-op. Stripping the server-computed prefix aligns
 * the pathspec with the execution cwd.
 *
 * Translation (not executing from the repo root) is deliberate: mutating
 * files outside the opened project would widen the client's write surface,
 * against this server's containment posture — a repo-relative path that
 * does not carry the prefix is rejected, same message as the lexical check.
 */
async function translateRepoPathspecs(
  projectRoot: string,
  paths: string[],
): Promise<{ safe: string[]; originals: string[]; error?: string }> {
  if (!Array.isArray(paths)) {
    return { safe: [], originals: [], error: 'Invalid paths payload' };
  }
  for (const p of paths) {
    if (isUnsafeRelativePath(p)) {
      return { safe: [], originals: [], error: `Invalid or unsafe path: ${p}` };
    }
  }
  const prefix = await currentRepoPrefix(projectRoot);
  const translated: string[] = [];
  for (const raw of paths) {
    const p = normalizePathspec(raw);
    if (prefix) {
      // SEGMENT boundary, not raw string prefix: `packages/webui` (the
      // project directory itself, no trailing separator) must still match
      // `packages/webui/` — a plain startsWith(prefix) rejected it as
      // "outside project root".
      const dir = prefix.slice(0, -1);
      if (p !== dir && !p.startsWith(prefix)) {
        return { safe: [], originals: [], error: `Path outside project root: ${raw}` };
      }
    }
    // Slicing the exact directory yields '' — stage the whole project.
    translated.push(prefix ? p.slice(prefix.length) || '.' : p);
  }
  const validation = validateAndFilterPaths(projectRoot, translated);
  if (validation.error) return { safe: [], originals: [], error: validation.error };
  return { safe: validation.safe, originals: paths };
}

export async function handleGitStage(
  ws: WebSocket,
  projectRoot: string,
  paths: string[],
): Promise<void> {
  const cwd = projectRoot || undefined;
  const { safe, originals, error } = await translateRepoPathspecs(projectRoot, paths);
  if (error) {
    send(ws, { type: 'git.action_result', payload: { action: 'stage', ok: false, error } });
    return;
  }

  // Intentional empty array = "stage all" (ChangesPanel sends []). The
  // explicit `.` pathspec matters in a subdirectory project: since Git 2.0,
  // bare `git add -A` stages the ENTIRE repository from any cwd — escaping
  // the opened project. `.` limits the sweep to the execution cwd.
  const args = safe.length === 0 ? ['add', '-A', '--', '.'] : ['add', '--', ...safe];
  const res = await execGit(cwd, args, { literalPathspecs: true });
  if (!res.ok) {
    send(ws, {
      type: 'git.action_result',
      payload: { action: 'stage', ok: false, error: res.stderr || res.error || 'git add failed' },
    });
    return;
  }

  send(ws, { type: 'git.action_result', payload: { action: 'stage', ok: true, paths: originals } });
  await Promise.all([handleGitChanges(ws, projectRoot), handleGitInfo(ws, projectRoot)]);
}

export async function handleGitUnstage(
  ws: WebSocket,
  projectRoot: string,
  paths: string[],
): Promise<void> {
  const cwd = projectRoot || undefined;
  const { safe, originals, error } = await translateRepoPathspecs(projectRoot, paths);
  if (error) {
    send(ws, { type: 'git.action_result', payload: { action: 'unstage', ok: false, error } });
    return;
  }

  // `.` keeps the no-path unstage contained to the execution cwd (same
  // subdirectory rationale as the stage-all pathspec above).
  const args =
    safe.length === 0 ? ['restore', '--staged', '--', '.'] : ['restore', '--staged', '--', ...safe];
  const res = await execGit(cwd, args, { literalPathspecs: true });
  if (!res.ok) {
    send(ws, {
      type: 'git.action_result',
      payload: {
        action: 'unstage',
        ok: false,
        error: res.stderr || res.error || 'git unstage failed',
      },
    });
    return;
  }

  send(ws, {
    type: 'git.action_result',
    payload: { action: 'unstage', ok: true, paths: originals },
  });
  await Promise.all([handleGitChanges(ws, projectRoot), handleGitInfo(ws, projectRoot)]);
}

export async function handleGitDiscard(
  ws: WebSocket,
  projectRoot: string,
  paths: string[],
): Promise<void> {
  const cwd = projectRoot || undefined;
  if (!Array.isArray(paths) || paths.length === 0) {
    send(ws, {
      type: 'git.action_result',
      payload: { action: 'discard', ok: false, error: 'Explicit path required for discard' },
    });
    return;
  }
  const { safe, originals, error } = await translateRepoPathspecs(projectRoot, paths);
  if (error) {
    send(ws, { type: 'git.action_result', payload: { action: 'discard', ok: false, error } });
    return;
  }
  // The project directory itself (`.`, or the repo-relative project dir that an
  // untracked project shows as) is the whole project: the same sweep the empty
  // list above refuses, and `git clean` would delete every untracked file.
  const root = nodePath.resolve(projectRoot || '.');
  if (safe.some((p) => nodePath.resolve(root, p) === root)) {
    send(ws, {
      type: 'git.action_result',
      payload: { action: 'discard', ok: false, error: 'Explicit path required for discard' },
    });
    return;
  }

  const renames = await renamedFrom(projectRoot, safe);
  if (renames.error) {
    const payload = { action: 'discard', ok: false, error: renames.error };
    send(ws, { type: 'git.action_result', payload });
    return;
  }

  // Restore tracked changes (both staged index AND worktree) back to HEAD per
  // path, unstage any staged-new (`A `) entries absent from HEAD, then clean
  // untracked files. Per-path execution prevents an untracked sibling from
  // aborting a tracked sibling's restore while still failing closed on locks.
  const benign = /not removing|no such file or directory|did not match/i;
  const missingInHead = /did not match|could not resolve HEAD|invalid reference:\s*HEAD/i;
  for (const p of safe) {
    const r = await execGit(cwd, ['restore', '--source=HEAD', '--staged', '--worktree', '--', p], {
      literalPathspecs: true,
    });
    if (!r.ok) {
      if (!missingInHead.test(r.stderr)) {
        send(ws, {
          type: 'git.action_result',
          payload: {
            action: 'discard',
            ok: false,
            error: `${p}: ${r.stderr || r.error || 'git restore failed'}`,
          },
        });
        return;
      }
      const unstageAdded = await execGit(
        cwd,
        ['rm', '-rf', '--cached', '--ignore-unmatch', '--', p],
        { literalPathspecs: true },
      );
      if (!unstageAdded.ok) {
        send(ws, {
          type: 'git.action_result',
          payload: {
            action: 'discard',
            ok: false,
            error: `${p}: ${unstageAdded.stderr || unstageAdded.error || 'git rm --cached failed'}`,
          },
        });
        return;
      }
    }
  }
  const cleanRes = await execGit(cwd, ['clean', '-fd', '--', ...safe], { literalPathspecs: true });
  const failure =
    !cleanRes.ok && !benign.test(cleanRes.stderr)
      ? cleanRes.stderr || cleanRes.error || 'git clean failed'
      : await restoreOrigins(cwd, renames.origins);
  if (failure) {
    const payload = { action: 'discard', ok: false, error: failure };
    send(ws, { type: 'git.action_result', payload });
    return;
  }

  send(ws, {
    type: 'git.action_result',
    payload: { action: 'discard', ok: true, paths: originals },
  });
  await Promise.all([handleGitChanges(ws, projectRoot), handleGitInfo(ws, projectRoot)]);
}

export async function handleGitCommit(
  ws: WebSocket,
  projectRoot: string,
  message: string,
): Promise<void> {
  const cwd = projectRoot || undefined;
  const trimmed = typeof message === 'string' ? message.trim() : '';
  if (!trimmed) {
    send(ws, {
      type: 'git.action_result',
      payload: { action: 'commit', ok: false, error: 'Commit message cannot be empty' },
    });
    return;
  }

  // Commit the index as staged. A pathspec (`-- .`) would switch git to
  // `--only`, committing every modified tracked file's working-tree content
  // whether or not it was staged. Containment for a subdirectory project is
  // kept by refusing staged changes outside it instead.
  const prefix = await currentRepoPrefix(projectRoot);
  if (prefix) {
    const staged = await execGit(cwd, ['diff', '--cached', '--name-only', '-z']);
    const outside = staged.stdout.split('\0').filter((p) => p && !p.startsWith(prefix));
    if (!staged.ok || outside.length > 0) {
      send(ws, {
        type: 'git.action_result',
        payload: {
          action: 'commit',
          ok: false,
          error: staged.ok
            ? `Staged changes outside this project: ${outside.slice(0, 5).join(', ')}`
            : staged.stderr || staged.error || 'git diff --cached failed',
        },
      });
      return;
    }
  }
  const res = await execGit(cwd, ['commit', '-m', trimmed]);
  if (!res.ok) {
    send(ws, {
      type: 'git.action_result',
      payload: {
        action: 'commit',
        ok: false,
        error: res.stderr || res.error || 'git commit failed',
      },
    });
    return;
  }

  send(ws, {
    type: 'git.action_result',
    payload: { action: 'commit', ok: true, message: trimmed },
  });
  await Promise.all([handleGitChanges(ws, projectRoot), handleGitInfo(ws, projectRoot)]);
}
export { handleGitCommitDetail, handleGitCommitFileDiff, handleGitHistory } from './git-history.js';
export { repoRelativePrefix } from './git-paths.js';
