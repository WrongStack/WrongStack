import { promises as fsp } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

/**
 * Git looks for its repository from the working directory upwards, and a
 * managed checkout lies inside the project. Commands of the model and tests run
 * in there. When one removes or rewrites the `.git` file, `git add`, `commit`,
 * `checkout --force` and `clean` in that folder would act on the project of the
 * user, or on any other repository.
 *
 * So git never searches in a managed checkout: this proves that the folder is
 * still the checkout git registered, and names its repository.
 *
 * Undefined for a folder that is not a managed checkout. Throws when it is one
 * no more; nothing may run there then.
 */
export async function checkoutRepository(
  worktreesRoot: string,
  cwd: string,
  projectRoot?: string,
): Promise<{ GIT_DIR: string; GIT_WORK_TREE: string } | undefined> {
  const parent = await fsp.realpath(worktreesRoot).catch(() => resolve(worktreesRoot));
  // Git prints real paths, callers may use others for the same folder.
  const name =
    firstBelow(resolve(worktreesRoot), resolve(cwd)) ??
    firstBelow(parent, resolve(cwd)) ??
    firstBelow(parent, await fsp.realpath(cwd).catch(() => resolve(cwd)));
  if (!name) return undefined;
  const dir = join(parent, name);
  try {
    const real = await fsp.realpath(dir);
    if (!samePath(real, join(parent, name))) throw new Error('the folder is a link');
    const link = join(real, '.git');
    if (!(await fsp.lstat(link)).isFile()) throw new Error('.git is not a link file');
    const pointer = await fsp.readFile(link, 'utf8');
    const repository = resolve(real, field(pointer, 'gitdir: '));
    const realRepo = await fsp.realpath(repository);
    // A managed checkout's gitdir must live directly under the project
    // repository's own `worktrees/` admin directory; a forged `.git` directory
    // inside the checkout or in another repository can fake the back-pointer.
    const expectedWorktreesDir = join(
      await projectCommonDir(projectRoot ?? resolve(parent, '..', '..')),
      'worktrees',
    );
    if (!samePath(dirname(realRepo), expectedWorktreesDir)) {
      throw new Error('.git leads outside the project repository');
    }
    // Git keeps the way back; no other checkout in this repo leads here.
    const back = resolve(realRepo, field(await fsp.readFile(join(realRepo, 'gitdir'), 'utf8')));
    if (!samePath(await fsp.realpath(back), link)) throw new Error('.git leads elsewhere');
    return { GIT_DIR: realRepo, GIT_WORK_TREE: real };
  } catch (cause) {
    throw new Error(
      `${dir} is no longer the checkout that git registered; nothing was changed there`,
      { cause },
    );
  }
}

async function projectCommonDir(projectRoot: string): Promise<string> {
  for (let dir = resolve(projectRoot); ; dir = dirname(dir)) {
    const dotGit = join(dir, '.git');
    const stat = await fsp.lstat(dotGit).catch(() => undefined);
    if (stat?.isDirectory()) return fsp.realpath(dotGit);
    if (stat?.isFile()) {
      const pointer = await fsp.readFile(dotGit, 'utf8');
      const gitDir = resolve(dir, field(pointer, 'gitdir: '));
      const commondir = await fsp
        .readFile(join(gitDir, 'commondir'), 'utf8')
        .catch(() => undefined);
      const common = commondir ? resolve(gitDir, field(commondir)) : gitDir;
      return fsp.realpath(common);
    }
    if (dirname(dir) === dir) throw new Error('project repository not found');
  }
}

function firstBelow(root: string, dir: string): string | undefined {
  const inside = relative(root, dir);
  const [name] = inside.split(sep);
  return !name || name === '..' || isAbsolute(inside) ? undefined : name;
}

function field(text: string, prefix = ''): string {
  const line = text.replace(/\r?\n$/, '');
  const value = line.slice(prefix.length);
  if (!line.startsWith(prefix) || !value || /[\r\n]/.test(value))
    throw new Error('unreadable link');
  return value;
}

function samePath(a: string, b: string): boolean {
  return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
}
