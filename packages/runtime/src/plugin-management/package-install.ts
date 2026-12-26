import { execFile } from 'node:child_process';
import * as fs from 'node:fs/promises';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { buildChildEnv } from '@wrongstack/core/utils';
import { treeKill } from '@wrongstack/core/utils/tree-kill';
import { resolveExecInvocation } from '@wrongstack/plugins/runtime';
import { readInstalledPackageVersion, readPluginChangelogSummary } from './changelog.js';
import { errorResult, globalPluginsRoot, upsertPlugin } from './config.js';
import type {
  PackageManagerRunResult,
  PluginManagementDeps,
  PluginManagementResult,
} from './types.js';

// ---------------------------------------------------------------------------
// `wstack plugin add --install` — fetch a third-party plugin via a package
// manager into ~/.wrongstack/plugins and register it with an explicit path.
// ---------------------------------------------------------------------------

type PackageManagerId = 'npm' | 'pnpm' | 'yarn' | 'bun';

function detectPackageManager(args: string[]): PackageManagerId {
  const override = args.find((a) => a.startsWith('--pm='));
  if (override) {
    const pm = override.slice(5) as PackageManagerId;
    if (pm === 'npm' || pm === 'pnpm' || pm === 'yarn' || pm === 'bun') return pm;
  }
  const idx = args.indexOf('--pm');
  if (idx >= 0 && args[idx + 1]) {
    const pm = args[idx + 1] as PackageManagerId;
    if (pm === 'npm' || pm === 'pnpm' || pm === 'yarn' || pm === 'bun') return pm;
  }
  const ua = process.env.npm_config_user_agent ?? '';
  if (ua.startsWith('pnpm')) return 'pnpm';
  if (ua.startsWith('yarn')) return 'yarn';
  if (ua.startsWith('bun')) return 'bun';
  return 'npm';
}

/**
 * Extract the package name from an npm specifier. Handles scoped packages
 * and `name@range` / `name@tag` suffixes (`@scope/pkg@1.2.3`, `pkg@next`).
 */
function packageNameFromSpec(spec: string): string {
  const stripped = spec.trim();
  if (stripped.startsWith('@')) {
    const scopedEnd = stripped.indexOf('/', 1);
    if (scopedEnd === -1) return stripped.split('@')[0] ?? stripped;
    const rest = stripped.slice(scopedEnd + 1);
    const at = rest.lastIndexOf('@');
    return at === -1 ? stripped : stripped.slice(0, scopedEnd + 1 + at);
  }
  const at = stripped.indexOf('@');
  return at === -1 ? stripped : stripped.slice(0, at);
}

function buildInstallArgs(
  pm: PackageManagerId,
  targetDir: string,
  runScripts: boolean,
  spec: string,
): string[] {
  const ignoreScripts = runScripts ? [] : ['--ignore-scripts'];
  switch (pm) {
    case 'pnpm':
      return ['add', '--dir', targetDir, ...ignoreScripts, spec];
    case 'yarn':
      // Yarn classic honours --ignore-scripts; Berry users relying on
      // build scripts must pass --run-scripts and configure scripts policy.
      return ['add', '--cwd', targetDir, ...ignoreScripts, spec];
    case 'bun':
      return ['add', '--cwd', targetDir, ...ignoreScripts, spec];
    default:
      return ['install', '--prefix', targetDir, '--no-audit', '--no-fund', ...ignoreScripts, spec];
  }
}

