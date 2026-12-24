import type { Context } from '@wrongstack/core/agent';
import { patchConfig } from './boot.js';
import { buildConversationProvider, recordConversationPrimary } from './conversation-fallback.js';
import { publishSwitchSnapshot, reserveModelDefault } from './model-switch-work.js';
import { loadSavedProviders } from './provider-config-io.js';
import type { WebuiCallbacks, WebuiDeps, WebuiMutableState } from './route-contracts.js';
import { broadcast } from './ws-utils.js';

/**
 * Session-context resolution and the live provider+model switch shared by the
 * route table (`buildRoutes`): provider handlers, model operations, and new
 * session creation all re-point a tab's Context through these.
 */

/**
 * Resolve the Context a session-scoped operation should act on. Each WebUI
 * tab owns its own Context (see backend-services' session agent registry);
 * `deps.context` is only the ROOT one, which is a different tab's state as
 * often as not once four sessions are live.
 */
export function createSessionContextResolver(deps: WebuiDeps): (sessionId?: string) => Context {
  return function sessionContext(sessionId?: string): Context {
    if (!sessionId) return deps.context;
    return deps.getAgent?.(sessionId)?.ctx ?? deps.context;
  };
}

// Apply a provider+model switch to the live session: sync config, rebuild the
// provider, refresh the auto-compaction denominator, persist, and broadcast a
// fresh session.start. Shared by the `model.switch` handler and the
// adopt-on-first-add path. Throws on provider-construction failure.
export function createApplyModelSwitch(
  state: WebuiMutableState,
  deps: WebuiDeps,
  cb: WebuiCallbacks,
  sessionContext: (sessionId?: string) => Context,
) {
  return applyModelSwitchCore;

  async function applyModelSwitchCore(
    newProvider: string,
    newModel: string,
    sessionId?: string,
    onTransitionStart?: (ctx: Context) => void,
    /** False when a conversation takes a model nobody just picked, such as a reopened one. */
    saveAsDefault = true,
  ): Promise<void> {
    // Target the requesting tab's context. Without a sessionId (the
    // adopt-first-provider boot path) this is still the root context.
    const targetCtx = sessionContext(sessionId);
    const commitDefault = saveAsDefault ? reserveModelDefault(state) : undefined;
    await targetCtx.runModelTransition(async () => {
      onTransitionStart?.(targetCtx);
      // provider.add persists the record directly to the profile file
      // (providerStore.save), while the credential watcher's state.setConfig
      // refresh is debounced — the adopt-on-first-add path can read memory
      // before that refresh lands and then persist the boot-stale (empty)
      // providers map, clobbering the just-added record (the fresh-home
      // setup-screen regression). Hydrate from the profile file first so the
      // switch's persist cannot lose it.
      if (!state.getConfig().providers?.[newProvider]) {
        try {
          const fresh = await loadSavedProviders(deps.profileConfigPath, deps.vault);
          if (fresh[newProvider]) {
            state.setConfig(patchConfig(state.getConfig(), { providers: fresh }));
            deps.configStore.update({ providers: fresh });
          }
        } catch (err) {
          deps.logger.warn(`model.switch provider hydration failed: ${String(err)}`);
        }
      }
      const cur = state.getConfig();
      const newCfg = patchConfig(cur, { provider: newProvider, model: newModel });
      // Saved provider entry + WrongProxy routing + the target model's catalog
      // facts — the same construction every fallback hop uses
      // (conversation-fallback.ts), so a switch and a hop build identically.
      const { provider: newProv, routedCfg } = await buildConversationProvider(
        { providerRegistry: deps.providerRegistry, modelsRegistry: deps.modelsRegistry },
        newCfg,
        newProvider,
        newModel,
      );
      // Persist only after the target provider has been constructed. A failed
      // build must leave both the live session and durable selection untouched.
      await commitDefault?.(async () => {
        await cb.updateGlobalConfig((config) => {
          config.provider = newProvider;
          config.model = newModel;
        }, 'model.switch');
        // Do not republish a pre-build snapshot over another tab's config changes.
        const selection = { provider: newProvider, model: newModel };
        state.setConfig(patchConfig(state.getConfig(), selection));
        deps.configStore.update(selection);
      });
      targetCtx.model = newModel;
      targetCtx.provider = newProv;
      // The tab's own primary: the fallback extension restores THIS, not the
      // global selection another tab may have moved since.
      recordConversationPrimary(targetCtx, newProvider, newModel);
      // Capability refresh is best-effort after the atomic live swap. It must
      // never sit on the acknowledgement boundary: refresh() may make a
      // network request to models.dev, while the selected provider/model is
      // already safe to use for the next turn. Keep the modal's result and the
      // session re-announce on the fast path; apply revised context metadata
      // when the background refresh completes.
      // Pass the POST-rewrite routedCfg (the same config the provider was built
      // from) so maxContext resolution sees the effective proxy-target URL.
      void cb
        .updateAutoCompactionMaxContext(newProv, newProvider, routedCfg, targetCtx)
        .catch((error) => {
          deps.logger.warn(`model.switch capability refresh failed: ${String(error)}`);
        });

      void publishSwitchSnapshot(
        targetCtx,
        () =>
          cb.sessionStartPayload(
            sessionId ? { sessionId, model: newModel, provider: newProvider } : {},
          ),
        (payload) => broadcast(state.getClients(), { type: 'session.start', payload }),
        (error) => deps.logger.warn('model.switch snapshot failed: ' + String(error)),
      );
    });
  }
}
