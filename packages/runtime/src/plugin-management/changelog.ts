import * as fs from 'node:fs/promises';
import * as path from 'node:path';

const DEFAULT_CHANGELOG_NAMES = [
  'CHANGELOG.md',
  'changelog.md',
  'HISTORY.md',
  'CHANGES.md',
] as const;
const MAX_CHANGELOG_READ_BYTES = 64 * 1024;
const DEFAULT_MAX_LINES = 24;

export interface PluginChangelogOptions {
  /** Previous installed version; when set, only newer sections are returned. */
  fromVersion?: string | undefined;
  /** Newly installed version (for labeling / exact upper bound). */
  toVersion?: string | undefined;
  /** Maximum lines to return before truncating with a remainder marker. */
  maxLines?: number | undefined;
  /** Return the full changelog (still bounded by `maxLines`) instead of the latest section. */
  all?: boolean | undefined;
}

export interface PluginChangelogSummary {
  /** Resolved path to the changelog file inside the plugin package. */
  filePath: string;
  /** How the changelog path was discovered. */
  source: 'wrongstack' | 'pi' | 'manifest' | 'default';
  /** Package version from `package.json`, if present. */
  version?: string | undefined;
  /** Previous version passed in `opts.fromVersion`, if any. */
  fromVersion?: string | undefined;
  /** Extracted markdown excerpt ready for terminal/UI display. */
  excerpt: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeVersion(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim().replace(/^v/i, '');
  return trimmed.length > 0 ? trimmed : undefined;
}

function isInsideDirectory(rootDir: string, candidatePath: string): boolean {
  const rel = path.relative(rootDir, candidatePath);
  return rel !== '' && rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}

async function safeRealpath(target: string): Promise<string | undefined> {
  try {
    return await fs.realpath(target);
  } catch {
    return undefined;
  }
}

async function readPackageManifest(
  packageDir: string,
): Promise<Record<string, unknown> | undefined> {
  try {
    const raw = await fs.readFile(path.join(packageDir, 'package.json'), 'utf8');
    const parsed: unknown = JSON.parse(raw.replace(/^\uFEFF/, ''));
    return isRecord(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

/** Read the `version` field of an installed plugin package, or `undefined` if absent. */
export async function readInstalledPackageVersion(packageDir: string): Promise<string | undefined> {
  const manifest = await readPackageManifest(packageDir);
  return typeof manifest?.['version'] === 'string' && manifest['version'].trim().length > 0
    ? manifest['version'].trim()
    : undefined;
}

/**
 * Resolve a plugin package's changelog file safely within `packageDir`.
 *
 * Precedence:
 * 1. `package.json` → `wrongstack.changelogPath`
 * 2. `package.json` → `pi.changelogPath` (Pi ecosystem compatibility)
 * 3. `package.json` → `changelogPath`
 * 4. Standard root files (`CHANGELOG.md`, `changelog.md`, `HISTORY.md`, `CHANGES.md`)
 *
 * Paths escaping `packageDir` (via `..`, absolute paths, or symlinks) are rejected.
 */
export async function resolvePluginChangelogPath(
  packageDir: string,
): Promise<{ path: string; source: PluginChangelogSummary['source'] } | undefined> {
  const realRoot = await safeRealpath(packageDir);
  if (!realRoot) return undefined;

  const manifest = await readPackageManifest(packageDir);
  const candidates: Array<{ rel: string; source: PluginChangelogSummary['source'] }> = [];

  if (manifest) {
    const ws = isRecord(manifest['wrongstack']) ? manifest['wrongstack'] : undefined;
    const pi = isRecord(manifest['pi']) ? manifest['pi'] : undefined;
    if (typeof ws?.['changelogPath'] === 'string' && ws['changelogPath'].trim()) {
      candidates.push({ rel: ws['changelogPath'].trim(), source: 'wrongstack' });
    }
    if (typeof pi?.['changelogPath'] === 'string' && pi['changelogPath'].trim()) {
      candidates.push({ rel: pi['changelogPath'].trim(), source: 'pi' });
    }
    if (typeof manifest['changelogPath'] === 'string' && manifest['changelogPath'].trim()) {
      candidates.push({ rel: manifest['changelogPath'].trim(), source: 'manifest' });
    }
  }
  for (const name of DEFAULT_CHANGELOG_NAMES) {
    candidates.push({ rel: name, source: 'default' });
  }

  for (const candidate of candidates) {
    if (path.isAbsolute(candidate.rel)) continue;
    const resolved = path.resolve(realRoot, candidate.rel);
    if (!isInsideDirectory(realRoot, resolved)) continue;
    const realFile = await safeRealpath(resolved);
    if (!realFile || !isInsideDirectory(realRoot, realFile)) continue;
    try {
      const stat = await fs.stat(realFile);
      if (stat.isFile()) {
        return { path: realFile, source: candidate.source };
      }
    } catch {
      // Try next candidate.
    }
  }
  return undefined;
}

const VERSION_HEADING_RE = /^#{1,3}\s+(?:\[?v?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)\]?(?:\b|\s|$))/;

interface ChangelogSection {
  version: string;
  lines: string[];
}

function parseVersionSections(markdown: string): ChangelogSection[] {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const sections: ChangelogSection[] = [];
  let current: ChangelogSection | undefined;
  for (const line of lines) {
    const match = VERSION_HEADING_RE.exec(line.trim());
    if (match?.[1]) {
      current = { version: normalizeVersion(match[1]) ?? match[1], lines: [line.trimEnd()] };
      sections.push(current);
    } else if (current) {
      current.lines.push(line.trimEnd());
    }
  }
  return sections;
}

function trimBlankEdges(lines: string[]): string[] {
  let start = 0;
  let end = lines.length;
  while (start < end && lines[start]!.trim() === '') start++;
  while (end > start && lines[end - 1]!.trim() === '') end--;
  return lines.slice(start, end);
}

function clampLines(lines: string[], maxLines: number): string {
  const cleaned = trimBlankEdges(lines);
  if (cleaned.length === 0) return '';
  if (cleaned.length <= maxLines) return cleaned.join('\n');
  const remaining = cleaned.length - maxLines;
  return `${cleaned.slice(0, maxLines).join('\n')}\n… (+${remaining} more lines)`;
}

/**
 * Extract a concise changelog excerpt from markdown.
 *
 * - When `fromVersion` is provided, returns all sections newer than `fromVersion`.
 * - When `all` is true, returns from the top of the document (bounded by `maxLines`).
 * - Otherwise, returns the most recent version section (or the leading lines when
 *   no semver headings exist).
 */
export function extractChangelogHighlights(
  markdown: string,
  opts: PluginChangelogOptions = {},
): string {
  const rawMax = opts.maxLines;
  const maxLines =
    typeof rawMax === 'number' && Number.isFinite(rawMax)
      ? Math.max(1, Math.floor(rawMax))
      : DEFAULT_MAX_LINES;
  const normalizedFrom = normalizeVersion(opts.fromVersion);
  const sections = parseVersionSections(markdown);

  if (opts.all) {
    return clampLines(markdown.replace(/\r\n/g, '\n').split('\n'), maxLines);
  }

  if (sections.length === 0) {
    return clampLines(markdown.replace(/\r\n/g, '\n').split('\n'), maxLines);
  }

  if (normalizedFrom) {
    const selected: string[] = [];
    for (const section of sections) {
      if (section.version === normalizedFrom) break;
      if (selected.length > 0) selected.push('');
      selected.push(...trimBlankEdges(section.lines));
    }
    if (selected.length > 0) {
      return clampLines(selected, maxLines);
    }
    return '';
  }

  return clampLines(sections[0]!.lines, maxLines);
}

async function readFileBounded(filePath: string, maxBytes: number): Promise<string> {
  const handle = await fs.open(filePath, 'r');
  try {
    const buf = Buffer.alloc(maxBytes);
    const { bytesRead } = await handle.read(buf, 0, maxBytes, 0);
    return buf.subarray(0, bytesRead).toString('utf8');
  } finally {
    await handle.close();
  }
}

/**
 * Read and summarize a plugin package's changelog, bounded to 64 KB on disk.
 * Returns `undefined` when no changelog exists or no excerpt can be extracted.
 */
export async function readPluginChangelogSummary(
  packageDir: string,
  opts: PluginChangelogOptions = {},
): Promise<PluginChangelogSummary | undefined> {
  const resolved = await resolvePluginChangelogPath(packageDir);
  if (!resolved) return undefined;

  let raw: string;
  try {
    raw = await readFileBounded(resolved.path, MAX_CHANGELOG_READ_BYTES);
  } catch {
    return undefined;
  }
  const excerpt = extractChangelogHighlights(raw, opts);
  if (!excerpt) return undefined;

  const version = opts.toVersion ?? (await readInstalledPackageVersion(packageDir));
  return {
    filePath: resolved.path,
    source: resolved.source,
    ...(version ? { version } : {}),
    ...(opts.fromVersion ? { fromVersion: opts.fromVersion } : {}),
    excerpt,
  };
}