function runPackageManagerInstall(
  pm: string,
  args: readonly string[],
  cwd: string,
): Promise<PackageManagerRunResult> {
  return new Promise((resolvePromise) => {
    let invocation: { cmd: string; args: string[]; windowsVerbatimArguments: boolean };
    try {
      invocation = resolveExecInvocation(pm, args);
    } catch (err) {
      resolvePromise({
        code: 127,
        stdout: '',
        stderr: err instanceof Error ? err.message : String(err),
      });
      return;
    }
    let settled = false;
    let timedOut = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const child = execFile(
      invocation.cmd,
      invocation.args,
      {
        cwd,
        // H-8 (security report VF-09): this runs npm/pnpm install — including
        // untrusted package lifecycle scripts — with the full inherited
        // environment. Strip credentials via the shared child env.
        env: buildChildEnv(),
        maxBuffer: 16 * 1024 * 1024,
        windowsHide: true,
        ...(invocation.windowsVerbatimArguments ? { windowsVerbatimArguments: true } : {}),
      },
      (err, stdout, stderr) => {
        settled = true;
        clearTimeout(timer);
        const code = err ? ((err as NodeJS.ErrnoException).code ?? 1) : 0;
        resolvePromise({
          code: typeof code === 'number' && !timedOut ? code : 1,
          stdout: typeof stdout === 'string' ? stdout : '',
          stderr: typeof stderr === 'string' ? stderr : '',
        });
      },
    );
    // Not execFile's `timeout`: on the Windows `.cmd` shim it kills only
    // cmd.exe, and the real install kept writing into the plugins root after
    // the command had already reported failure. Kill the tree, drop the pipes.
    if (!settled) {
      timer = setTimeout(() => {
        timedOut = true;
        treeKill(child);
        child.stdout?.destroy();
        child.stderr?.destroy();
      }, 300_000);
    }
  });
}

