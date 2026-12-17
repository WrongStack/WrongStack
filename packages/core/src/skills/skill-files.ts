import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { restrictDirPermissions, restrictFilePermissions } from '../security/file-permissions.js';
import { SKILL_LIMITS } from './limits.js';
import { skillContentHash } from './skill-integrity.js';

/** Local agents may link a skill directory. Broken links are not candidates. */
export async function entryIsDirectory(
  dir: string,
  entry: import('node:fs').Dirent,
): Promise<boolean> {
  if (!entry.isSymbolicLink()) return entry.isDirectory();
  try {
    return (await fs.stat(path.join(dir, entry.name))).isDirectory();
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'ELOOP' || code === 'ENOTDIR') return false;
    throw error;
  }
}

/** Collect a portable skill package, without following directory links or escaping its root. */
export async function collectSkillFiles(root: string): Promise<string[]> {
  const realRoot = await fs.realpath(root);
  const files: string[] = [];
  let totalBytes = 0;
  async function walk(dir: string): Promise<void> {
    const entries = (await fs.readdir(dir, { withFileTypes: true })).sort((a, b) =>
      a.name.localeCompare(b.name),
    );
    for (const entry of entries) {
      if (['.git', 'node_modules', 'dist', 'build'].includes(entry.name)) continue;
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(file);
        continue;
      }
      if (!entry.isFile() && !entry.isSymbolicLink()) continue;
      const realFile = await fs.realpath(file);
      if (!realFile.startsWith(realRoot + path.sep))
        throw new Error(`Skill resource escapes its directory: ${entry.name}`);
      const stat = await fs.stat(realFile);
      if (!stat.isFile()) continue;
      if (stat.size > SKILL_LIMITS.MAX_SKILL_FILE_SIZE)
        throw new Error(`Skill file ${entry.name} is too large`);
      totalBytes += stat.size;
      if (totalBytes > SKILL_LIMITS.MAX_UNCOMPRESSED_TARBALL_SIZE)
        throw new Error('Skill package is too large');
      files.push(path.relative(root, file));
    }
  }
  await walk(root);
  return files;
}

interface Replacement {
  source: string;
  target: string;
  files: string[];
  link?: boolean | undefined;
  verify?: (dir: string) => Promise<void>;
}

interface Staged extends Replacement {
  stage: string;
  backup: string;
  backedUp: boolean;
  published: boolean;
  hash?: string;
}

async function prepare(item: Staged): Promise<void> {
  const { source, stage, files, link } = item;
  // The staged directory becomes the installed one; harden it and each copy.
  await restrictDirPermissions(stage, { label: 'skill-install' });
  let linked = false;
  if (link) {
    await fs.rmdir(stage);
    try {
      await fs.symlink(
        path.resolve(source),
        stage,
        process.platform === 'win32' ? 'junction' : 'dir',
      );
      linked = true;
    } catch {
      await fs.mkdir(stage);
      await restrictDirPermissions(stage, { label: 'skill-install' });
    }
  }
  for (const file of linked ? [] : files) {
    const output = path.resolve(stage, file);
    if (!output.startsWith(path.resolve(stage) + path.sep))
      throw new Error('Skill file escapes staging directory');
    await fs.mkdir(path.dirname(output), { recursive: true });
    await fs.copyFile(path.join(source, file), output);
    // F62 (WS-045 copy-time class): on Windows copyFile gives the copy the
    // destination's inherited ACL, not the source's. Skill content is
    // user-authored instruction material — harden each staged copy
    // (best-effort); the rename into place carries the ACL with it.
    await restrictFilePermissions(output, { label: 'skill-install' });
  }
  if (!linked && item.verify) item.hash = await skillContentHash(stage, files);
}

async function swap(item: Staged): Promise<void> {
  await item.verify?.(item.target);
  try {
    await fs.rename(item.target, item.backup);
    item.backedUp = true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  // Verify the exact directory moved aside, not just its former path.
  if (item.backedUp) await item.verify?.(item.backup);
  await fs.rename(item.stage, item.target);
  item.published = true;
}

async function cleanup(dir: string): Promise<void> {
  try {
    await fs.rm(dir, { recursive: true, force: true });
  } catch (error) {
    // Cleanup cannot undo a successful commit or replace the original failure.
    process.emitWarning(`Could not clean up skill directory ${dir}: ${String(error)}`);
  }
}

/** Caller holds all destination locks. Retain every original until commit succeeds. */
export async function replaceSkillDirectories(
  replacements: readonly Replacement[],
  commit: (hashes: readonly (string | undefined)[]) => Promise<void>,
): Promise<void> {
  const staged: Staged[] = [];
  try {
    for (const replacement of replacements) {
      const parent = path.dirname(replacement.target);
      await fs.mkdir(parent, { recursive: true });
      const stage = await fs.mkdtemp(path.join(parent, '.skill-stage-'));
      const item = {
        ...replacement,
        stage,
        backup: stage + '-previous',
        backedUp: false,
        published: false,
      };
      staged.push(item);
      await prepare(item);
    }
    for (const item of staged) await swap(item);
    await commit(staged.map((item) => item.hash));
  } catch (error) {
    const failures: Error[] = [];
    for (const item of staged.reverse()) {
      try {
        if (item.published) await fs.rename(item.target, item.stage);
        if (item.backedUp) await fs.rename(item.backup, item.target);
      } catch (cause) {
        const recovery = item.backedUp ? item.backup : item.target;
        failures.push(
          new Error('Could not roll back ' + item.target + '; inspect ' + recovery, { cause }),
        );
      }
      await cleanup(item.stage);
    }
    if (failures.length)
      throw new AggregateError([error, ...failures], failures.map((e) => e.message).join('; '));
    throw error;
  }
  for (const item of staged) if (item.backedUp) await cleanup(item.backup);
}
