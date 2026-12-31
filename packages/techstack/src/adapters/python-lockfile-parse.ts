import { normalizePypiName } from '../registry/purl.js';
import type { SourceType } from '../types.js';
import { stripBom, stripInlineComment } from './parse-utils.js';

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
    const json = JSON.parse(stripBom(content)) as Record<
      string,
      Record<string, { version?: string }>
    >;
    for (const section of ['default', 'develop']) {
      for (const [name, entry] of Object.entries(json[section] ?? {})) {
        if (typeof entry?.version !== 'string') continue;
        const pin = /^\s*={2,3}\s*([^\s,;=*<>~]+)\s*$/.exec(entry.version)?.[1];
        if (pin) versions.set(normalizePkgName(name), pin);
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
  let name: string | undefined;
  let version: string | undefined;
  let source: string | undefined;
  let section = '';
  const record = () => {
    if (!name || !version) return;
    const key = normalizePkgName(name);
    versions.set(key, version);
    const all = instances?.get(key) ?? [];
    if (!all.includes(version)) instances?.set(key, [...all, version]);
    if (source) sources?.set(key, pythonLockSourceType(source));
  };
  // Collect a complete package before publishing it. TOML keys have no fixed order.
  for (const raw of content.split('\n')) {
    const line = stripInlineComment(raw).trim();
    if (line.startsWith('[')) {
      section = line;
      if (section === '[[package]]') {
        record();
        name = undefined;
        version = undefined;
        source = undefined;
      }
      continue;
    }
    if (section === '[[package]]') {
      const field = /^(name|version)\s*=\s*(["'])([^"']+)\2/.exec(line);
      if (field?.[1] === 'name') name = field[3];
      else if (field?.[1] === 'version') version = field[3];
      else source = /^source\s*=\s*\{\s*([a-z-]+)\s*=/.exec(line)?.[1] ?? source;
    } else if (section === '[package.source]') {
      source = /^type\s*=\s*(["'])([a-z-]+)\1/.exec(line)?.[2] ?? source;
    }
  }
  record();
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
