import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type { ConfigStore } from '@wrongstack/contracts/types';
import { ConfigError, ERROR_CODES, FsError, type SecretVault } from '@wrongstack/contracts/types';
import { decryptConfigSecretsForRewrite, encryptConfigSecrets } from '@wrongstack/core/security';
import { listInProjectDeniedPaths } from '@wrongstack/core/storage';
import { atomicWrite, deepMerge, withFileLock } from '@wrongstack/core/utils';
import { appendHistory, backupCurrent } from './config-history.js';

/** Configuration and storage dependencies needed to persist a setting.
 *  This is safe to call from non-interactive surfaces such as the TUI,
 *  headless runs, and the arg-driven `/settings` slash command. */
interface PersistSettingDeps {
  configStore: ConfigStore;
  /** Path to the active profile config (~/.wrongstack/profiles/<name>/config.json). */
  profileConfigPath: string;
  /** Per-project config path (<project>/.wrongstack/config.json).
   *  Used when configScope === 'project'. Lives inside the project
   *  root so it can be gitignored or team-shared. */
  inProjectConfigPath?: string | undefined;
  vault: SecretVault;
  /** Force writes to the active profile config even when configScope is project. */
  forceGlobal?: boolean | undefined;
  /**
   * Optional resolver that recomputes the profile config path for a given
   * profile name. When set, {@link resolveActualTarget} uses this to
   * re-resolve the target path when `decrypted.activeProfile` differs from
   * the one used to compute `profileConfigPath`. This prevents the write
   * from landing in the wrong profile when the mutator changes activeProfile.
   */
  resolveProfilePath?: ((profileName: string) => string) | undefined;
  /** Skip the live ConfigStore mirror when a caller is persisting a secondary split target. */
  updateStore?: boolean | undefined;
}

export function resolvePersistPath(deps: PersistSettingDeps): string {
  if (deps.forceGlobal) return deps.profileConfigPath;
  const scope = (deps.configStore.get() as { configScope?: string | undefined }).configScope;
  if (scope === 'project' && deps.inProjectConfigPath) {
    return deps.inProjectConfigPath;
  }
  // Default user scope always means the active profile, never the root bootstrap.
  return deps.profileConfigPath;
}

/**
 * Re-resolve the target path after a mutator may have changed configScope.
 * Handles the two settings targets: project config or active profile config.
 */
export function resolveActualTarget(
  deps: PersistSettingDeps,
  decrypted: Record<string, unknown>,
  fallbackPath: string,
): string {
  if (deps.forceGlobal) return deps.profileConfigPath;
  const newScope = decrypted.configScope as string | undefined;
  // Recompute profile path when activeProfile changed in the mutation block.
  const newProfileName = decrypted.activeProfile as string | undefined;
  const effectiveProfilePath =
    newProfileName && deps.resolveProfilePath
      ? deps.resolveProfilePath(newProfileName)
      : deps.profileConfigPath;
  if (newScope === 'project' && deps.inProjectConfigPath) {
    return deps.inProjectConfigPath;
  }
  if (newScope === 'global') {
    return effectiveProfilePath;
  }
  return fallbackPath;
}

/**
 * Returns true when the target path is the trusted active-profile config, so
 * secrets are NOT stripped before writing.
 * Returns false for project-scoped paths where credentials must be filtered.
 */
function isProfileOrGlobalTarget(actualTarget: string, deps: PersistSettingDeps): boolean {
  return (
    !deps.inProjectConfigPath ||
    path.resolve(actualTarget) !== path.resolve(deps.inProjectConfigPath)
  );
}

async function ensureProjectDir(filePath: string): Promise<void> {
  const dir = path.dirname(filePath);
  try {
    await fs.mkdir(dir, { recursive: true });
  } catch {
    // Directory already exists or is inaccessible — the write will surface the real error.
  }
}

/**
 * Fields that are safe to persist in a per-project `.wrongstack/config.json`.
 * Credential-bearing fields (apiKey, providers, sync) MUST NOT appear here —
 * they stay in the active profile config only. The active profile always gets the
 * full unfiltered object.
 *
 * When adding a field here, ask: "Would I commit this to a shared repo?"
 * If the answer is no, it doesn't belong on this list.
 */
