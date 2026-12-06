import type { Config } from '@wrongstack/contracts/types';
import type {
  AcpNativeModeSelector,
  AcpRuntimeOption,
  AcpRuntimeValues,
} from '@wrongstack/contracts/types/acp-runtime';
import { sessionAcpRuntime, setSessionAcpRuntime } from '@wrongstack/coordination';
import type { Context } from '@wrongstack/core/agent';
import { cachedAcpModeSelectors, inspectAcpRuntime, peekCachedAcpRuntime } from '@wrongstack/fleet';
import type { AcpPickerHost } from '@wrongstack/tui';

export interface CreateAcpPickerHostInput {
  getConfig: () => Config;
  projectRoot: string;
  getContext: () => Context;
}

/**
 * CLI-side service backing the interactive TUI `AcpSettingsPicker`.
 * Reads instantaneously from live ACP sessions + background-warmed cache,
 * and applies model/effort/mode changes directly to the active conversation.
 */
export function createAcpPickerHost(input: CreateAcpPickerHostInput): AcpPickerHost {
  const readModes = async (agentId: string, ctx: Context): Promise<AcpNativeModeSelector[]> => {
    const provider = ctx.provider as
      | {
          peekNativeMode?: (m: string, sid: string) => Promise<AcpNativeModeSelector[] | undefined>;
          configureNativeMode?: (
            m: string,
            sid: string,
            choice?: { optionId?: string; value: string },
          ) => Promise<AcpNativeModeSelector[]>;
        }
      | undefined;
    if (ctx.model === agentId && ctx.session?.id && provider?.peekNativeMode) {
      const live = await provider.peekNativeMode(agentId, ctx.session.id).catch(() => undefined);
      if (live && live.length > 0) return live;
    }
    const cached = peekCachedAcpRuntime(input.getConfig(), input.projectRoot, agentId);
    return cachedAcpModeSelectors(agentId, cached) ?? [];
  };

  return {
    async load(agentId, bypassCache = false) {
      const ctx = input.getContext();
      const saved = ctx.session?.id ? (sessionAcpRuntime(ctx.session.id)[agentId] ?? {}) : {};
      const result = await inspectAcpRuntime(
        input.getConfig(),
        input.projectRoot,
        agentId,
        saved,
        undefined,
        { skipUnavailable: true, bypassCache },
      );
      const modes = await readModes(agentId, ctx);
      const fallbackModes =
        modes.length > 0 ? modes : (cachedAcpModeSelectors(agentId, result) ?? []);
      return { options: result.options, modes: fallbackModes };
    },

    async setOption(agentId, optionId, value): Promise<AcpRuntimeOption[]> {
      const ctx = input.getContext();
      const sessionId = ctx.session?.id;
      const existingAll = sessionId ? sessionAcpRuntime(sessionId) : {};
      const prior: AcpRuntimeValues = existingAll[agentId] ?? {};
      const nextValues: AcpRuntimeValues = { ...prior, [optionId]: value };
      if (ctx.model === agentId && sessionId && ctx.provider?.configureNativeRuntime) {
        const { options } = await ctx.provider.configureNativeRuntime(agentId, sessionId, () => ({
          values: nextValues,
          save: () => setSessionAcpRuntime(ctx, { ...existingAll, [agentId]: nextValues }),
        }));
        return options;
      }
      const result = await inspectAcpRuntime(
        input.getConfig(),
        input.projectRoot,
        agentId,
        nextValues,
        undefined,
        { skipUnavailable: true },
      );
      if (sessionId) {
        await setSessionAcpRuntime(ctx, { ...existingAll, [agentId]: nextValues });
      }
      return result.options;
    },

    async setMode(agentId, optionId, value): Promise<AcpNativeModeSelector[]> {
      const ctx = input.getContext();
      const sessionId = ctx.session?.id;
      if (ctx.model !== agentId || !sessionId || !ctx.provider?.configureNativeMode) {
        throw new Error(`Switch to acp/${agentId} first to change its live session mode.`);
      }
      return ctx.provider.configureNativeMode(agentId, sessionId, { optionId, value });
    },

    async reset(agentId): Promise<AcpRuntimeOption[]> {
      const ctx = input.getContext();
      const sessionId = ctx.session?.id;
      const existingAll = sessionId ? sessionAcpRuntime(sessionId) : {};
      if (ctx.model === agentId && sessionId && ctx.provider?.configureNativeRuntime) {
        const { options } = await ctx.provider.configureNativeRuntime(agentId, sessionId, () => ({
          values: {},
          save: () => setSessionAcpRuntime(ctx, { ...existingAll, [agentId]: {} }),
        }));
        return options;
      }
      const result = await inspectAcpRuntime(
        input.getConfig(),
        input.projectRoot,
        agentId,
        {},
        undefined,
        { skipUnavailable: true },
      );
      if (sessionId) {
        await setSessionAcpRuntime(ctx, { ...existingAll, [agentId]: {} });
      }
      return result.options;
    },
  };
}