export async function installPluginPackage(
  spec: string,
  args: string[],
  deps: PluginManagementDeps,
): Promise<PluginManagementResult> {
  const pm = detectPackageManager(args);
  const runScripts = args.includes('--run-scripts');
  const targetDir = globalPluginsRoot(deps);
  try {
    await fs.mkdir(targetDir, { recursive: true });
    // Bootstrap a minimal manifest so --prefix installs have a root to
    // record dependencies against.
    const pkgJsonPath = join(targetDir, 'package.json');
    try {
      await fs.access(pkgJsonPath);
    } catch {
      await fs.writeFile(
        pkgJsonPath,
        `${JSON.stringify({ name: 'wrongstack-user-plugins', private: true, version: '0.0.0' }, null, 2)}\n`,
        'utf8',
      );
    }
  } catch (err) {
    return errorResult(
      `Could not prepare plugin directory ${targetDir}: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  const pkgName = packageNameFromSpec(spec);
  const installPath = join(targetDir, 'node_modules', ...pkgName.split('/'));
  const previousVersion = await readInstalledPackageVersion(installPath);

  const run = deps.runPackageManager ?? runPackageManagerInstall;
  const pmArgs = buildInstallArgs(pm, targetDir, runScripts, spec);
  let result: PackageManagerRunResult;
  try {
    result = await run(pm, pmArgs, targetDir);
  } catch (err) {
    return errorResult(
      `${pm} failed to start: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  if (result.code !== 0) {
    const tail = (result.stderr || result.stdout).trim().split('\n').slice(-8).join('\n');
    return errorResult(`${pm} ${pmArgs.join(' ')} failed (exit ${result.code}):\n${tail}`);
  }

  try {
    await fs.access(installPath);
  } catch {
    return errorResult(
      `${pm} reported success but "${installPath}" does not exist — check the package name "${pkgName}".`,
    );
  }

  const currentVersion = await readInstalledPackageVersion(installPath);
  const changelog = await readPluginChangelogSummary(installPath, {
    fromVersion:
      previousVersion && currentVersion && previousVersion !== currentVersion
        ? previousVersion
        : undefined,
    toVersion: currentVersion,
    maxLines: 16,
  });

  const upsert = await upsertPlugin(
    pkgName,
    { enabled: !args.includes('--disabled'), path: installPath },
    deps,
    previousVersion && currentVersion && previousVersion !== currentVersion
      ? 'Updated'
      : 'Installed',
  );
  if (upsert.code !== 0) return upsert;
  const changelogHeader =
    previousVersion && currentVersion && previousVersion !== currentVersion
      ? `Changelog (${previousVersion} -> ${currentVersion})`
      : currentVersion
        ? `Changelog (${currentVersion})`
        : 'Changelog';
  const changelogBlock = changelog ? `\n\n${changelogHeader}:\n${changelog.excerpt}` : '';
  return {
    ...upsert,
    message:
      `${upsert.message} Loaded from ${installPath}. It will be trusted (pinned) on first load.` +
      (runScripts
        ? ''
        : ' Install scripts were skipped (default --ignore-scripts; pass --run-scripts if the package needs build steps).') +
      changelogBlock,
  };
}

function isManagedInstallPath(installRoot: string, candidatePath: string): boolean {
  const rel = relative(resolve(installRoot), resolve(candidatePath));
  return rel !== '' && rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

function resolveManagedInstalledTargets(
  deps: PluginManagementDeps,
  targetSpec?: string | undefined,
): Array<{ name: string; spec: string; disabled: boolean }> {
  const nodeModulesDir = join(globalPluginsRoot(deps), 'node_modules');
  const configured = deps.config.plugins ?? [];
  const managed: Array<{ name: string; spec: string; disabled: boolean }> = [];

  for (const entry of configured) {
    if (typeof entry === 'string' || !entry.path) continue;
    if (!isManagedInstallPath(nodeModulesDir, entry.path)) continue;
    const name = entry.name ?? packageNameFromSpec(entry.path);
    managed.push({
      name,
      spec: `${name}@latest`,
      disabled: entry.enabled === false,
    });
  }

  if (targetSpec) {
    const pkgName = packageNameFromSpec(targetSpec);
    const existing = managed.find((m) => m.name === pkgName);
    const explicitTag = targetSpec.startsWith('@')
      ? targetSpec.slice(targetSpec.indexOf('/') + 1).includes('@')
      : targetSpec.includes('@');
    return [
      {
        name: pkgName,
        spec: explicitTag ? targetSpec : `${pkgName}@latest`,
        disabled: existing?.disabled ?? false,
      },
    ];
  }
  return managed;
}

/**
 * Update one or all package-manager-installed plugins under `~/.wrongstack/plugins`
 * and surface version-range changelog highlights for every updated package.
 */
export async function updatePluginPackages(
  args: string[],
  deps: PluginManagementDeps,
): Promise<PluginManagementResult> {
  let targetSpec: string | undefined;
  const passthroughFlags: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (arg === '--all') {
      continue;
    }
    if (arg === '--run-scripts') {
      passthroughFlags.push(arg);
    } else if (arg === '--pm') {
      const next = args[++i];
      if (next) passthroughFlags.push('--pm', next);
    } else if (arg.startsWith('--pm=')) {
      passthroughFlags.push(arg);
    } else if (!arg.startsWith('-') && !targetSpec) {
      targetSpec = arg;
    }
  }

  const targets = resolveManagedInstalledTargets(deps, targetSpec);
  if (targets.length === 0) {
    return {
      code: 0,
      level: 'info',
      message:
        'No package-manager-installed plugins found under ~/.wrongstack/plugins. Install one with `wstack plugin add <pkg> --install`.',
    };
  }

  const targetDir = globalPluginsRoot(deps);
  const reports: string[] = [];
  let failures = 0;

  for (const target of targets) {
    const installPath = join(targetDir, 'node_modules', ...target.name.split('/'));
    const beforeVersion = await readInstalledPackageVersion(installPath);
    const installArgs = [
      'add',
      target.spec,
      '--install',
      ...(target.disabled ? ['--disabled'] : []),
      ...passthroughFlags,
    ];
    const res = await installPluginPackage(target.spec, installArgs, deps);
    if (res.code !== 0) {
      failures++;
      reports.push(`✗ ${target.name}: ${res.message}`);
      continue;
    }
    const afterVersion = await readInstalledPackageVersion(installPath);
    if (beforeVersion && afterVersion && beforeVersion === afterVersion) {
      reports.push(`✓ ${target.name} (${afterVersion}): already up to date.`);
    } else {
      const label =
        beforeVersion && afterVersion
          ? `${beforeVersion} -> ${afterVersion}`
          : (afterVersion ?? 'latest');
      const changelog = await readPluginChangelogSummary(installPath, {
        fromVersion: beforeVersion,
        toVersion: afterVersion,
        maxLines: 16,
      });
      const excerpt = changelog ? `\n${changelog.excerpt}` : '';
      reports.push(`✓ Updated ${target.name} (${label})${excerpt}`);
    }
  }

  return {
    code: failures > 0 ? 1 : 0,
    level: failures > 0 ? 'error' : 'output',
    message: reports.join('\n\n'),
  };
}
