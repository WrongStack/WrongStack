import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type { Tool } from '@wrongstack/contracts/types';
import { ToolValidationError } from '@wrongstack/contracts/types';
import { compilePathGlob, DEFAULT_WALK_IGNORE_DIRS } from '@wrongstack/core/utils';
import { mapWithConcurrency } from './_concurrency.js';
import { expandBraceAlternation } from './_glob-braces.js';
import { assertRealInsideRoot, makeRootRelativizer, safeResolveReal } from './_util.js';
import { loadGitignoreMatcher } from './codebase-index/gitignore.js';

export interface GlobInput {
  pattern: string;
  path?: string | undefined;
  limit?: number | undefined;
}

export interface GlobOutput {
  files: string[];
  truncated: boolean;
}

/** Set-backed for O(1) `has()` in the per-entry walk loop. */
const DEFAULT_IGNORE: ReadonlySet<string> = new Set(DEFAULT_WALK_IGNORE_DIRS);
const WALK_CONCURRENCY = 16;

export const globTool: Tool<GlobInput, GlobOutput> = {
  outputSchema: {
    type: 'object',
    properties: {
      files: { type: 'array', items: { type: 'string' } },
      truncated: { type: 'boolean' },
    },
    required: ['files', 'truncated'],
  },
  name: 'glob',
  category: 'Filesystem',
  toolflow: {
    example: 'await tools.data.glob({ pattern: "packages/*/src/**/*.ts", limit: 50 })',
  },
  description:
    'Find files by path pattern. Results are sorted by modification time, newest first, ' +
    'so when the list is truncated at `limit` it is the oldest files that are dropped (recency-biased). ' +
    'Use index-backed `codebase-search` first for code symbols or concepts when it is live.',
  usageHint:
    'PATH DISCOVERY AND SEARCH SCOPING:\n\n' +
    '- When `codebase-search` is live, use it first for code concepts; use `glob` for filenames, path patterns, and non-indexed files.\n' +
    '- Combine with `path` and `limit`.\n' +
    '- Default ignores common build/dependency directories.\n' +
    '- Returned paths are relative to the project root.\n' +
    'Much more efficient than shell `find` for most use cases inside the agent.',
  selection: {
    doNotUseWhen: 'you need to search inside file contents.',
    useInstead: ['grep'],
  },
  permission: 'auto',
  mutating: false,
  capabilities: ['fs.read'],
  icon: 'folder',
  maxOutputBytes: 65_536,
  timeoutMs: 15_000,
  inputSchema: {
    type: 'object',
    properties: {
      pattern: {
        type: 'string',
        description: 'Glob pattern to match (e.g. "**/*.ts", "src/**").',
      },
      path: {
        type: 'string',
        description: 'Base directory to search from (defaults to project root).',
      },
      limit: {
        type: 'integer',
        minimum: 1,
        maximum: 5000,
        description:
          'Maximum number of results to return (default 1000, max 5000). Results are sorted by ' +
          'mtime descending, so truncation keeps the most recently modified files.',
      },
    },
    required: ['pattern'],
  },
  async execute(input, ctx, opts) {
    if (!input?.pattern || typeof input.pattern !== 'string' || !input.pattern.trim()) {
      throw new ToolValidationError({
        message: 'glob: pattern is required and cannot be empty',
        field: 'pattern',
      });
    }
    const signal = opts?.signal ?? ctx?.signal;
    if (signal?.aborted) {
      return { files: [], truncated: true };
    }
    // `safeResolveReal` validates that the input base — even if symlinked —
    // resolves to a real path inside the project root (or `~/.wrongstack`).
    // Throws on escape, matching how single-file tools (`read`, `edit`,
    // `write`) reject out-of-root paths: the caller named the base explicitly.
    // The documented default base is the PROJECT ROOT, not the process or
    // session cwd: `cwd` is only the root by coincidence (a server started
    // elsewhere, a nested working dir from worktrees / set_working_dir), and
    // — unlike an explicit `path` — it never passed safeResolveReal's
    // containment check, so defaulting to it walked and reported files
    // outside the project. Started in a subdirectory, it silently searched
    // that subdirectory alone.
    const root = ctx.projectRoot || ctx.cwd;
    const base = input.path ? await safeResolveReal(input.path, ctx) : root;
    if (input.path) {
      // A missing base used to walk nothing and return `files: []` — a
      // misleading "no matches" for what is really a wrong path.
      const baseStat = await fs.stat(base).catch(() => null);
      if (!baseStat) {
        throw new ToolValidationError({
          message: `glob: path "${input.path}" does not exist`,
          field: 'path',
          context: { contract: false },
        });
      }
      if (!baseStat.isDirectory()) {
        throw new ToolValidationError({
          message: `glob: path "${input.path}" is not a directory`,
          field: 'path',
          context: { contract: false },
        });
      }
    }
    const rawLimit =
      typeof input.limit === 'number' && !Number.isNaN(input.limit) ? input.limit : 1000;
    const limit = Math.max(1, Math.min(Math.floor(rawLimit), 5000));

    // Full gitignore semantics (globs, anchors, negation, dir-only rules)
    // rooted at the walk base — a project whose build output isn't in the
    // static DEFAULT_IGNORE list would otherwise be walked in full.
    const isGitIgnored = await loadGitignoreMatcher(base);
    // `**/*.{ts,tsx}` alternates; core path globs read braces literally.
    const globs = expandBraceAlternation(input.pattern).map((g) => compilePathGlob(g));
    // The compiled globs are global regexes: reset `lastIndex` before EACH test
    // or the next one resumes mid-string and misses.
    const matchesGlob = (subject: string): boolean =>
      globs.some((re) => {
        re.lastIndex = 0;
        return re.test(subject);
      });

    const results: { rel: string; mtime: number }[] = [];
    let truncated = false;
    // `results` is kept as a binary MIN-heap keyed by mtime. Once it holds
    // `limit` entries, each further match compares against the root in O(1)
    // and, only when strictly newer, replaces it and sifts down in
    // O(log limit). The previous code rescanned all `limit` entries for every
    // additional match — O(matches x limit), which dominated the walk's CPU on
    // large trees (~75M comparisons for 20k matches at limit=5000).
    const siftUp = (start: number): void => {
      let i = start;
      while (i > 0) {
        const parent = (i - 1) >> 1;
        if (results[parent]!.mtime <= results[i]!.mtime) return;
        const tmp = results[i]!;
        results[i] = results[parent]!;
        results[parent] = tmp;
        i = parent;
      }
    };
    const siftDown = (start: number): void => {
      let i = start;
      for (;;) {
        const left = i * 2 + 1;
        const right = left + 1;
        let smallest = i;
        if (left < results.length && results[left]!.mtime < results[smallest]!.mtime) {
          smallest = left;
        }
        if (right < results.length && results[right]!.mtime < results[smallest]!.mtime) {
          smallest = right;
        }
        if (smallest === i) return;
        const tmp = results[i]!;
        results[i] = results[smallest]!;
        results[smallest] = tmp;
        i = smallest;
      }
    };
    const pushResult = async (full: string): Promise<void> => {
      if (signal?.aborted) {
        truncated = true;
        return;
      }
      try {
        const st = await fs.stat(full);
        if (signal?.aborted) {
          truncated = true;
          return;
        }
        const entry = { rel: full, mtime: st.mtimeMs };
        if (results.length < limit) {
          results.push(entry);
          siftUp(results.length - 1);
          return;
        }
        truncated = true;
        // Not newer than the oldest retained file — nothing to keep.
        if (st.mtimeMs <= results[0]!.mtime) return;
        results[0] = entry;
        siftDown(0);
      } catch {
        // skip stat error
      }
    };
    const walk = async (
      dir: string,
      relPrefix: string,
      ancestors: ReadonlySet<string> = new Set(),
    ): Promise<void> => {
      // Abort check per directory: a huge tree walk must stop promptly on
      // Ctrl+C instead of running to completion with a discarded result.
      if (signal?.aborted) {
        truncated = true;
        return;
      }
      const realDir = await fs.realpath(dir).catch(() => dir);
      // Only an ancestor denotes a cycle. Sibling aliases are distinct paths
      // that may match different globs, even when they share a real directory.
      if (ancestors.has(realDir)) return;
      const nextAncestors = new Set(ancestors);
      nextAncestors.add(realDir);
      let entries: import('node:fs').Dirent[];
      try {
        entries = await fs.readdir(dir, { withFileTypes: true });
      } catch {
        return;
      }
      const subdirs: Array<{ full: string; rel: string }> = [];
      const matchedFiles: string[] = [];
      for (const e of entries) {
        const name = e.name;
        if (DEFAULT_IGNORE.has(name)) continue;
        const rel = relPrefix ? `${relPrefix}/${name}` : name;
        const full = path.join(dir, name);
        if (e.isDirectory()) {
          if (isGitIgnored(rel, true)) continue;
          subdirs.push({ full, rel });
        } else if (e.isFile()) {
          if (isGitIgnored(rel, false)) continue;
          if (matchesGlob(rel) || matchesGlob(name)) {
            matchedFiles.push(full);
          }
        } else if (e.isSymbolicLink()) {
          try {
            const st = await fs.stat(full);
            if (st.isDirectory()) {
              if (isGitIgnored(rel, true)) continue;
              // CWE-59 containment: a symlink inside the workspace can point
              // outside it. Before recursing into it (or including the
              // resolved file in results), realpath the symlink and verify
              // its target is still inside the project root. Skip silently
              // on escape so a single bad symlink doesn't poison the whole
              // walk.
              const real = await fs.realpath(full);
              await assertRealInsideRoot(real, ctx);
              subdirs.push({ full, rel });
            } else if (st.isFile()) {
              if (isGitIgnored(rel, false)) continue;
              const real = await fs.realpath(full);
              await assertRealInsideRoot(real, ctx);
              if (matchesGlob(rel) || matchesGlob(name)) matchedFiles.push(full);
            }
          } catch {
            // Skip broken symlink, stat error, OR out-of-root target. All
            // three should fail the walk without aborting the whole search.
          }
        }
        if (signal?.aborted) return;
      }
      await mapWithConcurrency(matchedFiles, WALK_CONCURRENCY, pushResult);
      await mapWithConcurrency(subdirs, WALK_CONCURRENCY, ({ full, rel }) =>
        walk(full, rel, nextAncestors),
      );
    };
    await walk(base, '');
    results.sort((a, b) => b.mtime - a.mtime);
    // Emit project-root-relative paths: the absolute prefix repeats on every
    // one of up to 5000 result lines and carries no information the agent
    // does not already have. Anything outside the root (`~/.wrongstack`)
    // stays absolute — see `makeRootRelativizer`.
    const relativize = makeRootRelativizer(root);
    return { files: results.map((r) => relativize(r.rel)), truncated };
  },
};
