/**
 * `--skills-dir <path>` (repeatable) and `WRONGSTACK_SKILLS_DIRS`: extra skill
 * folders for this run only.
 *
 * - Additive: scanned alongside the normal project and user folders, in the
 *   `extra` layer after `config.skills.extraDirs` and before bundled skills,
 *   so the person's and the project's own skills win a name clash.
 * - Per run: nothing is written to config or copied into a skills folder. The
 *   resolved list is put back in `WRONGSTACK_SKILLS_DIRS` (absolute paths), so
 *   loaders in this process and in the processes it starts see the same list.
 * - Read-only: the folders are only read; skill install/update/uninstall
 *   write to the project and user folders and never here.
 * - A folder that is missing, is not a folder, or cannot be read prints a
 *   warning and is skipped; the run continues. `--skills-dir` with no path is
 *   a usage error.
 *
 * Order: `--skills-dir` folders in command-line order, then the inherited
 * `WRONGSTACK_SKILLS_DIRS` entries; the first folder to define a name wins.
 */
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { LAUNCH_SKILL_DIRS_ENV, splitSkillDirList } from '@wrongstack/core/skills';
import { repeatedFlagValues } from '../arg-parser.js';
import { isSafeMode } from './safe-mode.js';

export interface ResolveLaunchSkillDirsOptions {
  cwd: string;
  env?: NodeJS.ProcessEnv | undefined;
  warn?: ((message: string) => void) | undefined;
  /** Injected for tests; defaults to `process.platform`. */
  platform?: NodeJS.Platform | undefined;
}

async function unusableReason(dir: string): Promise<string | undefined> {
  try {
    const stat = await fs.stat(dir);
    if (!stat.isDirectory()) return 'not a folder';
    await fs.readdir(dir);
    return undefined;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') return 'not found';
    return `cannot be read (${code ?? String(err)})`;
  }
}

/**
 * Resolve the flag and the environment variable into the folder list for this
 * run, write it back to `env[WRONGSTACK_SKILLS_DIRS]`, and return it.
 */
export async function resolveLaunchSkillDirs(
  flags: Readonly<Record<string, string | boolean>>,
  opts: ResolveLaunchSkillDirsOptions,
): Promise<string[]> {
  const env = opts.env ?? process.env;
  const warn = opts.warn ?? (() => {});
  const platform = opts.platform ?? process.platform;
  const fromFlag = repeatedFlagValues(flags, 'skills-dir').map((v) => v.trim());
  if (fromFlag.some((v) => v.length === 0)) {
    throw new Error('--skills-dir needs a folder path');
  }
  const fromEnv = splitSkillDirList(env[LAUNCH_SKILL_DIRS_ENV]);
  if (fromFlag.length === 0 && fromEnv.length === 0) return [];

  if (isSafeMode(flags)) {
    warn('wstack: --safe-mode turns skills off; --skills-dir / WRONGSTACK_SKILLS_DIRS ignored\n');
    delete env[LAUNCH_SKILL_DIRS_ENV];
    return [];
  }

  const out: string[] = [];
  const seen = new Set<string>();
  for (const [raw, origin] of [
    ...fromFlag.map((v) => [v, '--skills-dir'] as const),
    ...fromEnv.map((v) => [v, LAUNCH_SKILL_DIRS_ENV] as const),
  ]) {
    const dir = path.resolve(opts.cwd, raw);
    // The list travels as one `path.delimiter`-separated variable; a folder
    // whose path contains the separator cannot be passed on intact.
    if (dir.includes(path.delimiter)) {
      throw new Error(`${origin}: ${dir} contains "${path.delimiter}", which separates folders`);
    }
    const key = platform === 'win32' ? dir.toLowerCase() : dir;
    if (seen.has(key)) continue;
    seen.add(key);
    const reason = await unusableReason(dir);
    if (reason) {
      warn(`wstack: ${origin} ${dir}: ${reason}; skipped\n`);
      continue;
    }
    out.push(dir);
  }

  if (out.length > 0) env[LAUNCH_SKILL_DIRS_ENV] = out.join(path.delimiter);
  else delete env[LAUNCH_SKILL_DIRS_ENV];
  return out;
}