const PROJECT_SAFE_FIELDS = new Set([
  'version',
  'model',
  'cwd',
  'fallbackModels',
  'fallbackBridge',
  // Kept in sync with core's IN_PROJECT_ALLOWED_KEYS (config-loader.ts): these
  // model-routing prefs are explicitly safe to READ from a per-project config,
  // so the writer must not strip them — otherwise a scope=project /fallback
  // profile/fav write (or a TUI full-config write under project scope) would be
  // silently dropped while the loader would happily accept them on next boot.
  'fallbackProfiles',
  'fallbackProfile',
  'favoriteModels',
  'disabledModels',
  'disabledProviders',
  'favoriteModelsOnly',
  'modelAvailabilitySchedule',
  'fallbackAuto',
  'fallbackStickiness',
  'fallbackGateSeconds',
  'models',
  'modelMatrix',
  'modelTiers',
  'maxConcurrent',
  'autonomy',
  // Display-only, allowed by the loader too: without them every project-scope
  // write deleted the user's `startupAnnounce` / `icons` from the file.
  'startupAnnounce',
  'icons',
  'nextPrediction',
  'debugStream',
  'configScope',
  'features',
  'context',
  'log',
  'session',
  'indexing',
  'tools',
  'launch',
  'circuitBreaker',
  'adaptiveConcurrency',
  'modelRuntime',
  'Sage',
  'skills',
  'chronicle',
  'uiLocale',
  'themePreset',
]);

// Core's own in-project deny list, not a copy: the write boundary must be at
// least as strict as the read boundary, or a setting reports success for a
// value the next boot deliberately discards. A hand-kept mirror here drifted
// (`autonomy.nextSteps`, `tools.sandbox.*`).
const PROJECT_DENIED_PATHS = listInProjectDeniedPaths();

function deleteProjectDeniedPath(target: Record<string, unknown>, dotted: string): void {
  const parts = dotted.split('.');
  const leaf = parts.pop();
  if (!leaf) return;
  let cursor: Record<string, unknown> = target;
  for (const part of parts) {
    const next = cursor[part];
    if (!next || typeof next !== 'object' || Array.isArray(next)) return;
    cursor = next as Record<string, unknown>;
  }
  delete cursor[leaf];
}

/**
 * Strip credential-bearing and machine-specific fields from a config object
 * so it is safe to write into a per-project `.wrongstack/config.json` file.
 * Returns a new object — the original is not mutated.
 */
export function filterSafeForProject(cfg: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(cfg)) {
    if (PROJECT_SAFE_FIELDS.has(key)) {
      out[key] = structuredClone(value);
    }
  }
  for (const denied of PROJECT_DENIED_PATHS) deleteProjectDeniedPath(out, denied);
  return out;
}

async function readConfigForRewrite(
  filePath: string,
  vault: SecretVault,
): Promise<Record<string, unknown>> {
  let raw: string;
  let fileExists = true;
  try {
    raw = await fs.readFile(filePath, 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw new FsError({
        message: `Could not read ${filePath}`,
        code: ERROR_CODES.FS_READ_FAILED,
        path: filePath,
        cause: err,
      });
    }
    fileExists = false;
    raw = '{}';
  }

  try {
    const text = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw;
    const parsed: unknown = JSON.parse(text);
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Config root must be a JSON object');
    }
    return decryptConfigSecretsForRewrite(parsed as Record<string, unknown>, vault) as Record<
      string,
      unknown
    >;
  } catch (err) {
    if (fileExists) {
      throw new ConfigError({
        message: `Config at ${filePath} is not valid JSON`,
        code: ERROR_CODES.CONFIG_PARSE_FAILED,
        context: { path: filePath },
        cause: err,
      });
    }
    return {};
  }
}

async function writeConfigMutation(
  deps: PersistSettingDeps,
  mutator: (config: Record<string, unknown>) => void,
): Promise<Record<string, unknown>> {
  const sourcePath = resolvePersistPath(deps);
  await ensureProjectDir(sourcePath);

  let mutated: Record<string, unknown> = {};
  let sourceBefore: Record<string, unknown> = {};
  let actualTarget = sourcePath;
  let wroteSource = false;

  await withFileLock(sourcePath, async () => {
    mutated = await readConfigForRewrite(sourcePath, deps.vault);
    sourceBefore = structuredClone(mutated);
    mutator(mutated);
    actualTarget = resolveActualTarget(deps, mutated, sourcePath);
    if (actualTarget !== sourcePath) return;

    const toWrite = isProfileOrGlobalTarget(actualTarget, deps)
      ? mutated
      : filterSafeForProject(mutated);
    await backupCurrent(undefined, actualTarget);
    await atomicWrite(
      actualTarget,
      JSON.stringify(encryptConfigSecrets(toWrite, deps.vault), null, 2),
      { mode: 0o600 },
    );
    try {
      await appendHistory(sourceBefore, toWrite, 'Settings updated', undefined, actualTarget);
    } catch {
      // The config write is authoritative; history is best-effort.
    }
    wroteSource = true;
  });

  if (!wroteSource) {
    await ensureProjectDir(actualTarget);
    await withFileLock(actualTarget, async () => {
      const destinationBefore = await readConfigForRewrite(actualTarget, deps.vault);
      const effectiveConfig = deepMerge(destinationBefore, mutated) as Record<string, unknown>;
      const toWrite = isProfileOrGlobalTarget(actualTarget, deps)
        ? effectiveConfig
        : filterSafeForProject(effectiveConfig);
      await backupCurrent(undefined, actualTarget);
      await atomicWrite(
        actualTarget,
        JSON.stringify(encryptConfigSecrets(toWrite, deps.vault), null, 2),
        { mode: 0o600 },
      );
      try {
        await appendHistory(
          destinationBefore,
          toWrite,
          'Settings scope changed and settings were updated',
          undefined,
          actualTarget,
        );
      } catch {
        // The config write is authoritative; history is best-effort.
      }
    });
  }

  return mutated;
}

