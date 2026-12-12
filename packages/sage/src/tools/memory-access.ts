import type { EventBus, EventMap } from '@wrongstack/contracts/kernel';
import type { Tool } from '@wrongstack/contracts/types';
import { callerSessionId } from './memory-tool-session.js';

type Access = EventMap['memory.access'];

/** Report access independently of the store's exposure and reference counters. */
export function emitMemoryAccess(
  events: Pick<EventBus, 'emit'> | undefined,
  access: Omit<Access, 'at' | 'memoryIds' | 'resultCount'>,
  idsOrCount: readonly string[] | number,
): void {
  try {
    events?.emit('memory.access', {
      ...access,
      at: new Date().toISOString(),
      resultCount: typeof idsOrCount === 'number' ? idsOrCount : idsOrCount.length,
      memoryIds: typeof idsOrCount === 'number' ? [] : [...idsOrCount],
    });
  } catch {
    // A failing host telemetry sink must not discard a search result or prompt.
  }
}

/** The registry is shared by workers. Capture the caller per invocation, not at boot. */
export function withSearchAccess<I, O>(
  tool: Tool<I, O>,
  events: Pick<EventBus, 'emit'> | undefined,
  visibleResults: (output: O) => readonly string[] | number,
): Tool<I, O> {
  if (!events) return tool;
  return {
    ...tool,
    async execute(input, ctx, opts) {
      const role = ctx?.meta?.['agentRole'];
      const access = {
        source: 'explicit_search' as const,
        toolName: tool.name,
        toolCallId: opts?.toolUseId,
        sessionId: callerSessionId(ctx),
        agentId: ctx?.agentId,
        agentRole: typeof role === 'string' ? role : undefined,
        traceId: ctx?.traceId,
      };
      const result = await tool.execute(input, ctx, opts);
      emitMemoryAccess(events, access, visibleResults(result));
      return result;
    },
  };
}
