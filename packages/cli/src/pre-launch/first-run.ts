/**
 * First-run gate — the screen a user sees when WrongStack has no way to reach
 * a model yet.
 *
 * WHY IT IS A SEPARATE SCREEN. The launch picker lists the models.dev catalog:
 * ~190 providers, almost all of them unknown to a newcomer, none of them
 * usable without a credential. Dropping a first-time user into that list is a
 * dead end — every choice leads to a session whose first request fails, and
 * cancelling exits the process before the TUI (and therefore `/auth`) is ever
 * reachable. This gate runs BEFORE the picker and only when nothing is
 * configured, so the catalog wall is never a newcomer's first impression.
 *
 * Sign-in, API keys and local models use the same auth flows as `wstack auth`.
 * Setup mode lets the user enter the app before connecting a model.
 */

import type { Config, ModelsRegistry, SecretVault } from '@wrongstack/contracts/types';
import { hasProviderCredential } from '@wrongstack/core/models';
import { color, toErrorMessage } from '@wrongstack/core/utils';
import { PROVIDER_DEFINITIONS } from '@wrongstack/providers/definitions';
import { detectInstalledAcpClients } from '@wrongstack/runtime/host';
import { writeAcpClients } from '../acp-client-inventory.js';
import { addFromCatalog } from '../auth-menu/add-provider.js';
import { runAuthLocal } from '../auth-menu/local.js';
import { runOAuthLoginKind, runOAuthLoginMenu } from '../auth-menu/oauth-menu.js';
import type { AuthMenuDeps } from '../auth-menu/types.js';
import type { ReadlineInputReader } from '../input-reader.js';
import { boxBottom, boxDivider, boxRow, boxTop, theme } from '../picker-ui.js';
import { resolveActiveApiKey } from '../provider-config-utils.js';
import { isKeylessLocalProvider } from '../provider-helpers.js';
import type { TerminalRenderer } from '../renderer.js';

/**
 * Does this machine have ANY way to reach a model right now?
 *
 * Three independent sources, checked cheapest-first:
 *   1. A saved provider carrying a key or an OAuth token (`apiKeys[]`), or a
 *      keyless loopback gateway (Ollama / LM Studio / vLLM / OmniRoute).
 *   2. An env var named by a provider WrongStack ships a definition for. This
 *      list is local and always complete, so it answers correctly offline and
 *      even when the catalog has been pruned.
 *   3. An env var named by a catalog provider — covers providers that exist
 *      only in models.dev. Skipped without complaint when the catalog is
 *      unavailable; sources 1 and 2 already cover the common cases.
 *
 * Deliberately generous: a false positive only means the user sees the normal
 * picker (which they can still act on), while a false negative would push a
 * configured user through an onboarding screen they do not need.
 */
