import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseRange, satisfiesRange } from '../policy/resolver.js';
import { compareVersions } from '../policy/status.js';
import { requestWithRetry } from '../registry/http-fetch.js';
import type { Snapshot } from '../types.js';
import { findNpm } from './find-npm.js';
import { verifyParentUpgrades } from './native-resolution.js';

/** Bounds for the registry documents of one check: a solve needs the closure of a few packages. */
const MAX_DOCUMENTS = 200;
const MAX_DOCUMENT_BYTES = 24 * 1024 * 1024;

interface Packument {
  readonly name: string;
  readonly versions?: Record<string, { [section: string]: Record<string, string> | undefined }>;
}

function newestMatch(versions: readonly string[], range: string): string | undefined {
  try {
    const parsed = parseRange(range);
    let best: string | undefined;
    for (const version of versions)
      if (
        !version.includes('-') &&
        satisfiesRange(version, parsed) &&
        (!best || compareVersions(version, best) > 0)
      )
        best = version;
    return best;
  } catch {
    return undefined;
  }
}

/** Public registry documents of the proposed parents and of everything they can install. */
async function collectPackuments(
  starts: ReadonlyArray<readonly [name: string, range: string]>,
  signal?: AbortSignal,
): Promise<Map<string, unknown> | undefined> {
  const documents = new Map<string, Packument>();
  const seen = new Set<string>();
  let bytes = 0;
  let wave = [...starts];
  while (wave.length) {
    const missing = [...new Set(wave.map(([name]) => name))].filter((n) => !documents.has(n));
    if (documents.size + missing.length > MAX_DOCUMENTS) return undefined;
    for (let at = 0; at < missing.length; at += 6) {
      const batch = await Promise.all(
        missing.slice(at, at + 6).map(async (name) => {
          const response = await requestWithRetry({
            hostname: 'registry.npmjs.org',
            path: `/${name.replace('/', '%2F')}`,
            headers: { accept: 'application/vnd.npm.install-v1+json' },
            signal,
            timeoutMs: 15_000,
          });
          return [name, response] as const;
        }),
      );
      for (const [name, response] of batch) {
        if (response.statusCode !== 200) return undefined;
        bytes += response.body.length;
        if (bytes > MAX_DOCUMENT_BYTES) return undefined;
        documents.set(name, JSON.parse(response.body) as Packument);
      }
    }
    const next: Array<readonly [string, string]> = [];
    for (const [name, range] of wave) {
      const versions = documents.get(name)?.versions ?? {};
      const version = Object.hasOwn(versions, range)
        ? range
        : newestMatch(Object.keys(versions), range);
      const key = `${name}@${version}`;
      if (!version || seen.has(key)) continue;
      seen.add(key);
      const manifest = versions[version];
      for (const section of ['dependencies', 'optionalDependencies', 'peerDependencies'])
        next.push(...Object.entries(manifest?.[section] ?? {}));
    }
    wave = next;
  }
  return documents;
}

/**
 * Check the proposed parent upgrades of an npm project with the npm of this machine. Only a
 * project with a package-lock.json and at least one proposal needs it. Without npm or a complete
 * set of registry documents the proposals keep their published-edge proof and stay unverified.
 */
export async function verifyWithHostNpm(
  snapshot: Snapshot,
  options: { readonly node?: string | undefined; readonly path?: string | undefined } = {},
  signal?: AbortSignal,
): Promise<Snapshot> {
  const parents = new Map(snapshot.dependencies.map((row) => [row.id, row.name]));
  const starts = snapshot.dependencies.flatMap((row) =>
    row.ecosystem !== 'npm'
      ? []
      : (row.parentCorrections ?? []).flatMap((fix) => {
          const name = parents.get(fix.parentId);
          return name ? [[name, fix.parentVersion] as const] : [];
        }),
  );
  if (!starts.length || !existsSync(join(snapshot.targetRoot, 'package-lock.json')))
    return snapshot;
  let scratchRoot: string | undefined;
  try {
    const tools = await findNpm(snapshot.targetRoot, options.path);
    const packuments = tools && (await collectPackuments(starts, signal));
    if (!packuments) return snapshot;
    scratchRoot = await mkdtemp(join(tmpdir(), 'wrongstack-npm-check-'));
    return await verifyParentUpgrades(
      snapshot,
      {
        ...tools,
        scratchRoot,
        packuments,
        ...(options.node ? { nodeVersion: `${options.node}.0.0`.split('.', 3).join('.') } : {}),
        timeoutMs: 15_000,
      },
      signal,
    );
  } catch (error) {
    if (signal?.aborted) throw error;
    return snapshot;
  } finally {
    if (scratchRoot) await rm(scratchRoot, { recursive: true, force: true, maxRetries: 3 });
  }
}
