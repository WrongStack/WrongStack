import { createHash } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { SKILL_LIMITS } from './limits.js';
import type { InstalledSkillEntry } from './manifest-store.js';

// Include the relative path and a fixed-size digest of each raw file. Neither
// checkout order, timestamps nor a moving branch name represent content.
export async function skillContentHash(root: string, files: readonly string[]): Promise<string> {
  const hash = createHash('sha256');
  let total = 0;
  for (const file of files.map((f) => f.split(path.sep).join('/')).sort()) {
    const full = path.join(root, file);
    const stat = await fs.stat(full);
    total += stat.size;
    if (
      !stat.isFile() ||
      stat.size > SKILL_LIMITS.MAX_SKILL_FILE_SIZE ||
      total > SKILL_LIMITS.MAX_UNCOMPRESSED_TARBALL_SIZE
    ) {
      throw new Error('Cannot verify skill file: ' + file);
    }
    hash.update(JSON.stringify(file));
    hash.update(
      createHash('sha256')
        .update(await fs.readFile(full))
        .digest(),
    );
  }
  return hash.digest('hex');
}

/** A destination is not an export: even ignored trees, empty folders and
 * links are local work. Never follow links or skip an unrecorded path. */
export async function assertSkillDestination(
  dir: string,
  source: string,
  current: InstalledSkillEntry | undefined,
): Promise<void> {
  const stat = await fs.lstat(dir).catch((err: NodeJS.ErrnoException) => {
    if (err.code === 'ENOENT') return undefined;
    throw err;
  });
  if (!stat) {
    if (current) throw new Error('Local skill directory missing: ' + dir);
    return;
  }
  const refuse = (why: string): never => {
    throw new Error(
      'Refusing to overwrite ' + dir + ' (' + why + '). Back up or move the local skill first.',
    );
  };
  if (!current) return refuse('unmanaged directory');
  if (current.source !== source) return refuse('different installation source');
  if (!stat.isDirectory() || stat.isSymbolicLink()) return refuse('linked or non-directory target');
  if (!current.contentHash) return refuse('no recorded installation fingerprint');
  const expected = new Set(current.files);
  const found: string[] = [];
  async function walk(folder: string): Promise<void> {
    const entries = await fs.readdir(folder, { withFileTypes: true });
    if (!entries.length) return refuse('local empty directory');
    for (const entry of entries) {
      const file = path.join(folder, entry.name);
      if (entry.isDirectory()) await walk(file);
      else {
        const relative = path.relative(dir, file);
        if (!entry.isFile() || !expected.delete(relative))
          return refuse('local addition or link: ' + relative);
        found.push(relative);
      }
    }
  }
  await walk(dir);
  if (expected.size || (await skillContentHash(dir, found)) !== current.contentHash)
    refuse('local changes');
}
