import { isVisibleForModelContext } from '@wrongstack/contracts/types';
import type { Sage, SageSearchOptions } from '../types.js';

/** Model-facing adapter. Administrative includeAllSessions never grants a model access. */
export function isModelVisibleSage(memory: Sage, opts?: SageSearchOptions): boolean {
  return (
    (!opts?.scope || memory.scope === opts.scope) &&
    isVisibleForModelContext(memory, {
      statuses: opts?.includeStatuses,
      sessionId: opts?.sessionId,
    })
  );
}

/** Filter a model-facing list down to model-visible records. */
export function filterModelVisibleSage<T extends Sage>(
  memories: readonly T[],
  opts?: SageSearchOptions,
): T[] {
  return memories.filter((memory) => isModelVisibleSage(memory, opts));
}

/** Apply the same filter to a paged result, leaving paging metadata untouched. */
export function filterModelVisibleSagePage<T extends { memories: Sage[] }>(
  page: T,
  opts?: SageSearchOptions,
): T {
  return { ...page, memories: filterModelVisibleSage(page.memories, opts) };
}
