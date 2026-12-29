import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { isAbsolute, join, relative, sep } from 'node:path';
import { promisify } from 'node:util';
import type { DependencyObservation, Snapshot } from '../types.js';
import { npmIdealTree } from './npm-ideal-tree.js';

/** Host configuration only. Never resolve a tool from the analyzed project's PATH. */
export interface NativeResolutionOptions {
  readonly nodePath: string;
  readonly npmRoot: string;
  readonly scratchRoot: string;
  /** Offline npm registry documents by canonical package name. */
  readonly packuments: ReadonlyMap<string, unknown>;
  /** When specified, evidence from a different host runtime is not applicable. */
  readonly targetNode?: string | undefined;
  /** npm only: check `engines` against this Node version instead of the one that runs the solve. */
  readonly nodeVersion?: string | undefined;
  readonly timeoutMs?: number;
  readonly maxCandidates?: number;
  readonly sandbox?: ManagerSandbox;
}
type Candidate = NonNullable<DependencyObservation['parentCorrections']>[number];
type Result = NonNullable<Candidate['resolution']>;
const execute = promisify(execFile);
function within(root: string, path: string) {
  const suffix = relative(root, path);
  return !isAbsolute(suffix) && suffix !== '..' && !suffix.startsWith(`..${sep}`);
}

import { type ManagerSandbox, sandbox } from './manager-sandbox.js';
import { inputFile, members } from './native-workspaces.js';

async function resolveOne(
  declared: string | undefined,
  target: string,
  root: string,
  options: NativeResolutionOptions,
  parent: DependencyObservation,
  child: DependencyObservation,
  fix: Candidate,
  signal?: AbortSignal,
): Promise<Result> {
  const paths = [options.nodePath, options.npmRoot, options.scratchRoot] as const;
  if (!paths.every(isAbsolute)) return { state: 'unsupported' };
  const node = await realpath(options.nodePath);
  const npm = await realpath(options.npmRoot);
  const base = await realpath(options.scratchRoot);
  if (
    within(root, base) ||
    within(root, node) ||
    within(root, npm) ||
    within(npm, root) ||
    /[*,]/.test(base + npm)
  )
    return { state: 'unsupported' };
  const names = await readdir(root);
  const locks = (
    [
      ['npm', 'package-lock.json'],
      ['pnpm', 'pnpm-lock.yaml'],
      ['yarn', 'yarn.lock'],
      ['bun', 'bun.lock'],
    ] as const
  ).filter(([, name]) => names.includes(name));
  const selected = locks[0];
  if (
    !selected ||
    locks.length !== 1 ||
    (declared && declared !== selected[0]) ||
    names.some((n) =>
      [
        '.npmrc',
        '.yarnrc',
        '.yarnrc.yml',
        'bunfig.toml',
        'npm-shrinkwrap.json',
        'bun.lockb',
        '.pnpmfile.cjs',
        'pnpm-workspace.yml',
      ].includes(n.toLowerCase()),
    )
  )
    return { state: 'unsupported' };
  const [manager, lockName] = selected;
  const inputs = async () => {
    const manifest = await inputFile(root, 'package.json');
    const lock = await inputFile(root, lockName);
    const workspaceFile =
      manager === 'pnpm' && names.includes('pnpm-workspace.yaml')
        ? await inputFile(root, 'pnpm-workspace.yaml')
        : undefined;
    return {
      manifest,
      lock,
      workspaceFile,
      projects: await members(root, manifest, workspaceFile),
    };
  };
  const baseline = await inputs();
  const { manifest, lock, projects } = baseline;
  if (target && !Object.hasOwn(projects, target)) return { state: 'unsupported' };
  const request = {
    target,
    paths: Object.keys(projects),
    parent: parent.name,
    original: parent.locked,
    requested: parent.requested,
    child: child.name,
    affected: child.locked,
    version: fix.parentVersion,
    expected: fix.childVersion,
    metadata: [...options.packuments],
    ...(options.nodeVersion ? { nodeVersion: options.nodeVersion } : {}),
  };
  const data = JSON.stringify(request);
  if (Buffer.byteLength(data) > 32 * 1024 * 1024) return { state: 'budget' };
  if (manager !== 'npm') {
    if (!options.sandbox) return { state: 'unsupported' };
    const tool = manager === 'yarn' && /^__metadata:/m.test(lock) ? 'berry' : manager;
    const raw = await sandbox(
      options.sandbox,
      tool,
      {
        ...request,
        manager,
        lockName,
        lock,
        workspaceFile: baseline.workspaceFile,
        projects: { '': manifest, ...projects },
      },
      (file) => within(root, file),
      Math.min(30000, Math.max(1, options.timeoutMs || 20000)),
      signal,
    );
    const result: unknown = JSON.parse(raw);
    if (
      !result ||
      typeof result !== 'object' ||
      !('managerVersion' in result) ||
      typeof result.managerVersion !== 'string' ||
      !('node' in result) ||
      typeof result.node !== 'string' ||
      (options.targetNode && options.targetNode !== result.node) ||
      !('copies' in result) ||
      !Array.isArray(result.copies) ||
      !result.copies.includes(fix.childVersion) ||
      !result.copies.every((v) => typeof v === 'string') ||
      !('packages' in result) ||
      typeof result.packages !== 'number' ||
      result.packages <= result.copies.length ||
      JSON.stringify(await inputs()) !== JSON.stringify(baseline)
    )
      return { state: 'unverified' };
    return {
      state: result.copies.every((v) => v === fix.childVersion) ? 'verified' : 'other-versions',
      copies: result.copies,
      packages: result.packages,
      node: result.node,
      manager,
      managerVersion: result.managerVersion,
    };
  }
  const cwd = await mkdtemp(join(base, 'techstack-npm-'));
  try {
    for (const [dir, body] of Object.entries(projects)) {
      await mkdir(join(cwd, dir), { recursive: true });
      await writeFile(join(cwd, dir, 'package.json'), body, { flag: 'wx', signal });
    }
    for (const [name, body] of [
      ['package.json', manifest],
      ['package-lock.json', lock],
      ['candidate.json', data],
    ] as const)
      await writeFile(join(cwd, name), body, { mode: 0o600, flag: 'wx', signal });
    signal?.throwIfAborted();
    const { stdout } = await execute(
      node,
      [
        '--permission',
        `--allow-fs-read=${cwd}`,
        `--allow-fs-read=${npm}`,
        '--max-old-space-size=256',
        '--input-type=commonjs',
        '-e',
        npmIdealTree,
        npm,
      ],
      {
        cwd,
        env: { HOME: cwd, USERPROFILE: cwd, TEMP: cwd, TMP: cwd },
        windowsHide: true,
        timeout: Math.min(15000, Math.max(1, options.timeoutMs || 10000)),
        maxBuffer: 256 * 1024,
        signal,
        killSignal: 'SIGKILL',
      },
    );
    const result: unknown = JSON.parse(stdout);
    if (
      !result ||
      typeof result !== 'object' ||
      !('copies' in result) ||
      !Array.isArray(result.copies) ||
      !result.copies.length ||
      !result.copies.every((v) => typeof v === 'string') ||
      !('packages' in result) ||
      typeof result.packages !== 'number' ||
      result.packages < result.copies.length ||
      !('node' in result) ||
      typeof result.node !== 'string' ||
      (options.targetNode !== undefined && options.targetNode !== result.node) ||
      !('npm' in result) ||
      typeof result.npm !== 'string' ||
      JSON.stringify(projects) !== JSON.stringify(await members(root, manifest)) ||
      (await inputFile(root, 'package.json')) !== manifest ||
      (await inputFile(root, 'package-lock.json')) !== lock
    )
      return { state: 'unverified' };
    return {
      state: result.copies.every((v) => v === fix.childVersion) ? 'verified' : 'other-versions',
      copies: result.copies,
      packages: result.packages,
      node: result.node,
      npm: result.npm,
    };
  } finally {
    await rm(cwd, { recursive: true, force: true, maxRetries: 3 });
  }
}

