import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { RuntimeVersions } from '../registry/releases.js';

const exact = (text: unknown) =>
  typeof text === 'string' ? /^v?(\d+(?:\.\d+){0,2})$/.exec(text.trim())?.[1] : undefined;

/** The oldest version a range such as `>=20.9`, `^22` or `20 || 22` accepts. */
function oldest(range: unknown): string | undefined {
  if (typeof range !== 'string') return undefined;
  const starts = range.split('||').map((part) => {
    const first = /^\s*(>=|\^|~|=)?\s*v?(\d+(?:\.\d+){0,2})(?=$|\s|\.[x*])/.exec(part);
    return first?.[2];
  });
  if (!starts.length || !starts.every((version): version is string => !!version)) return undefined;
  return starts.sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))[0];
}

/**
 * The Node version the project says it runs on, never the one of this machine. Releases that
 * need a newer Node than the oldest supported one are then not offered as a fix.
 */
export async function declaredRuntimes(root: string): Promise<RuntimeVersions> {
  const read = (name: string) => readFile(join(root, name), 'utf8').catch(() => '');
  const [nvmrc, nodeVersion, manifest] = await Promise.all(
    ['.nvmrc', '.node-version', 'package.json'].map(read),
  );
  let pkg: { volta?: { node?: unknown }; engines?: { node?: unknown } } | null = null;
  try {
    pkg = JSON.parse(manifest?.replace(/^\uFEFF/, '') || 'null');
  } catch {
    // An unreadable manifest declares nothing; the inventory reports it.
  }
  const node =
    exact(nvmrc) ?? exact(nodeVersion) ?? exact(pkg?.volta?.node) ?? oldest(pkg?.engines?.node);
  return node ? { node } : {};
}
