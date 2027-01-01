import * as fsp from 'node:fs/promises';
import * as path from 'node:path';

/**
 * A checkout made by `git worktree` has no `node_modules`. When it lies inside
 * the project, Node finds the project's one above it, and the links to
 * workspace packages in there lead to the MAIN checkout: a test then passes on
 * a package that the work in this checkout broke.
 *
 * This builds a temporary `node_modules` out of links: workspace packages lead
 * to this checkout, everything else to what the project has installed. Nothing
 * is downloaded and no install script runs.
 *
 * Keep it only while a check runs. An agent that installs a package in the
 * checkout would write through the links into the project.
 */
export interface LinkedModules {
  /** Packages this checkout declares and the project has not installed. */
  missing: string[];
  /** Workspace packages whose built files exist in the project only. */
  unbuilt: string[];
  /** Remove the links again. Never touches what they lead to. */
  release(): Promise<void>;
}

type Manifest = Record<string, unknown>;

const DEPENDENCY_KEYS = ['dependencies', 'devDependencies'] as const;
const MAX_GLOB_DEPTH = 5;

async function readManifest(dir: string): Promise<Manifest | undefined> {
  try {
    const raw = await fsp.readFile(path.join(dir, 'package.json'), 'utf8');
    const value: unknown = JSON.parse(raw.replace(/^\uFEFF/, ''));
    return typeof value === 'object' && value !== null ? (value as Manifest) : undefined;
  } catch {
    return undefined;
  }
}

async function exists(file: string): Promise<boolean> {
  return fsp.access(file).then(
    () => true,
    () => false,
  );
}

async function subdirectories(dir: string): Promise<string[]> {
  const entries = await fsp.readdir(dir, { withFileTypes: true }).catch(() => []);
  return entries
    .filter((e) => e.isDirectory() && e.name !== 'node_modules' && !e.name.startsWith('.'))
    .map((e) => e.name);
}

/** Folders, relative to `root`, that a `workspaces` pattern names. */
async function expand(root: string, rel: string, parts: readonly string[]): Promise<string[]> {
  const [part, ...rest] = parts;
  if (part === undefined) return [rel];
  if (rel.split('/').length > MAX_GLOB_DEPTH) return [];
  if (part === '**') {
    const below = await subdirectories(path.join(root, rel));
    const deeper = await Promise.all(
      below.map((name) => expand(root, path.posix.join(rel, name), parts)),
    );
    return [...(await expand(root, rel, rest)), ...deeper.flat()];
  }
  if (!part.includes('*')) return expand(root, path.posix.join(rel, part), rest);
  const pattern = new RegExp(
    `^${part.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replaceAll('*', '.*')}$`,
  );
  const names = (await subdirectories(path.join(root, rel))).filter((name) => pattern.test(name));
  return (
    await Promise.all(names.map((name) => expand(root, path.posix.join(rel, name), rest)))
  ).flat();
}

/** The workspace packages of a checkout: relative folder to manifest. */
async function workspaceMembers(root: string): Promise<Map<string, Manifest> | undefined> {
  const declared = (await readManifest(root))?.['workspaces'];
  const patterns = Array.isArray(declared)
    ? declared
    : (declared as { packages?: unknown } | undefined)?.packages;
  if (!Array.isArray(patterns)) return undefined;
  const found = new Set<string>();
  for (const entry of patterns) {
    if (typeof entry !== 'string') continue;
    const excluded = entry.startsWith('!');
    const parts = entry
      .slice(excluded ? 1 : 0)
      .split('/')
      .filter((part) => part && part !== '.');
    if (parts.includes('..')) continue;
    for (const dir of await expand(root, '', parts)) {
      if (excluded) found.delete(dir);
      else if (dir) found.add(dir);
    }
  }
  const members = new Map<string, Manifest>();
  for (const dir of found) {
    const manifest = await readManifest(path.join(root, dir));
    if (manifest) members.set(dir, manifest);
  }
  return members;
}

/** Entry files a manifest names, such as `./dist/index.js`. */
function entryFiles(value: unknown, into: string[] = []): string[] {
  if (typeof value === 'string') {
    if (!value.includes('*')) into.push(value);
  } else if (typeof value === 'object' && value !== null) {
    for (const inner of Object.values(value)) entryFiles(inner, into);
  }
  return into;
}

/** Built in the project, absent here: importing the package would fail. */
async function isUnbuilt(checkoutDir: string, projectDir: string, m: Manifest): Promise<boolean> {
  for (const file of entryFiles([m['main'], m['module'], m['exports']])) {
    if (await exists(path.join(checkoutDir, file))) continue;
    if (await exists(path.join(projectDir, file))) return true;
  }
  return false;
}

class LinkTree implements LinkedModules {
  readonly missing: string[] = [];
  readonly unbuilt: string[] = [];
  private readonly links: string[] = [];
  private readonly folders: string[] = [];
  /** Packages that Node must not find here, nor further up in the project. */
  readonly blocked = new Set<string>();

  constructor(
    private readonly checkout: string,
    private readonly project: string,
    /** Folders of members that `require` would skip; see {@link block}. */
    private readonly skipped: ReadonlySet<string>,
  ) {}

  private async link(target: string, at: string): Promise<void> {
    await fsp.mkdir(path.dirname(at), { recursive: true });
    await fsp.symlink(target, at, process.platform === 'win32' ? 'junction' : 'dir');
    this.links.push(at);
  }

