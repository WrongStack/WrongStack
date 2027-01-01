import { LoomError } from '../errors.js';
import type { Budget } from '../types.js';

/** A caller may narrow a pipeline's limits, never replace them with larger ones. */
export function runBudget(declared?: Budget, limits?: Budget): Budget | undefined {
  if (!limits) return declared;
  const budget = { ...declared };
  for (const key of ['maxCostUsd', 'maxWallMs'] as const) {
    const value = limits[key];
    if (value === undefined) continue;
    if (
      !Number.isFinite(value) ||
      value <= 0 ||
      (key === 'maxWallMs' && !Number.isSafeInteger(value))
    ) {
      throw new LoomError(
        'validation',
        `Use a positive ${key === 'maxWallMs' ? 'integer' : 'number'} for ${key}.`,
      );
    }
    budget[key] = Math.min(value, budget[key] ?? value);
  }
  return budget;
}

/** Split a map's remaining cost across all items, independent of worker scheduling. */
export function childLimits(
  budget: Budget | undefined,
  costUsd: number,
  elapsedMs: number,
  items: number,
): Budget | undefined {
  if (!budget) return undefined;
  if (!Number.isSafeInteger(items) || items <= 0) {
    throw new LoomError('validation', 'Use a positive integer for map item count.');
  }
  if (
    (budget.maxCostUsd !== undefined && !Number.isFinite(costUsd)) ||
    (budget.maxWallMs !== undefined && !Number.isFinite(elapsedMs))
  ) {
    throw new LoomError('budget', 'The parent run has no budget left to start another workflow.');
  }
  const remaining =
    budget.maxCostUsd === undefined ? undefined : (budget.maxCostUsd - costUsd) / items;
  const wall =
    budget.maxWallMs === undefined
      ? undefined
      : Math.floor(budget.maxWallMs - Math.max(0, elapsedMs));
  if (
    (remaining !== undefined && (!Number.isFinite(remaining) || remaining <= 0)) ||
    (wall !== undefined && (!Number.isFinite(wall) || wall <= 0))
  ) {
    throw new LoomError('budget', 'The parent run has no budget left to start another workflow.');
  }
  return { maxCostUsd: remaining, maxWallMs: wall };
}
