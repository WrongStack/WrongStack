import { open, readdir } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import { compileGlobMatcher, DEFAULT_WALK_IGNORE_DIRS } from '@wrongstack/core/utils';

export const DEFAULT_EXCLUDE_PATTERNS = [...DEFAULT_WALK_IGNORE_DIRS];

/**
 * Bytes to read per requested UTF-16 code unit.
 *
 * The worst ratio is a 3-byte UTF-8 sequence (e.g. CJK), which decodes to a
 * single unit; 4-byte sequences cost more bytes but yield a surrogate pair, so
 * they are only 2 bytes per unit. Four therefore always over-reads slightly
 * rather than coming up short.
 */
const MAX_BYTES_PER_UTF16_UNIT = 4;

/**
 * Hard ceiling on `maxChars` accepted by `readFileHead`. The byte buffer is
 * sized as `maxChars * MAX_BYTES_PER_UTF16_UNIT`, so an unbounded `maxChars`
 * (e.g. `Number.MAX_SAFE_INTEGER` from a buggy caller) would make
 * `Buffer.allocUnsafe` allocate gigabytes and OOM the process. Internal callers
 * are capped at 2000 / 1000 chars, so 1 MiB of code units (→ ≤ 4 MiB bytes) is
 * a generous headroom that no legitimate caller approaches. Anything beyond
 * this is treated as a programming error and rejected loudly.
 */
const MAX_FILE_HEAD_CHARS = 1024 * 1024;

/**
 * Read at most the first `maxChars` UTF-16 code units of a file.
 *
 * Scan prompts only ever include a short head of each file, but reading the
 * whole file first meant a single minified bundle or lockfile pulled its full
 * size into memory just to have all but a couple of kilobytes thrown away.
 * Reading a bounded prefix caps that cost at the amount actually used.
 *
 * The limit counts code units so the result matches the `String.slice` this
 * replaced. The read itself is byte-bounded, so a multi-byte sequence can
 * straddle the end of the buffer; `StringDecoder` withholds that partial
 * sequence instead of emitting a replacement character.
 *
 * @throws RangeError when `maxChars` is not a non-negative integer or exceeds
 *   {@link MAX_FILE_HEAD_CHARS}. The ceiling exists to prevent a hostile or
 *   buggy caller from forcing a multi-gigabyte allocation through
 *   `Buffer.allocUnsafe`.
 */
export async function readFileHead(filePath: string, maxChars: number): Promise<string> {
  if (
    !Number.isFinite(maxChars) ||
    !Number.isInteger(maxChars) ||
    maxChars < 0 ||
    maxChars > MAX_FILE_HEAD_CHARS
  ) {
    throw new RangeError(
      `readFileHead: maxChars must be an integer in [0, ${MAX_FILE_HEAD_CHARS}], got ${maxChars}`,
    );
  }
  const handle = await open(filePath, 'r');
  try {
    const buffer = Buffer.allocUnsafe(maxChars * MAX_BYTES_PER_UTF16_UNIT);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    const decoded = new StringDecoder('utf8').write(buffer.subarray(0, bytesRead));
    if (decoded.length <= maxChars) return decoded;
    // Never end the head on half of a surrogate pair: a lone unit is ill-formed
    // and this text is scanned, reported and shown as the file's preview.
    let end = maxChars;
    const last = decoded.charCodeAt(end - 1);
    if (last >= 0xd800 && last <= 0xdbff) end -= 1;
    return decoded.slice(0, end);
  } finally {
    await handle.close();
  }
}

export interface GatherFilesOptions {
  root: string;
  extensions: string[];
  /**
   * Globs matched against the root-relative path, for targets an extension
   * cannot express (a `Gemfile`, `requirements*.txt` in any directory). A file
   * is gathered when its extension OR one of these matches; with neither
   * given, every file is gathered.
   */
  includePatterns?: string[] | undefined;
  maxDepth: number;
  excludePatterns?: string[] | undefined;
  excludeHidden?: boolean | undefined;
}

/** Whole-path matcher for one normalised glob. */
interface GlobMatcher {
  test(input: string): boolean;
}

/**
 * Normalise a caller- or model-supplied glob to this module's dialect.
 *
 * `*`, `**`, `**\/` and `?` are wildcards; every other character is literal —
 * in particular `[`/`]` are NOT a character class here.
 */
function normalizeGlobPattern(pattern: string): string {
  return pattern
    .replace(/\\/g, '/')
    .replace(/^(\.\/|\/)+/, '')
    .replace(/\/+$/, '')
    .replace(/(?:\*\*\/)+/g, '**/');
}

/**
 * Matching runs on `@wrongstack/core`'s linear NFA rather than a backtracking
 * `RegExp`.
 *
 * Compiling `*` to `[^/]*` and `**` to `.*` under `^(?:…)$` is catastrophic on
 * repeated wildcards: `'*a'.repeat(5)` — a 9-character glob — needed 10.9 s
 * against a 256-character non-matching path, and one wildcard fewer 142 ms, so
 * the cost is exponential in the pattern. V8's regex engine is uninterruptible,
 * so the whole process wedges. These globs come from generated skill
 * `targetFiles` (model output) and caller-supplied `excludePaths`, and the same
 * case is reachable through the public `gatherFiles` `includePatterns`. The
 * shared linear matcher answers it in ~1 ms.
 */
const GLOB_MATCHER_CACHE = new Map<string, GlobMatcher>();

