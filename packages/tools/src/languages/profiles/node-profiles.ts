import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { internalPlan, packageNames, processPlan, unavailable } from '../profile-helpers.js';
import type { LanguageProfile, ProfileContext } from '../types.js';
import {
  COMMON_IGNORES,
  isYarnBerry,
  nodeExec,
  noScriptsArgs,
  scriptPlan,
  scriptsAllowed,
  scriptsNote,
} from './primary-profile-helpers.js';

export function typescriptProfile(): LanguageProfile {
  return {
    id: 'typescript',
    displayName: 'TypeScript',
    extensions: Object.freeze(['.ts', '.tsx', '.mts', '.cts']),
    lspLanguageIds: Object.freeze(['typescript', 'typescriptreact']),
    detectors: Object.freeze([
      { kind: 'config', filename: 'tsconfig.json', weight: 90 },
      { kind: 'manifest', filename: 'package.json', weight: 55 },
      { kind: 'lockfile', filename: 'pnpm-lock.yaml', weight: 30 },
      { kind: 'lockfile', filename: 'yarn.lock', weight: 30 },
      { kind: 'lockfile', filename: 'package-lock.json', weight: 30 },
      { kind: 'lockfile', filename: 'bun.lock', weight: 30 },
      { kind: 'lockfile', filename: 'bun.lockb', weight: 30 },
    ]),
    ignoredDirectories: COMMON_IGNORES,
    packageManagers: Object.freeze(['pnpm', 'yarn', 'bun', 'npm']),
    executables: Object.freeze(['pnpm', 'yarn', 'bun', 'npx', 'npm']),
    operations: Object.freeze({
      syntax: async (ctx) =>
        internalPlan(
          ctx,
          'syntax',
          'typescript-parser',
          'Parse the target with the TypeScript compiler API.',
        ),
      semantic: async (ctx) => {
        return processPlan(ctx, 'semantic', 'bun', ['check', '--noEmit'], {
          parser: 'typescript',
          reason:
            'Require Bun type checking without emitting files; provision the checker when needed.',
          executesProjectCode: false,
        });
      },
      lint: async (ctx) => {
        // github reporter: one line per finding with its real severity/message.
        const run = nodeExec(ctx, 'biome', ['lint', '--reporter=github', '.']);
        return processPlan(ctx, 'lint', run.command, run.args, {
          parser: 'biome',
          reason: 'Run the project-local Biome linter.',
          executesProjectCode: true,
        });
      },
      'format-check': async (ctx) => {
        // `biome format` without --write IS the check; biome has no `--check`
        // flag and refuses it ("`--check` is not expected in this context").
        const run = nodeExec(ctx, 'biome', ['format', '--reporter=github', '.']);
        return processPlan(ctx, 'format-check', run.command, run.args, {
          parser: 'biome',
          reason: 'Check formatting with the project-local Biome formatter.',
          executesProjectCode: true,
        });
      },
      'format-write': async (ctx) => {
        const run = nodeExec(ctx, 'biome', ['format', '--write', '.']);
        return processPlan(ctx, 'format-write', run.command, run.args, {
          parser: 'biome',
          reason: 'Format the workspace with the project-local Biome formatter.',
          mutating: true,
          executesProjectCode: true,
        });
      },
      test: async (ctx) =>
        ctx.options.filter || ctx.options.coverage
          ? unavailable(
              ctx,
              'test',
              'The detected package script does not expose deterministic filter or coverage adapters.',
            )
          : scriptPlan(ctx, 'test', 'test'),
      build: async (ctx) => scriptPlan(ctx, 'build', 'build'),
      run: async (ctx) => scriptPlan(ctx, 'run', 'dev'),
      'debug-compile': async (ctx) => {
        return processPlan(ctx, 'debug-compile', 'bun', ['check', '--noEmit'], {
          parser: 'typescript',
          reason: 'Collect deterministic Bun TypeScript diagnostics.',
          executesProjectCode: false,
        });
      },
      'package-install': async (ctx) => {
        const manager = ctx.workspace.packageManager ?? 'npm';
        const args = ['install', ...(await noScriptsArgs(ctx, manager))];
        return processPlan(ctx, 'package-install', manager, args, {
          parser: 'package-text',
          reason: `Restore declared dependencies with ${manager} and ${scriptsNote(ctx)}.`,
          mutating: true,
          network: true,
          executesProjectCode: scriptsAllowed(ctx),
        });
      },
      'package-add': async (ctx) => {
        const names = packageNames(ctx);
        if (names.length === 0)
          return unavailable(ctx, 'package-add', 'At least one package name is required.');
        const manager = ctx.workspace.packageManager ?? 'npm';
        // `scope` decides the manifest section: npm/pnpm spell it --save-dev /
        // --save-optional, yarn/bun --dev / --optional.
        const scope = ctx.options.packageScope;
        const savePrefix = manager === 'npm' || manager === 'pnpm' ? '--save-' : '--';
        const scopeFlags =
          scope === 'development'
            ? [`${savePrefix}dev`]
            : scope === 'optional'
              ? [`${savePrefix}optional`]
              : [];
        const noScripts = await noScriptsArgs(ctx, manager);
        const declared = await declaredRanges(ctx, names);
        if ((manager === 'pnpm' || manager === 'bun') && declared) {
          // Their `add` writes the bare version. `update` installs exactly the named version
          // as well, and keeps the prefix and the section the package is declared with.
          return processPlan(ctx, 'package-add', manager, ['update', ...noScripts, ...names], {
            parser: 'package-text',
            reason: `Move declared packages to the named versions with ${manager} and ${scriptsNote(ctx)}.`,
            mutating: true,
            network: true,
            executesProjectCode: scriptsAllowed(ctx),
          });
        }
        const style = versionStyle(manager, declared);
        const args = [
          manager === 'npm' ? 'install' : 'add',
          ...noScripts,
          ...scopeFlags,
          ...style,
          ...names,
        ];
        return processPlan(ctx, 'package-add', manager, args, {
          parser: 'package-text',
          reason: `Add validated packages with ${manager} and ${scriptsNote(ctx)}.`,
          mutating: true,
          network: true,
          executesProjectCode: scriptsAllowed(ctx),
        });
      },
      'package-remove': async (ctx) => {
        const names = packageNames(ctx);
        if (names.length === 0)
          return unavailable(ctx, 'package-remove', 'At least one package name is required.');
        const manager = ctx.workspace.packageManager ?? 'npm';
        const noScripts = await noScriptsArgs(ctx, manager);
        const args =
          manager === 'npm'
            ? ['uninstall', ...noScripts, ...names]
            : ['remove', ...noScripts, ...names];
        return processPlan(ctx, 'package-remove', manager, args, {
          parser: 'package-text',
          reason: `Remove validated packages with ${manager} and ${scriptsNote(ctx)}.`,
          mutating: true,
          network: true,
          executesProjectCode: scriptsAllowed(ctx),
        });
      },
      'package-audit': async (ctx) => {
        const manager = ctx.workspace.packageManager ?? 'npm';
        // Yarn 2+ has no `audit` ("Couldn't find a script named audit"); its
        // auditor is `yarn npm audit`.
        const args =
          manager === 'yarn' && (await isYarnBerry(ctx))
            ? ['npm', 'audit', '--json']
            : ['audit', '--json'];
        return processPlan(ctx, 'package-audit', manager, args, {
          parser: 'npm-audit',
          reason: `Audit dependencies with the detected ${manager} package manager.`,
          network: true,
        });
      },
      'package-outdated': async (ctx) => {
        const manager = ctx.workspace.packageManager ?? 'npm';
        return processPlan(ctx, 'package-outdated', manager, ['outdated', '--json'], {
          parser: 'npm-outdated',
          reason: `Check outdated dependencies with ${manager}.`,
          network: true,
        });
      },
    }),
  };
}

