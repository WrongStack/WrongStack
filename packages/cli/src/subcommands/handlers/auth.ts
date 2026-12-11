import type { NativeCloudSettings } from '@wrongstack/core/cloud-provider';
import { color, toErrorMessage } from '@wrongstack/core/utils';
import { authProfileAliasError } from '@wrongstack/providers';
import { retiredProviderAuthLoginHint } from '@wrongstack/providers/oauth';
import { parseAuthFlags } from '../../arg-parser.js';
import { createAuthAuditLogger, resolveAuditSink } from '../../auth-menu/auth-menu-audit.js';
import {
  type AuthMenuDeps,
  providerAuthStrategiesFor,
  resolveOAuthKind,
  runAuthDirect,
  runAuthLocal,
  runAuthMenu,
  runOAuthLoginKind,
} from '../../auth-menu/index.js';
import { createHqCredentialService, formatHqImportReport } from '../../hq-vault/flow.js';
import { activeProfileConfigPath } from '../../profile-config-path.js';
import { providerCloudConfig } from '../../provider-cloud-config.js';
import {
  loadConfigProviders,
  maskedKey,
  mutateConfigProviders,
  normalizeKeys,
} from '../../provider-config-utils.js';
import type { SubcommandHandler } from '../contracts.js';
import { restoreFlags } from '../flags.js';
import { renderAuthLocalHelpToString, wantsLocalHelp } from './auth-local-help.js';