/** Evaluate each proposed parent independently. The input snapshot and project are immutable. */
export async function verifyParentUpgrades(
  snapshot: Snapshot,
  options: NativeResolutionOptions,
  signal?: AbortSignal,
): Promise<Snapshot> {
  signal?.throwIfAborted();
  const index = new Map(snapshot.dependencies.map((row) => [row.id, row]));
  const dependencies: DependencyObservation[] = [];
  let remaining = Math.min(16, Math.max(0, Math.floor(options.maxCandidates ?? 4)));
  for (const child of snapshot.dependencies) {
    if (!child.parentCorrections?.length) {
      dependencies.push(child);
      continue;
    }
    const corrections: Candidate[] = [];
    for (const fix of child.parentCorrections) {
      signal?.throwIfAborted();
      const workspace = snapshot.workspaces.find((w) => w.id === child.workspaceId);
      const parent = index.get(fix.parentId);
      // Discovery reports the path of this OS; lockfiles and member lists always use '/'.
      const target = workspace?.relativeRoot.split(sep).join('/') ?? '';
      let resolution: Result = { state: 'unsupported' };
      if (
        child.ecosystem === 'npm' &&
        child.advisory === 'affected' &&
        !child.direct &&
        child.sourceType === 'registry' &&
        child.parentIds?.includes(fix.parentId) &&
        workspace?.ecosystem === 'npm' &&
        parent?.workspaceId === child.workspaceId &&
        parent.ecosystem === 'npm' &&
        parent.direct &&
        parent.sourceType === 'registry' &&
        !parent.policyBlock &&
        !child.policyBlock &&
        snapshot.policy?.state !== 'malformed'
      ) {
        if (remaining-- > 0) {
          try {
            resolution = await resolveOne(
              workspace.packageManager,
              ['', '.', './'].includes(target) ? '' : target,
              await realpath(snapshot.targetRoot),
              options,
              parent,
              child,
              fix,
              signal,
            );
          } catch {
            signal?.throwIfAborted();
            resolution = { state: 'unverified' };
          }
        } else resolution = { state: 'budget' };
      }
      corrections.push({ ...fix, resolution });
    }
    dependencies.push({ ...child, parentCorrections: corrections });
  }
  signal?.throwIfAborted();
  return { ...snapshot, dependencies };
}
