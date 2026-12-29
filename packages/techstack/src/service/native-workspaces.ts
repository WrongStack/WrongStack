import assert from 'node:assert/strict';
import { lstat, readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

export async function inputFile(root: string, name: string): Promise<string> {
  const file = join(root, name);
  const stat = await lstat(file);
  if (!stat.isFile() || stat.size > 16 * 1024 * 1024)
    throw new Error('Unsupported resolution input');
  return readFile(file, 'utf8');
}

/** Enumerate from the declaration, not just discovered workspaces: omitted siblings matter. */
export async function members(
  root: string,
  manifest: string,
  workspaceFile?: string,
): Promise<Record<string, string>> {
  const doc: unknown = JSON.parse(manifest);
  assert(doc && typeof doc === 'object' && !Array.isArray(doc));
  let patterns: unknown = 'workspaces' in doc ? doc.workspaces : [];
  // npm, Yarn and Bun also take `workspaces: { packages: [...] }`.
  if (patterns && typeof patterns === 'object' && 'packages' in patterns)
    patterns = patterns.packages;
  if (workspaceFile !== undefined) {
    // Only the packages list is modeled. Never silently omit overrides or catalogs.
    const lines = workspaceFile.trim().split(/\r?\n/);
    assert(lines.shift() === 'packages:');
    patterns = lines.map((line) => {
      const match = /^\s*-\s+(['"]?)([^'"]+)\1\s*$/.exec(line);
      assert(match);
      return match[2];
    });
  }
  assert(Array.isArray(patterns) && patterns.length <= 128);
  const result: Record<string, string> = Object.create(null);
  let size = 0;
  for (const pattern of patterns) {
    assert(typeof pattern === 'string');
    const parts = pattern.replace(/^\.\//, '').split('/');
    const glob = parts.at(-1) === '*';
    if (glob) parts.pop();
    let prefix = '';
    for (const part of parts) {
      assert(
        /^[\w@-][\w@. -]*$/.test(part) &&
          !/[. ]$/.test(part) &&
          part.toLowerCase() !== 'node_modules',
      );
      prefix = prefix ? prefix + '/' + part : part;
      assert((await lstat(join(root, prefix))).isDirectory());
    }
    const paths = glob
      ? (await readdir(join(root, prefix), { withFileTypes: true }))
          .filter((entry) => {
            assert(!entry.isSymbolicLink());
            return (
              entry.isDirectory() && !entry.name.startsWith('.') && entry.name !== 'node_modules'
            );
          })
          .map((entry) => (prefix ? prefix + '/' + entry.name : entry.name))
      : [prefix];
    for (const path of paths.sort()) {
      assert(!path.includes('\\') && Object.keys(result).length < 512);
      const names = await readdir(join(root, path));
      if (!names.includes('package.json')) continue;
      assert(
        !names.some((n) =>
          ['.npmrc', '.yarnrc', '.yarnrc.yml', 'bunfig.toml', 'pnpm-workspace.yaml'].includes(
            n.toLowerCase(),
          ),
        ),
      );
      const body = await inputFile(root, path + '/package.json');
      size += Buffer.byteLength(body);
      assert(size <= 16 * 1024 * 1024);
      result[path] = body;
    }
  }
  return result;
}
