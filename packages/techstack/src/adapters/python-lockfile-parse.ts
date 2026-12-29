import { normalizePypiName } from '../registry/purl.js';
import type { SourceType } from '../types.js';

export function parseRequirementsLockVersions(content: string): Map<string, string> {
  const versions = new Map<string, string>();
  for (const raw of content.replace(/\\\r?\n/g, ' ').split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || line.startsWith('-')) continue;
    // Extras sit between the name and the pin (`Django[argon2]==4.2.0`).
    // Only a whole `==` (or `===`) version is a pin: `==4.2.*` is a range, and a
    // further clause (`==2.31.0,!=2.31.1`) is not part of the version.
    const match = line.match(
      /^([a-zA-Z0-9][a-zA-Z0-9._-]*)(?:\[[^\]]*\])?\s*={2,3}\s*([^\s;#,=*]+)(?![^\s;#,])/,
    );
    if (match?.[1] && match[2]) versions.set(normalizePkgName(match[1]), match[2]);
  }
  return versions;
}

export function parsePipfileLock(content: string): Map<string, string> {
  const versions = new Map<string, string>();
  try {
    const json = JSON.parse(content) as Record<string, Record<string, { version?: string }>>;
    for (const section of ['default', 'develop']) {
      for (const [name, entry] of Object.entries(json[section] ?? {})) {
        if (entry.version?.startsWith('=='))
          versions.set(normalizePkgName(name), entry.version.slice(2));
      }
    }
  } catch {
    // Malformed lockfile.
  }
  return versions;
}

/**
 * Parse poetry.lock to extract resolved versions.
 * Format:
 * [[package]]
 * name = "flask"
 * version = "3.0.3"
 */
export function parsePoetryLock(
  content: string,
  sources?: Map<string, SourceType>,
  /** Every version of each package: uv locks one per resolution fork. */
  instances?: Map<string, string[]>,
): Map<string, string> {
  const versions = new Map<string, string>();
  let currentName: string | undefined;
  // The package whose name/version were last recorded: its source key follows.
  let recorded: string | undefined;
  let inPoetrySource = false;
  for (const raw of content.split('\n')) {
    const line = raw.trim();
    if (line.startsWith('[')) inPoetrySource = line === '[package.source]';
    // A new entry owns the keys that follow. uv omits `version` for a
    // dynamic-version project, so without this reset that entry's
    // `source = { editable = "." }` was filed under the PREVIOUS package.
    if (line === '[[package]]') {
      currentName = undefined;
      recorded = undefined;
    }
    const nameMatch = line.match(/^name\s*=\s*"([^"]+)"/);
    if (nameMatch) {
      currentName = nameMatch[1]!;
      continue;
    }
    const versionMatch = line.match(/^version\s*=\s*"([^"]+)"/);
    if (versionMatch && currentName) {
      recorded = normalizePkgName(currentName);
      versions.set(recorded, versionMatch[1]!);
      const all = instances?.get(recorded) ?? [];
      if (!all.includes(versionMatch[1]!)) instances?.set(recorded, [...all, versionMatch[1]!]);
      currentName = undefined;
      continue;
    }
    if (!sources || !recorded) continue;
    // uv.lock: `source = { registry = "…" }` / `{ editable = "." }` / `{ git = … }`.
    const uvSource = /^source\s*=\s*\{\s*([a-z-]+)\s*=/.exec(line)?.[1];
    // poetry.lock: `[package.source]` table with `type = "git" | "directory" | …`.
    const poetryType = inPoetrySource ? /^type\s*=\s*"([^"]+)"/.exec(line)?.[1] : undefined;
    const kind = uvSource ?? poetryType;
    if (kind) sources.set(recorded, pythonLockSourceType(kind));
  }
  return versions;
}

/**
 * Source kind of a uv/poetry lock entry. Only an index (`registry`; poetry's
 * `legacy`/`pypi` alternate indexes) serves a PyPI-style release; the project
 * itself and workspace members are `editable`/`virtual`, path deps
 * `directory`/`path`/`file`, and a bare `url` archive is no registry release.
 */
function pythonLockSourceType(kind: string): SourceType {
  if (kind === 'registry' || kind === 'legacy' || kind === 'pypi') return 'registry';
  if (kind === 'git') return 'git';
  if (kind === 'url') return 'unknown';
  return 'path';
}

/**
 * Canonical Python package identity, per PEP 503.
 *
 * Delegates to the package's single PyPI canonicalizer so the key used for
 * dedupe and lockfile resolution is byte-identical to the name embedded in the
 * purl. The previous local copy lowercased and mapped `_` → `-` but left `.`
 * untouched and never collapsed a run, so `zope.interface` and `zope-interface`
 * — one package — were treated as two: a duplicate inventory row, a lost
 * lockfile version, and a non-canonical purl OSV can never match.
 */
export function normalizePkgName(name: string): string {
  return normalizePypiName(name);
}
