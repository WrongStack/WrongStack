/**
 * Per-run skill directories (`--skills-dir <path>`, repeatable, and the
 * `WRONGSTACK_SKILLS_DIRS` environment variable).
 *
 * The CLI resolves both at boot into one absolute, de-duplicated list and
 * writes it back to `WRONGSTACK_SKILLS_DIRS`, so every skill loader built in
 * this process — and in the processes it starts (ACP sessions, delegated
 * agents) — scans the same folders. Nothing is written to config or to any
 * skills folder; the folders are only read.
 *
 * The folders are scanned in the `extra` layer after `config.skills.extraDirs`:
 * project and user skills (and the person's own `extraDirs`) win a name clash,
 * and a per-run skill wins over a bundled one of the same name.
 */
import * as path from 'node:path';

export const LAUNCH_SKILL_DIRS_ENV = 'WRONGSTACK_SKILLS_DIRS';

/** Split a `path.delimiter`-separated list, dropping blanks. */
export function splitSkillDirList(value: string | undefined, delimiter = path.delimiter): string[] {
  if (!value) return [];
  return value
    .split(delimiter)
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}

/** The per-run skill folders this process was started with. */
export function launchSkillDirsFromEnv(env: NodeJS.ProcessEnv = process.env): string[] {
  return splitSkillDirList(env[LAUNCH_SKILL_DIRS_ENV]);
}

/**
 * The `extraDirs` a skill loader scans: the person's configured folders first,
 * then the per-run folders, each listed once.
 */
export function withLaunchSkillDirs(
  configured: readonly string[] | undefined,
  env: NodeJS.ProcessEnv = process.env,
): string[] | undefined {
  const launch = launchSkillDirsFromEnv(env);
  if (launch.length === 0) return configured ? [...configured] : undefined;
  const out: string[] = [];
  const seen = new Set<string>();
  for (const dir of [...(configured ?? []), ...launch]) {
    const key = path.resolve(dir);
    const folded = process.platform === 'win32' ? key.toLowerCase() : key;
    if (seen.has(folded)) continue;
    seen.add(folded);
    out.push(dir);
  }
  return out;
}
