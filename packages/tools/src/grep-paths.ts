import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { ToolValidationError } from '@wrongstack/contracts/types';
import type { Context } from '@wrongstack/core/agent';
import { expandBraceAlternation } from './_glob-braces.js';
import { safeResolveReal } from './_util.js';
import { DEFAULT_IGNORE } from './grep-types.js';

/**
 * Shell-style `path` input for grep: `packages/{runtime,cli}/src`,
 * `packages/*\/src`. Models write these the way they would in a shell, and a
 * literal lookup answered `path "…" does not exist` — a dead end for what is
 * a perfectly clear scope. The tool now expands the path into concrete search
 * roots and searches each one.
 *
 * A literal path that exists always wins: `{` `}` `*` `?` `[` are legal in file
 * names. Only comma-bearing brace groups alternate (same rule as `glob`), and
 * `*` / `?` / `[…]` match within ONE segment — `**` is refused with a pointer
 * to the `glob` argument, which is the depth-aware filter.
 */
const MAX_SEARCH_ROOTS = 64;
/**
 * Bound on directories matched by a wildcard segment that a later segment
 * still filters (`packages/*` in `packages/*\/src`). The root budget cannot
 * apply there: most of those prefixes have no `src`, and capping them first
 * dropped real roots that sort late.
 */
const MAX_INTERMEDIATE_MATCHES = 1024;
const WILDCARD = /[*?[]/;

export function hasPathPattern(p: string): boolean {
  return WILDCARD.test(p) || expandBraceAlternation(p, 2).length > 1;
}

/**
 * The paths of a list such as `src,tests` or `src tests`. Commas inside braces
 * belong to the alternation. A space is legal in a file name, so it separates
 * paths only when every part exists.
 */
async function splitPathList(rawPath: string, ctx: Context): Promise<string[]> {
  const byComma: string[] = [];
  let depth = 0;
  let current = '';
  for (const c of rawPath) {
    if (c === '{') depth += 1;
    else if (c === '}') depth = Math.max(0, depth - 1);
    if (c === ',' && depth === 0) {
      byComma.push(current);
      current = '';
    } else current += c;
  }
  byComma.push(current);
  const parts = byComma.map((part) => part.trim()).filter(Boolean);
  if (parts.length > 1) return parts;
  const words = rawPath.trim().split(/\s+/);
  if (words.length < 2 || words.length > MAX_SEARCH_ROOTS) return [rawPath];
  const found = await Promise.all(
    words.map((word) => fs.stat(path.resolve(ctx.cwd, word)).catch(() => null)),
  );
  return found.every(Boolean) ? words : [rawPath];
}

function segmentMatcher(segment: string): RegExp {
  let src = '';
  for (let i = 0; i < segment.length; i++) {
    const c = segment[i] as string;
    if (c === '*') src += '[^/\\\\]*';
    else if (c === '?') src += '[^/\\\\]';
    else if (c === '[') {
      const close = segment.indexOf(']', i + 1);
      if (close === -1) {
        src += '\\[';
        continue;
      }
      let body = segment.slice(i + 1, close);
      if (body.startsWith('!')) body = `^${body.slice(1)}`;
      src += `[${body.replace(/\\/g, '\\\\')}]`;
      i = close;
    } else src += c.replace(/[.+^${}()|\\]/g, '\\$&');
  }
  try {
    return new RegExp(`^${src}$`, process.platform === 'win32' ? 'i' : '');
  } catch {
    throw new ToolValidationError({
      message: `grep: invalid wildcard segment "${segment}" in path`,
      field: 'path',
      context: { contract: false },
    });
  }
}

async function isInside(candidate: string, ctx: Context): Promise<boolean> {
  return await safeResolveReal(candidate, ctx).then(
    () => true,
    () => false,
  );
}

/** Expand one brace-free candidate's wildcard segments against the disk. */
async function expandWildcards(
  candidate: string,
  ctx: Context,
  budget: number,
): Promise<{ roots: string[]; hitCap: boolean }> {
  const segments = candidate.split(/[\\/]+/);
  if (segments.some((s) => s === '**')) {
    throw new ToolValidationError({
      message:
        'grep: `**` is not supported in `path`; pass the base directory as `path` and the recursive pattern as `glob` (e.g. path: "packages", glob: "**/src/**/*.ts")',
      field: 'path',
      context: { contract: false },
    });
  }
  let prefixes: string[] = [path.isAbsolute(candidate) ? '' : '.'];
  const absolute = path.isAbsolute(candidate);
  let lastWildcard = -1;
  segments.forEach((s, i) => {
    if (WILDCARD.test(s)) lastWildcard = i;
  });
  // Every wildcard level stops at its limit, so a full level means matching
  // entries were left unexpanded. The caller's roots would then be silently
  // incomplete ("not found" for an existing file), so report it.
  let hitCap = false;
  for (let i = 0; i < segments.length; i++) {
    const segment = segments[i] as string;
    if ((segment === '' || /^[a-zA-Z]:$/.test(segment)) && i === 0 && absolute) {
      prefixes = [path.parse(candidate).root];
      continue;
    }
    if (segment === '' || segment === '.') continue;
    if (!WILDCARD.test(segment)) {
      prefixes = prefixes.map((p) => (p ? path.join(p, segment) : segment));
      continue;
    }
    const matcher = segmentMatcher(segment);
    // At the last wildcard the literal tail is appended and only existing
    // paths count toward the root budget; earlier levels get their own bound.
    const isLast = i === lastWildcard;
    const tail = isLast ? segments.slice(i + 1).filter((s) => s !== '' && s !== '.') : [];
    const limit = isLast ? budget : MAX_INTERMEDIATE_MATCHES;
    const next: string[] = [];
    for (const prefix of prefixes) {
      const dir = path.resolve(ctx.cwd, prefix || '.');
      if (!(await isInside(dir, ctx))) continue;
      const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
      for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
        if (!matcher.test(entry.name)) continue;
        // A wildcard must not pull build output / VCS dirs back into scope.
        if (entry.isDirectory() && DEFAULT_IGNORE.has(entry.name)) continue;
        // Leading-dot entries only match a segment that spells the dot.
        if (entry.name.startsWith('.') && !segment.startsWith('.')) continue;
        const item = prefix ? path.join(prefix, entry.name) : entry.name;
        if (isLast) {
          const full = tail.length > 0 ? path.join(item, ...tail) : item;
          if (!(await fs.stat(path.resolve(ctx.cwd, full)).catch(() => null))) continue;
          if (next.length >= limit) {
            hitCap = true;
            break;
          }
          next.push(full);
        } else {
          if (next.length >= limit) {
            hitCap = true;
            break;
          }
          next.push(item);
        }
      }
      if (hitCap) break;
    }
    if (isLast) return { roots: next, hitCap };
    prefixes = next;
    if (prefixes.length === 0) break;
  }
  return { roots: prefixes, hitCap };
}