export const authCmd: SubcommandHandler = async (args, deps) => {
  // `parseArgs` strips these before the dispatcher calls us — see restoreFlags.
  // Without them `auth my-proxy --family openai-compatible --base-url ...`
  // exited 1 with "Pass --family ..." — naming the flag just passed.
  args = restoreFlags(args, deps, [
    'label',
    'alias',
    'family',
    'base-url',
    'env',
    // `auth local` flags — see the `local` branch below.
    'name',
    'no-key',
    'skip-key',
    'no-probe',
    'skip-probe',
    'probe-only',
    'model',
    'm',
    'max-output',
    'audit',
    'help',
    'h',
  ]);
  const flags = parseAuthFlags(args);
  const profileConfigPath = activeProfileConfigPath(deps.paths, deps.config);
  const menuDeps: AuthMenuDeps = {
    renderer: deps.renderer,
    reader: deps.reader,
    modelsRegistry: deps.modelsRegistry,
    vault: deps.vault,
    profileConfigPath,
  };

  if (flags.positional[0] !== 'local' && (args.includes('--help') || args.includes('-h'))) {
    deps.renderer.write(
      [
        'Usage: wstack auth',
        '  wstack auth <provider-type> --alias <account>  Create a separately keyed auth profile',
        '  wstack auth login <strategy> --alias <account>  Sign in to an auth profile',
        '  wstack auth <saved-alias> --label <key-label>  Add a key inside an existing profile',
        '  wstack auth list | status <alias> | remove <alias>',
        '  wstack auth cloud <alias> [--region|--project|--location|--resource-name <value>] [clear]',
        '',
        'Fallback targets are <auth-profile-alias>/<model-id>; provider type chooses the transport.',
        'Direct flags: --alias, --label, --family, --base-url, --env',
        '',
      ].join('\n'),
    );
    return 0;
  }

  // No args → interactive menu
  if (flags.alias !== undefined) {
    const invalid = authProfileAliasError(flags.alias.trim());
    if (invalid) {
      deps.renderer.writeError(invalid);
      return 1;
    }
  }
  if (flags.positional.length === 0) {
    return runAuthMenu(menuDeps);
  }

  const first = flags.positional[0]!;
  if (first === 'cloud') {
    try {
      const id = flags.positional[1];
      if (!id)
        throw new Error(
          'Usage: wstack auth cloud <saved-provider> [--region value|--project value|--location value|--resource-name value] [clear]',
        );
      const updates: NativeCloudSettings = {};
      for (const [flag, field] of [
        ['region', 'region'],
        ['project', 'project'],
        ['location', 'location'],
        ['resource-name', 'resourceName'],
      ] as const) {
        const value = deps.flags?.[flag];
        if (value !== undefined && typeof value !== 'string')
          throw new Error(`--${flag} requires a value`);
        if (typeof value === 'string') updates[field] = value;
      }
      const cloud = await providerCloudConfig(
        id,
        flags.positional[2] === 'clear' ? null : Object.keys(updates).length ? updates : undefined,
        profileConfigPath,
        deps.vault,
      );
      deps.renderer.write(`${JSON.stringify({ provider: id, cloud }, null, 2)}\n`);
      return 0;
    } catch (error) {
      deps.renderer.writeError(
        error instanceof Error ? error.message : 'Cloud configuration failed',
      );
      return 1;
    }
  }

  // `wstack auth list` / `wstack auth ls` — quick listing
  // `wstack auth import --from hq [profile-id …]` — providers from the HQ key vault.
  if (first === 'import') {
    const from = deps.flags?.['from'];
    if (from !== 'hq') {
      deps.renderer.writeError(
        'Usage: wstack auth import --from hq [profile-id …]  (enroll first: wstack hq enroll <url> <token>)',
      );
      return 1;
    }
    const profileIds = flags.positional.slice(1);
    try {
      const report = await createHqCredentialService(menuDeps).importKeys(
        profileIds.length > 0 ? { profileIds } : {},
      );
      for (const line of formatHqImportReport(report)) deps.renderer.write(`${line}\n`);
      return 0;
    } catch (error) {
      deps.renderer.writeError(toErrorMessage(error));
      return 1;
    }
  }

  if (first === 'list' || first === 'ls') {
    return runAuthList(menuDeps);
  }

  // `wstack auth local` — quick-add Ollama / vLLM / LM Studio.
  //
  // There was NO dispatch branch for this at all: `auth local` fell through to
  // `runAuthDirect({providerId: 'local'})` and exited 1 with
  // `Provider "local" not in catalog`, and `auth local --help` printed the same
  // error instead of the help block that `wstack --help` advertises and
  // `init.ts` recommends. `runAuthLocal` was reachable only from the
  // interactive menu and the WebUI panel service, so every documented
  // `LOCAL_AUTH_FLAGS` switch was unreachable from the CLI.
  if (first === 'local') {
    if (wantsLocalHelp(args)) {
      deps.renderer.write(`${renderAuthLocalHelpToString()}\n`);
      return 0;
    }
    const value = (name: string): string | undefined => {
      const i = args.indexOf(`--${name}`);
      return i >= 0 ? args[i + 1] : undefined;
    };
    const has = (...names: string[]): boolean => names.some((n) => args.includes(`--${n}`));
    const maxOutputRaw = value('max-output');
    const maxOutput = has('max-output') ? Number(maxOutputRaw?.trim() || Number.NaN) : undefined;
    const modelIdx = args.indexOf('--model') >= 0 ? args.indexOf('--model') : args.indexOf('-m');
    return runAuthLocal(menuDeps, {
      name: flags.positional[1] ?? value('name'),
      alias: flags.alias,
      baseUrl: flags.baseUrl ?? value('base-url'),
      label: flags.label,
      skipKey: has('no-key', 'skip-key'),
      noProbe: has('no-probe', 'skip-probe'),
      probeOnly: has('probe-only'),
      maxOutput,
      // `--audit [target]` → the documented JSONL sink (stdout / stderr /
      // file). Absent → the no-op logger, so the default stays silent.
      audit: createAuthAuditLogger(resolveAuditSink(flags.audit)),
      // Bare `--model` (no value, or followed by another flag) clears the
      // allowlist, which is why an empty string is meaningful here.
      ...(modelIdx >= 0
        ? { models: args[modelIdx + 1]?.startsWith('-') ? '' : (args[modelIdx + 1] ?? '') }
        : {}),
    });
  }

  // `wstack auth status <provider>` — detailed view
  if (first === 'status') {
    const pid = flags.positional[1];
    if (!pid) {
      deps.renderer.writeError('Usage: wstack auth status <provider>');
      return 1;
    }
    return runAuthStatus(menuDeps, pid);
  }

  // `wstack auth remove <provider>` / `wstack auth rm <provider>` — quick delete
  if (first === 'remove' || first === 'rm') {
    const pid = flags.positional[1];
    if (!pid) {
      deps.renderer.writeError('Usage: wstack auth remove <provider> [--force]');
      return 1;
    }
    // The global parser lifts `--force` into deps.flags; a direct call keeps it in args.
    const force = deps.flags?.['force'] === true || args.includes('--force');
    return runAuthRemove(menuDeps, pid, force);
  }

  // `wstack auth login <strategy>` — registry-backed interactive provider auth.
  if (first === 'login') {
    const pid = (flags.positional[1] ?? '').toLowerCase();
    // Bare `wstack auth login` keeps its historical default: ChatGPT.
    if (!pid) return runOAuthLoginKind(menuDeps, 'chatgpt', { providerId: flags.alias });
    const retiredHint = retiredProviderAuthLoginHint(pid);
    if (retiredHint) {
      deps.renderer.writeError(retiredHint);
      return 1;
    }
    // Numeric picks are a menu affordance, not a CLI one — `auth login 2`
    // is a typo, not a request for the second strategy.
    const kind = resolveOAuthKind(pid, { allowNumeric: false, deps: menuDeps });
    if (kind) return runOAuthLoginKind(menuDeps, kind, { providerId: flags.alias });
    const available = providerAuthStrategiesFor(menuDeps);
    deps.renderer.writeError(`Unknown OAuth login strategy "${pid}".`);
    for (const strategy of available) {
      deps.renderer.write(
        color.dim(`  Sign in with ${strategy.label}: `) +
          color.bold(`wstack auth login ${strategy.id}`) +
          '\n',
      );
    }
    deps.renderer.write(
      color.dim('  For an API key instead: ') + color.bold(`wstack auth ${pid}`) + '\n',
    );
    return 1;
  }

  // `wstack auth <provider>` — direct add
  return runAuthDirect(menuDeps, {
    providerId: first,
    alias: flags.alias,
    label: flags.label,
    family: flags.family,
    baseUrl: flags.baseUrl,
    envVars: flags.envVars,
  });
};