/**
 * Read the config file, apply `mutator` to its `autonomy` block, and write it
 * back atomically (then mirror into the in-memory config store). Pure I/O — no
 * terminal interaction — so it works identically under the plain REPL and the
 * Ink TUI.
 */
export async function persistAutonomySetting(
  deps: PersistSettingDeps,
  mutator: (autonomy: {
    autoProceedDelayMs?: number | undefined;
    defaultMode?: string | undefined;
    enhance?: boolean | undefined;
    enhanceDelayMs?: number | undefined;
    enhanceLanguage?: string | undefined;
  }) => void,
): Promise<void> {
  const decrypted = await writeConfigMutation(deps, (config) => {
    const autonomy = (config.autonomy as Record<string, unknown>) ?? {};
    mutator(
      autonomy as { autoProceedDelayMs?: number | undefined; defaultMode?: string | undefined },
    );
    config.autonomy = autonomy;
  });

  // Also update the in-memory config store so changes are immediately visible
  if (deps.updateStore !== false) {
    deps.configStore.update({
      autonomy: decrypted.autonomy as Parameters<typeof deps.configStore.update>[0]['autonomy'],
    });
  }
}

/**
 * Read the config file, apply `mutator` to the full decrypted object, and
 * write it back atomically. This is used for small top-level settings that do
 * not warrant a dedicated helper.
 */
export async function persistConfigSetting(
  deps: PersistSettingDeps,
  mutator: (config: Record<string, unknown>) => void,
): Promise<void> {
  const decrypted = await writeConfigMutation(deps, mutator);
  if (deps.updateStore !== false) {
    deps.configStore.update(decrypted as Parameters<typeof deps.configStore.update>[0]);
  }
}

/**
 * Persist Telegram plugin config to `extensions.telegram` in the active profile config
 * file. Mirrors `persistAutonomySetting` — reads the config, applies the
 * mutator, encrypts secrets, writes atomically, then updates ConfigStore.
 */
export async function persistTelegramConfig(
  deps: PersistSettingDeps,
  mutator: (telegram: Record<string, unknown>) => void,
): Promise<void> {
  const decrypted = await writeConfigMutation({ ...deps, forceGlobal: true }, (config) => {
    const extensions = (config.extensions as Record<string, Record<string, unknown>>) ?? {};
    const telegram = extensions.telegram ?? {};
    mutator(telegram);
    extensions.telegram = telegram;
    config.extensions = extensions;
  });
  // Encrypting a new secret can create the vault key and schedule Windows ACL
  // hardening. Do not let a short-lived setup command return while that work
  // (and any warning it emits) is still detached from the command lifecycle.
  await deps.vault.flushHardening?.();

  // Also update the in-memory config store so changes are immediately visible
  deps.configStore.update({
    extensions: decrypted.extensions as NonNullable<
      Parameters<typeof deps.configStore.update>[0]['extensions']
    >,
  });
}

/**
 * Derive the filesystem-access pair (`features.allowOutsideProjectRoot` and
 * `tools.restrictToProjectRoot`) from a save input. The two are inverses
 * of each other and the codebase intentionally keeps both in sync for
 * backward compatibility with older readers that only know about
 * `tools.restrictToProjectRoot`.
 *
 * Single source of truth: `allowOutsideProjectRoot`. If the caller only
 * sets `restrictFsToRoot`, it is converted to its inverse. If both are
 * set (which the picker should not do, but defensive code paths may),
 * `allowOutsideProjectRoot` wins. Returns `undefined` if neither is set,
 * so the caller can skip the write.
 *
 * The input is duck-typed (only the two relevant fields are read) so any
 * caller can pass a partial shape: the TUI's full `LiveSettingsInput`,
 * a slash-command's `{ restrictFsToRoot: boolean }`, or any future
 * save-handler that only carries these two knobs.
 */
export function deriveFsAccessPair(input: {
  allowOutsideProjectRoot?: boolean | undefined;
  restrictFsToRoot?: boolean | undefined;
}): { allowOutsideProjectRoot: boolean; restrictToProjectRoot: boolean } | undefined {
  if (input.allowOutsideProjectRoot !== undefined) {
    const allow = input.allowOutsideProjectRoot;
    return { allowOutsideProjectRoot: allow, restrictToProjectRoot: !allow };
  }
  if (input.restrictFsToRoot !== undefined) {
    const restrict = input.restrictFsToRoot;
    return { allowOutsideProjectRoot: !restrict, restrictToProjectRoot: restrict };
  }
  return undefined;
}