/**
 * Concrete search roots for `rawPath`, or `undefined` when the path needs no
 * expansion (no pattern syntax, or the literal path exists). Throws a
 * validation error naming the expansions when none of them exists.
 *
 * `truncated` is true when a root cap cut the expansion, so the returned roots
 * are a prefix of the real scope rather than the whole of it.
 */
export async function expandGrepPath(
  rawPath: string,
  ctx: Context,
): Promise<{ roots: string[]; truncated: boolean } | undefined> {
  if (!hasPathPattern(rawPath) && !/[,\s]/.test(rawPath)) return undefined;
  const literal = path.resolve(ctx.cwd, rawPath);
  if (await fs.stat(literal).catch(() => null)) return undefined;
  const listed = await splitPathList(rawPath, ctx);
  if (listed.length === 1 && !hasPathPattern(rawPath)) return undefined;

  const roots: string[] = [];
  const seen = new Set<string>();
  let truncated = false;
  const candidates = listed.flatMap((item) => expandBraceAlternation(item, MAX_SEARCH_ROOTS + 1));
  if (candidates.length > MAX_SEARCH_ROOTS) {
    truncated = true;
    candidates.length = MAX_SEARCH_ROOTS;
  }
  for (const candidate of candidates) {
    let expanded: string[];
    if (WILDCARD.test(candidate)) {
      const result = await expandWildcards(candidate, ctx, MAX_SEARCH_ROOTS - roots.length);
      expanded = result.roots;
      truncated ||= result.hitCap;
    } else {
      expanded = [candidate];
    }
    for (const item of expanded) {
      const key = path.resolve(ctx.cwd, item);
      if (seen.has(key)) continue;
      seen.add(key);
      if (!(await fs.stat(key).catch(() => null))) continue;
      if (roots.length >= MAX_SEARCH_ROOTS) return { roots, truncated: true };
      roots.push(item.split(path.sep).join('/'));
    }
  }
  if (roots.length === 0) {
    const shown = candidates.slice(0, 8).join(', ');
    throw new ToolValidationError({
      message: `grep: path "${rawPath}" matched no existing file or directory (tried: ${shown}${candidates.length > 8 ? ', …' : ''})`,
      field: 'path',
      context: { contract: false },
    });
  }
  return { roots, truncated };
}