/**
 * Never matches — used when a pattern is too long for the shared compiler.
 * That is the safe direction here: an exclude then excludes nothing and an
 * include includes nothing, so the scan still runs and still scans nothing it
 * was not asked to.
 */
const NEVER_MATCH: GlobMatcher = { test: () => false };

function getGlobMatcher(pattern: string): GlobMatcher {
  const cached = GLOB_MATCHER_CACHE.get(pattern);
  if (cached) return cached;
  const normalized = normalizeGlobPattern(pattern);
  let matcher: GlobMatcher;
  try {
    // `[[]` spells a literal `[`: the shared parser starts a character class
    // at `[`, while this dialect has no classes, so the two must not be
    // confused. A bare `]` is already literal there.
    matcher = compileGlobMatcher(normalized.replace(/\[/g, '[[]'), false, true);
  } catch {
    matcher = NEVER_MATCH;
  }
  GLOB_MATCHER_CACHE.set(pattern, matcher);
  return matcher;
}

export function shouldExcludeDir(
  name: string,
  relativePath: string,
  excludePatterns: string[] = DEFAULT_EXCLUDE_PATTERNS,
  excludeHidden = false,
): boolean {
  if (excludeHidden && name.startsWith('.')) return true;

  const normalizedPath = relativePath.includes('\\')
    ? relativePath.replace(/\\/g, '/')
    : relativePath;
  return excludePatterns.some((rawPattern) => {
    const hasLeadingSlash =
      rawPattern.startsWith('/') ||
      rawPattern.startsWith('\\') ||
      rawPattern.startsWith('./') ||
      rawPattern.startsWith('.\\');
    const pattern = rawPattern
      .replace(/\\/g, '/')
      .replace(/^(\.\/|\/)+/, '')
      .replace(/\/+$/, '');
    if (!pattern) return false;
    if (
      !hasLeadingSlash &&
      !pattern.includes('*') &&
      !pattern.includes('?') &&
      !pattern.includes('/')
    ) {
      return name === pattern;
    }
    const matcher = getGlobMatcher(pattern);
    return matcher.test(normalizedPath) || matcher.test(`${normalizedPath}/`);
  });
}

export function shouldExcludeFile(
  name: string,
  relativePath: string,
  excludePatterns: string[] = DEFAULT_EXCLUDE_PATTERNS,
  excludeHidden = false,
): boolean {
  if (excludeHidden && name.startsWith('.') && !name.startsWith('.env') && name !== '.npmrc') {
    return true;
  }

  const normalizedPath = relativePath.includes('\\')
    ? relativePath.replace(/\\/g, '/')
    : relativePath;
  return excludePatterns.some((rawPattern) => {
    const hasLeadingSlash =
      rawPattern.startsWith('/') ||
      rawPattern.startsWith('\\') ||
      rawPattern.startsWith('./') ||
      rawPattern.startsWith('.\\');
    const pattern = rawPattern
      .replace(/\\/g, '/')
      .replace(/^(\.\/|\/)+/, '')
      .replace(/\/+$/, '');
    if (!pattern) return false;
    if (
      !hasLeadingSlash &&
      !pattern.includes('*') &&
      !pattern.includes('?') &&
      !pattern.includes('/')
    ) {
      return name === pattern;
    }
    const matcher = getGlobMatcher(pattern);
    return matcher.test(normalizedPath);
  });
}

export async function gatherFiles(options: GatherFilesOptions): Promise<string[]> {
  const extensions = [
    ...new Set(
      options.extensions
        .filter((extension) => typeof extension === 'string' && extension.trim().length > 0)
        .map((extension) => {
          const lower = extension.toLowerCase().trim();
          return lower.startsWith('.') ? lower : `.${lower}`;
        }),
    ),
  ];
  const includeMatchers = (options.includePatterns ?? []).map(getGlobMatcher);
  const unrestricted = extensions.length === 0 && includeMatchers.length === 0;
  const maxDepth =
    Number.isFinite(options.maxDepth) && options.maxDepth >= 0 ? Math.floor(options.maxDepth) : 0;
  const files: string[] = [];

  async function visit(directory: string, currentDepth: number): Promise<void> {
    if (currentDepth > maxDepth) return;

    try {
      const entries = await readdir(directory, { withFileTypes: true });
      entries.sort((left, right) => left.name.localeCompare(right.name));

      for (const entry of entries) {
        const fullPath = join(directory, entry.name);
        if (entry.isDirectory()) {
          const relativeDirectory = relative(options.root, fullPath).replace(/\\/g, '/');
          if (
            shouldExcludeDir(
              entry.name,
              relativeDirectory,
              options.excludePatterns,
              options.excludeHidden,
            )
          ) {
            continue;
          }
          await visit(fullPath, currentDepth + 1);
        } else if (entry.isFile()) {
          const relativeFilePath = relative(options.root, fullPath).replace(/\\/g, '/');
          if (
            shouldExcludeFile(
              entry.name,
              relativeFilePath,
              options.excludePatterns,
              options.excludeHidden,
            )
          ) {
            continue;
          }
          if (
            unrestricted ||
            extensions.some((extension) => {
              const lowerName = entry.name.toLowerCase();
              return (
                lowerName.endsWith(extension) ||
                (extension === '.env' && lowerName.startsWith('.env'))
              );
            }) ||
            includeMatchers.some((matcher) => matcher.test(relativeFilePath))
          ) {
            files.push(fullPath);
          }
        }
      }
    } catch {
      // Inaccessible directories are intentionally skipped.
    }
  }

  await visit(options.root, 0);
  return files;
}