/** Quick read-only listing of all saved providers and their keys. */
async function runAuthList(deps: AuthMenuDeps): Promise<number> {
  let providers: Record<string, unknown>;
  try {
    providers = await loadConfigProviders(deps.profileConfigPath, deps.vault);
  } catch (err) {
    deps.renderer.writeError(`Could not read config: ${(err as Error).message}`);
    return 1;
  }

  const ids = Object.keys(providers).sort();

  if (ids.length === 0) {
    deps.renderer.write(
      `${color.dim('No providers configured.')}\n` +
        `${color.dim('Run')} ${color.bold('wstack auth')} ${color.dim('to add one.')}\n`,
    );
    return 0;
  }

  deps.renderer.write(`\n${color.bold('Saved providers')} ${color.dim(`(${ids.length})`)}\n\n`);

  for (const id of ids) {
    const cfg = providers[id] as
      | {
          type?: string;
          family?: string;
          baseUrl?: string;
          activeKey?: string;
          apiKeys?: { label: string; apiKey: string; createdAt: string }[];
          apiKey?: string;
          models?: string[];
        }
      | undefined;
    if (!cfg) continue;

    const keys = normalizeKeys(cfg as Parameters<typeof normalizeKeys>[0]);
    const active = cfg.activeKey ?? keys[0]?.label;
    const famTag = cfg.family ? `${cfg.family}` : color.amber('no-family');
    const aliasHint = cfg.type && cfg.type !== id ? color.dim(` (→ ${cfg.type})`) : '';
    const modelHint =
      cfg.models && cfg.models.length > 0 ? color.dim(` [${cfg.models.length} models]`) : '';

    deps.renderer.write(`  ${color.bold(id)}${aliasHint}\n`);
    deps.renderer.write(
      `    family:  ${famTag}  baseUrl: ${cfg.baseUrl ?? color.dim('unset')}${modelHint}\n`,
    );

    if (keys.length === 0) {
      deps.renderer.write(`    ${color.amber('no keys')}\n`);
    } else {
      deps.renderer.write(
        `    ${color.dim(`${keys.length} key${keys.length === 1 ? '' : 's'}:`)}\n`,
      );
      for (const k of keys) {
        const marker = k.label === active ? color.green('●') : color.dim('○');
        deps.renderer.write(
          `      ${marker} ${k.label.padEnd(18)} ${maskedKey(k.apiKey)}  ${color.dim(k.createdAt)}\n`,
        );
      }
    }
    deps.renderer.write('\n');
  }

  deps.renderer.write(color.dim(`Manage: wstack auth   Add key: wstack auth <provider>\n`));
  return 0;
}

