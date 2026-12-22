import * as fsp from 'node:fs/promises';
import * as path from 'node:path';

/**
 * The real path of a changed file whose content may be sent to a review model.
 *
 * Throws for a symlink, even one that stays in the project: the repository
 * chooses the target, which can be a private file elsewhere or an ignored
 * `.env`. A target that changed itself is reviewed under its own path.
 */
export async function resolveReviewFile(cwd: string, file: string): Promise<string> {
  const target = path.resolve(cwd, file);
  if ((await fsp.lstat(target)).isSymbolicLink()) {
    throw new Error(`Not reviewed, it is a symbolic link: ${file}`);
  }
  // A linked parent directory can also lead outside.
  const [root, real] = await Promise.all([fsp.realpath(cwd), fsp.realpath(target)]);
  const rel = path.relative(root, real);
  if (!rel || rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
    throw new Error(`Not reviewed, it is outside the project: ${file}`);
  }
  return real;
}

/** Read a changed file for a review; see {@link resolveReviewFile}. */
export async function readReviewFile(cwd: string, file: string): Promise<string> {
  return fsp.readFile(await resolveReviewFile(cwd, file), 'utf8');
}