  /**
   * Node goes on searching in the folders above when a package is absent, or
   * has no `exports` and its `main` is not there. Above is the project, whose
   * copy would then pass for the one of this checkout. This ends the search.
   */
  private async block(name: string, at: string): Promise<void> {
    this.blocked.add(name);
    await fsp.mkdir(at, { recursive: true });
    await fsp.writeFile(path.join(at, 'package.json'), JSON.stringify({ name, exports: {} }));
  }

  /** Mirror one `node_modules` of the project. */
  async mirror(rel: string): Promise<void> {
    const source = path.join(this.project, rel, 'node_modules');
    const target = path.join(this.checkout, rel, 'node_modules');
    const entries = await fsp.readdir(source, { withFileTypes: true }).catch(() => undefined);
    if (!entries) return;
    await fsp.mkdir(target);
    this.folders.push(target);
    const names: string[] = [];
    for (const entry of entries) {
      if (entry.name.startsWith('@') && entry.isDirectory()) {
        const scoped = await fsp.readdir(path.join(source, entry.name));
        names.push(...scoped.map((name) => path.join(entry.name, name)));
        // Tools keep caches in dot folders; those must not be shared.
      } else if (!entry.name.startsWith('.') || entry.name === '.bin') names.push(entry.name);
    }
    // All of them, also when one fails: a link made after release() would stay.
    const made = await Promise.allSettled(
      names.map((name) => this.mirrorEntry(source, target, name)),
    );
    const failed = made.find((result) => result.status === 'rejected');
    if (failed) throw failed.reason;
  }

  private async mirrorEntry(source: string, target: string, name: string): Promise<void> {
    const real = await fsp.realpath(path.join(source, name)).catch(() => undefined);
    if (!real || !(await fsp.stat(real)).isDirectory()) return;
    const inside = path.relative(this.project, real);
    const isMember =
      inside !== '..' &&
      !inside.startsWith(`..${path.sep}`) &&
      !path.isAbsolute(inside) &&
      !inside.split(path.sep).includes('node_modules');
    const at = path.join(target, name);
    if (!isMember) return this.link(real, at);
    const own = inside === '' ? this.checkout : path.join(this.checkout, inside);
    const usable = !this.skipped.has(inside.replaceAll('\\', '/')) && (await exists(own));
    if (usable) await this.link(own, at);
    else await this.block(name.replaceAll('\\', '/'), at);
  }

  async addMember(rel: string, name: string): Promise<void> {
    const at = path.join(this.checkout, 'node_modules', name);
    if (await exists(at)) return;
    if (this.skipped.has(rel)) await this.block(name, at);
    else await this.link(path.join(this.checkout, rel), at);
  }

  async release(): Promise<void> {
    // The links first and one by one: what remains is ours and holds no way
    // into the project. If one cannot be removed, leave the folder alone.
    for (let link = this.links.pop(); link !== undefined; link = this.links.pop()) {
      const stat = await fsp.lstat(link).catch(() => undefined);
      if (stat?.isSymbolicLink()) await fsp.unlink(link);
    }
    for (let dir = this.folders.pop(); dir !== undefined; dir = this.folders.pop()) {
      await fsp.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  }
}

/**
 * Give a checkout its own `node_modules` for the time of a check. Undefined
 * when there is nothing to do: no npm, yarn or bun workspace, nothing installed
 * in the project, or the checkout has its own `node_modules` already.
 */
export async function linkWorkspaceModules(
  checkoutDir: string,
  projectDir: string,
): Promise<LinkedModules | undefined> {
  const [checkout, project] = await Promise.all([
    fsp.realpath(checkoutDir),
    fsp.realpath(projectDir),
  ]);
  if (checkout === project || !(await exists(path.join(project, 'node_modules')))) return undefined;
  if (await fsp.lstat(path.join(checkout, 'node_modules')).catch(() => undefined)) return undefined;
  const members = await workspaceMembers(checkout);
  if (!members) return undefined;

  const unbuilt = new Set<string>();
  const skipped = new Set<string>();
  for (const [rel, manifest] of members) {
    if (!(await isUnbuilt(path.join(checkout, rel), path.join(project, rel), manifest))) continue;
    unbuilt.add(rel);
    if (manifest['exports'] === undefined) skipped.add(rel);
  }
  const tree = new LinkTree(checkout, project, skipped);
  try {
    await tree.mirror('');
    for (const [rel, manifest] of members) {
      const own = path.join(checkout, rel, 'node_modules');
      if (!(await fsp.lstat(own).catch(() => undefined))) await tree.mirror(rel);
      const name = manifest['name'];
      if (typeof name === 'string' && /^(?:@[\w.-]+\/)?[\w-][\w.-]*$/.test(name)) {
        await tree.addMember(rel, name);
        if (unbuilt.has(rel)) tree.unbuilt.push(name);
      }
    }
    const rootManifest = (await readManifest(checkout)) ?? {};
    for (const [rel, manifest] of [['', rootManifest] as const, ...members]) {
      for (const key of DEPENDENCY_KEYS) {
        for (const name of Object.keys((manifest[key] as object | undefined) ?? {})) {
          const removed = tree.blocked.has(name) && !tree.unbuilt.includes(name);
          if (!removed && (await exists(path.join(checkout, rel, 'node_modules', name)))) continue;
          if (!removed && rel && (await exists(path.join(checkout, 'node_modules', name))))
            continue;
          if (!tree.missing.includes(name)) tree.missing.push(name);
        }
      }
    }
    return tree;
  } catch (error) {
    await tree.release();
    throw error;
  }
}