export async function hasAnyCredential(
  config: Config,
  modelsRegistry: ModelsRegistry,
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<boolean> {
  for (const cfg of Object.values(config.providers ?? {})) {
    if (!cfg) continue;
    if (resolveActiveApiKey(cfg) !== undefined) return true;
    if (isKeylessLocalProvider({ apiBase: cfg.baseUrl, envVars: cfg.envVars })) return true;
    // A saved entry naming its own env vars counts when one of them is set.
    if ((cfg.envVars ?? []).some((name) => !!env[name])) return true;
  }

  for (const definition of Object.values(PROVIDER_DEFINITIONS)) {
    if (definition.envVars.some((name) => !!env[name])) return true;
  }

  try {
    const catalog = await modelsRegistry.listProviders();
    for (const provider of catalog) {
      if (hasProviderCredential(provider, config, env)) return true;
    }
  } catch {
    // Catalog unavailable — the two local sources above already answered.
  }
  return false;
}

export type FirstRunOutcome =
  /** A credential was added. The caller must reload config from disk. */
  | { kind: 'configured' }
  /** User chose to continue with no model connected. */
  | { kind: 'setup-mode' }
  /** User quit. The caller should exit 0 — this is not an error. */
  | { kind: 'quit' };

export interface FirstRunDeps {
  renderer: TerminalRenderer;
  reader: ReadlineInputReader;
  modelsRegistry: ModelsRegistry;
  vault: SecretVault;
  profileConfigPath: string;
  /** Re-read after each auth flow so the loop can tell whether it succeeded. */
  reloadConfig: () => Promise<Config>;
}

function renderWelcome(renderer: TerminalRenderer, clientNames: readonly string[]): void {
  const options = [
    ['1', 'Continue with ChatGPT', 'authorize plan usage in your browser'],
    ['2', 'Add an API key', 'Anthropic · OpenAI · Google · OpenRouter'],
    ['3', 'Use a local server', 'Ollama · LM Studio · vLLM · OmniRoute'],
    ['4', 'Continue without a key', 'explore without connecting a model'],
    ['5', 'Other account sign-ins', 'GitHub Copilot · OpenRouter · …'],
    ['6', 'Use with an ACP client', 'see installed clients and setup'],
  ] as const;
  const row = (label: string) => boxRow(color.dim(label)) + '\n';

  renderer.write('\n' + boxTop('Welcome to WrongStack') + '\n');
  renderer.write(row('Connect a provider, then choose your default model.'));
  renderer.write(boxDivider() + '\n');
  for (const [number, label, description] of options) {
    renderer.write(
      boxRow(theme.accent(number) + '  ' + color.bold(label.padEnd(23)) + color.dim(description)) +
        '\n',
    );
  }
  renderer.write(boxDivider() + '\n');
  if (clientNames.length) {
    renderer.write(row('Editors and ACP clients found on this computer:'));
    for (const name of clientNames) renderer.write(row('  • ' + name));
  }
  renderer.write(row('Manage connections later with /auth or wstack auth.'));
  renderer.write(boxBottom() + '\n');
}

/**
 * Run the first-run gate. Loops until the user configures a credential,
 * chooses setup mode, or quits — a failed or abandoned auth flow returns here
 * rather than falling through to the picker, which would be the same dead end
 * this screen exists to remove.
 */
export async function runFirstRunSetup(deps: FirstRunDeps): Promise<FirstRunOutcome> {
  const { renderer, reader } = deps;
  const inventory = await detectInstalledAcpClients();
  const authDeps: AuthMenuDeps = {
    renderer,
    reader,
    modelsRegistry: deps.modelsRegistry,
    vault: deps.vault,
    profileConfigPath: deps.profileConfigPath,
  };

  for (;;) {
    renderWelcome(
      renderer,
      inventory.clients.map((client) => client.name),
    );
    const answer = (
      await reader.readLine(
        `\n${color.amber('?')} Choose ${color.dim('(1-6)')} ${color.dim('[q to quit]')}: `,
      )
    )
      .trim()
      .toLowerCase();

    if (!answer || answer === 'q' || answer === 'quit' || answer === 'exit') {
      renderer.write(
        `\n  ${color.dim('No provider configured. Run')} ${color.bold('wstack auth')} ${color.dim('when you are ready.')}\n\n`,
      );
      return { kind: 'quit' };
    }

    if (answer === '4' || answer === 'setup' || answer === 'skip') {
      return { kind: 'setup-mode' };
    }
    if (answer === '6' || answer === 'acp') {
      writeAcpClients(renderer, inventory);
      continue;
    }

    const flow: (() => Promise<unknown>) | undefined =
      answer === '1' || answer === 'chatgpt'
        ? () => runOAuthLoginKind(authDeps, 'chatgpt-api')
        : answer === '2' || answer === 'key' || answer === 'api'
          ? () => addFromCatalog(authDeps)
          : answer === '3' || answer === 'local'
            ? () => runAuthLocal(authDeps)
            : answer === '5' || answer === 'signin' || answer === 'login'
              ? () => runOAuthLoginMenu(authDeps)
              : undefined;

    if (!flow) {
      renderer.writeError(`Unknown selection: "${answer}"`);
      continue;
    }

    try {
      await flow();
    } catch (err) {
      // Every auth flow treats a rejected prompt as user-cancel; a genuine
      // failure must not take the process down before the user has any way in.
      renderer.writeWarning(`Setup step did not complete: ${toErrorMessage(err)}\n`);
    }

    // Re-read from disk: the auth flows wrote there, not to our in-memory copy.
    let updated: Config;
    try {
      updated = await deps.reloadConfig();
    } catch (err) {
      renderer.writeWarning(`Could not re-read config: ${toErrorMessage(err)}\n`);
      continue;
    }
    if (await hasAnyCredential(updated, deps.modelsRegistry)) {
      return { kind: 'configured' };
    }
    renderer.writeWarning('Still no usable credential — pick another option.\n');
  }
}