/** Detailed view of a single provider. */
async function runAuthStatus(deps: AuthMenuDeps, providerId: string): Promise<number> {
  let providers: Record<string, unknown>;
  try {
    providers = await loadConfigProviders(deps.profileConfigPath, deps.vault);
  } catch (err) {
    deps.renderer.writeError(`Could not read config: ${(err as Error).message}`);
    return 1;
  }

  const cfg = providers[providerId] as
    | {
        type?: string;
        family?: string;
        baseUrl?: string;
        activeKey?: string;
        envVars?: string[];
        models?: string[];
        apiKeys?: { label: string; apiKey: string; createdAt: string }[];
        apiKey?: string;
      }
    | undefined;

  if (!cfg) {
    deps.renderer.writeError(`Provider "${providerId}" not found in config.`);
    deps.renderer.write(
      color.dim(`Run ${color.bold('wstack auth list')} to see saved providers.\n`),
    );
    return 1;
  }

  const keys = normalizeKeys(cfg as Parameters<typeof normalizeKeys>[0]);
  const active = cfg.activeKey ?? keys[0]?.label;

  const lines: string[] = [
    `\n${color.bold(providerId)} ${cfg.family ? color.dim(`[${cfg.family}]`) : color.amber('[no family]')}`,
    '',
    `  type:    ${color.cyan(cfg.type ?? providerId)}`,
    `  family:  ${cfg.family ? color.cyan(cfg.family) : color.dim('unset')}`,
    `  baseUrl: ${cfg.baseUrl ? color.cyan(cfg.baseUrl) : color.dim('unset')}`,
  ];

  if (cfg.models?.length) {
    lines.push(`  models:  ${color.cyan(cfg.models.join(', '))}`);
  }
  if (cfg.envVars?.length) {
    lines.push(`  envVars: ${color.cyan(cfg.envVars.join(', '))}`);
  }
  lines.push('');

  if (keys.length === 0) {
    lines.push(color.amber('  (no keys saved)'));
  } else {
    lines.push(`  ${color.dim('Keys:')}`);
    for (const k of keys) {
      const marker = k.label === active ? color.green('●') : color.dim('○');
      lines.push(
        `    ${marker} ${color.bold(k.label.padEnd(18))} ${maskedKey(k.apiKey)}  ${color.dim(k.createdAt)}`,
      );
    }
  }

  lines.push('');
  lines.push(color.dim(`Manage: wstack auth → pick ${providerId}`));
  deps.renderer.write(lines.join('\n') + '\n');
  return 0;
}

/** Quick removal of a provider without the interactive menu. */
async function runAuthRemove(
  deps: AuthMenuDeps,
  providerId: string,
  force = false,
): Promise<number> {
  const providers = await loadConfigProviders(deps.profileConfigPath, deps.vault);
  if (!providers[providerId]) {
    deps.renderer.writeError(`Provider "${providerId}" not found.`);
    return 1;
  }

  // Confirm before deleting unless --force
  if (!force) {
    deps.renderer.write(
      `${color.amber('!')} This will remove "${providerId}" and all its saved keys.\n`,
    );
    const answer = (
      await deps.reader.readLine(`  ${color.amber('?')} Confirm removal? ${color.dim('[y/N]')} `)
    )
      .trim()
      .toLowerCase();

    if (answer !== 'y' && answer !== 'yes') {
      deps.renderer.write(color.dim('Cancelled.\n'));
      return 0;
    }
  }

  try {
    await mutateConfigProviders(deps.profileConfigPath, deps.vault, (all) => {
      delete all[providerId];
    });
    deps.renderer.write(`  ${color.green('✓')} Removed ${color.bold(providerId)}.\n`);
    return 0;
  } catch (err) {
    deps.renderer.writeError(`Failed to remove: ${(err as Error).message}`);
    return 1;
  }
}
