import type { ProviderAuthRegistry } from '@wrongstack/core/registry';
import { color, toErrorMessage } from '@wrongstack/core/utils';
import {
  applyProviderAuthOutcome,
  createBuiltinProviderAuthRegistry,
  retiredProviderAuthLoginHint,
} from '@wrongstack/providers/oauth';
import { mutateConfigProviders } from '../provider-config-utils.js';
import { loadProviders } from './helpers.js';
import { openBrowser } from './loopback-server.js';
import type { AuthMenuDeps } from './types.js';

let defaultRegistry: ProviderAuthRegistry | undefined;

type ProviderAuthRegistrySource = Pick<AuthMenuDeps, 'providerAuthRegistry'>;

export function providerAuthRegistryFor(deps: ProviderAuthRegistrySource): ProviderAuthRegistry {
  if (deps.providerAuthRegistry) return deps.providerAuthRegistry;
  defaultRegistry ??= createBuiltinProviderAuthRegistry();
  return defaultRegistry;
}

/** UI-safe strategy metadata shared by the TUI auth panel and CLI menus. */
export function providerAuthStrategiesFor(deps: ProviderAuthRegistrySource) {
  return providerAuthRegistryFor(deps).list();
}

function hyperlink(url: string): string {
  return `\x1b]8;;${url}\x1b\\${url}\x1b]8;;\x1b\\`;
}

export async function runProviderAuthLogin(
  deps: AuthMenuDeps,
  strategyId: string,
  opts: { providerId?: string | undefined; signal?: AbortSignal | undefined } = {},
): Promise<number> {
  const registry = providerAuthRegistryFor(deps);
  const strategy = registry.get(strategyId);
  if (!strategy) {
    deps.renderer.writeError(
      retiredProviderAuthLoginHint(strategyId) ?? `Unknown OAuth login "${strategyId}".`,
    );
    return 1;
  }

  const controller = new AbortController();
  const remoteTerminal = Boolean(process.env['SSH_CONNECTION'] || process.env['SSH_TTY']);
  let sigintCount = 0;
  const onSigint = () => {
    sigintCount += 1;
    if (sigintCount === 1) {
      deps.renderer.write(
        color.dim('\n  Cancelling sign-in… (press Ctrl+C again to force-quit)\n'),
      );
      controller.abort();
    } else {
      process.exit(130);
    }
  };
  const onExternalAbort = () => controller.abort();
  if (opts.signal) {
    if (opts.signal.aborted) controller.abort();
    else opts.signal.addEventListener('abort', onExternalAbort, { once: true });
  } else {
    process.on('SIGINT', onSigint);
  }

  let session: Awaited<ReturnType<ProviderAuthRegistry['begin']>> | undefined;
  try {
    deps.renderer.write(
      color.bold(`\n  Sign in with ${strategy.label}`) +
        color.dim(`\n  Save as: ${opts.providerId ?? strategy.providerId}\n`),
    );
    const saved =
      strategy.id === 'chatgpt-api'
        ? (await loadProviders(deps))[opts.providerId ?? strategy.providerId]
        : undefined;
    const credential =
      saved?.apiKeys?.find((key) => key.label === saved.activeKey) ?? saved?.apiKeys?.[0];
    session = await registry.begin(
      strategy.id,
      { modelsRegistry: deps.modelsRegistry, ...(credential ? { credential } : {}) },
      controller.signal,
    );

    let outcome;
    if (session.interaction.type === 'device_code') {
      const { verificationUri, userCode } = session.interaction;
      deps.renderer.write(
        color.bold('\n  1. Open this page. Enter the code only there:\n') +
          color.cyan(`  ${hyperlink(verificationUri)}\n`) +
          color.bold(`  Code: ${userCode}\n`) +
          color.dim('  2. Approve access, then return here. Waiting for approval…\n'),
      );
      if (!remoteTerminal) openBrowser(verificationUri);
      outcome = await session.waitForCompletion(controller.signal);
    } else {
      const { authorizeUrl, bound } = session.interaction;
      deps.renderer.write(
        color.bold('\n  Open this URL in your browser to sign in:\n') +
          color.cyan(`  ${hyperlink(authorizeUrl)}\n`),
      );
      if (bound && !remoteTerminal) {
        openBrowser(authorizeUrl);
        deps.renderer.write(color.dim('  Approve access in your browser, then return here.\n'));
        outcome = await session.waitForCompletion(controller.signal);
      } else {
        deps.renderer.write(
          color.dim(
            '  If localhost cannot open, copy the full address from that tab. Keep it private.\n',
          ),
        );
        const input = (
          await deps.reader.readSecret(
            `\n  ${color.amber('?')} Paste the full address after sign-in ${color.dim('(hidden; q to cancel)')}: `,
          )
        ).trim();
        if (!input || input.toLowerCase() === 'q') return 1;
        outcome = await session.completeWithCode(input, controller.signal);
      }
    }

    if (!outcome) {
      deps.renderer.write(
        color.dim('  Sign-in cancelled or timed out. Start again for a fresh link or code.\n'),
      );
      return 1;
    }
    controller.signal.throwIfAborted();
    await mutateConfigProviders(
      deps.profileConfigPath,
      deps.vault,
      (providers) => {
        controller.signal.throwIfAborted();
        applyProviderAuthOutcome(providers, outcome, { targetProviderId: opts.providerId });
      },
      deps.profileConfigPath,
    );
    const savedId = opts.providerId ?? outcome.providerId;
    deps.renderer.write(color.green(`\n  ✓ Signed in — saved as ${savedId}.\n`));
    return 0;
  } catch (error) {
    const message =
      error instanceof DOMException && error.name === 'AbortError'
        ? 'Login cancelled.'
        : toErrorMessage(error);
    deps.renderer.writeError(`  Login failed: ${message}`);
    return 1;
  } finally {
    session?.close();
    if (opts.signal) opts.signal.removeEventListener('abort', onExternalAbort);
    else process.off('SIGINT', onSigint);
  }
}