export function javascriptProfile(): LanguageProfile {
  const ts = typescriptProfile();
  return {
    ...ts,
    id: 'javascript',
    displayName: 'JavaScript',
    extensions: Object.freeze(['.js', '.jsx', '.mjs', '.cjs']),
    lspLanguageIds: Object.freeze(['javascript', 'javascriptreact']),
    detectors: Object.freeze([
      { kind: 'config', filename: 'jsconfig.json', weight: 90 },
      { kind: 'manifest', filename: 'package.json', weight: 70 },
      { kind: 'lockfile', filename: 'pnpm-lock.yaml', weight: 30 },
      { kind: 'lockfile', filename: 'yarn.lock', weight: 30 },
      { kind: 'lockfile', filename: 'package-lock.json', weight: 30 },
      { kind: 'lockfile', filename: 'bun.lock', weight: 30 },
      { kind: 'lockfile', filename: 'bun.lockb', weight: 30 },
    ]),
    operations: Object.freeze({
      ...ts.operations,
      syntax: async (ctx: ProfileContext) =>
        internalPlan(
          ctx,
          'syntax',
          'typescript-parser',
          'Parse JavaScript with the TypeScript compiler API.',
        ),
    }),
  };
}

/**
 * The prefixes (`^`, `~`, or none) package.json declares for `name@version` arguments. Undefined
 * unless every argument moves a package that is already declared, in the section asked for.
 */
async function declaredRanges(
  ctx: ProfileContext,
  names: readonly string[],
): Promise<string[] | undefined> {
  let manifest: Record<string, Record<string, unknown> | undefined>;
  try {
    manifest = JSON.parse(await readFile(path.join(ctx.workspace.root, 'package.json'), 'utf8'));
  } catch {
    return undefined;
  }
  const scope = ctx.options.packageScope;
  const sections = [
    ...(!scope || scope === 'runtime' ? ['dependencies'] : []),
    ...(!scope || scope === 'development' ? ['devDependencies'] : []),
    ...(!scope || scope === 'optional' ? ['optionalDependencies'] : []),
  ];
  const prefixes = names.map((spec) => {
    const name = /^(.+)@\d+\.\d+\.\d+[\w.+-]*$/.exec(spec)?.[1];
    const range = name && sections.map((section) => manifest?.[section]?.[name]).find(Boolean);
    if (typeof range !== 'string') return undefined;
    const form = /^\s*(?:([~^])\s*v?\d+(?:\.\d+){0,2}|=?\s*v?\d+\.\d+\.\d+)[\w.+-]*\s*$/.exec(
      range,
    );
    return form ? (form[1] ?? '') : undefined;
  });
  return prefixes.every((prefix) => prefix !== undefined) ? (prefixes as string[]) : undefined;
}

/**
 * npm writes `^` before a version it is given and Yarn writes none; one flag covers the whole
 * command. Yarn 1 has no way to keep a `^` together with the version that was asked for.
 */
function versionStyle(manager: string, declared: readonly string[] | undefined): string[] {
  const [prefix] = declared ?? [];
  if (prefix === undefined || !declared?.every((other) => other === prefix)) return [];
  if (manager === 'yarn') return prefix === '~' ? ['--tilde'] : [];
  if (manager !== 'npm') return [];
  return prefix === '' ? ['--save-exact'] : prefix === '~' ? ['--save-prefix=~'] : [];
}
