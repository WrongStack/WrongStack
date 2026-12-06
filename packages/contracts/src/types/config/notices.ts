/**
 * Granular transcript notice toggles and idle prompt-cache warming settings.
 *
 * Each transcript notice category can be toggled independently so users can
 * silence noisy notices without hiding the ones they care about.
 */

export interface TranscriptNoticesConfig {
  /** Surface unexpected prompt-cache misses in the transcript. Default: true. */
  cacheMisses?: boolean | undefined;
  /** Surface idle prompt-cache warming pings in the transcript. Default: false. */
  cacheWarming?: boolean | undefined;
  /** Surface compaction token/USD cost notices in the transcript. Default: true. */
  compactionCosts?: boolean | undefined;
  /** Surface dropped/stripped reasoning notices in the transcript. Default: true. */
  reasoningDrops?: boolean | undefined;
}

export interface ResolvedTranscriptNotices {
  readonly cacheMisses: boolean;
  readonly cacheWarming: boolean;
  readonly compactionCosts: boolean;
  readonly reasoningDrops: boolean;
}

export interface PromptCacheWarmingConfig {
  /** Enable idle prompt-cache keep-alive pings on eligible models. Default: false. */
  enabled?: boolean | undefined;
  /** Idle interval before sending a keep-alive ping in ms (default: 240_000 = 4 min). */
  intervalMs?: number | undefined;
  /** Maximum consecutive idle pings before pausing until the user acts again (default: 3). */
  maxPingsPerIdle?: number | undefined;
}

export const DEFAULT_TRANSCRIPT_NOTICES: ResolvedTranscriptNotices = {
  cacheMisses: true,
  cacheWarming: false,
  compactionCosts: true,
  reasoningDrops: true,
};

export const DEFAULT_CACHE_WARMING_INTERVAL_MS = 240_000;
export const DEFAULT_CACHE_WARMING_MAX_PINGS = 3;

/**
 * Resolve per-category transcript notice settings with optional migration
 * from a legacy single-boolean `showCacheMissNotices` flag.
 */
export function resolveTranscriptNotices(
  notices?: TranscriptNoticesConfig | undefined,
  legacyShowAll?: boolean | undefined,
): ResolvedTranscriptNotices {
  const fallback = legacyShowAll ?? undefined;
  return {
    cacheMisses: notices?.cacheMisses ?? fallback ?? DEFAULT_TRANSCRIPT_NOTICES.cacheMisses,
    cacheWarming: notices?.cacheWarming ?? fallback ?? DEFAULT_TRANSCRIPT_NOTICES.cacheWarming,
    compactionCosts:
      notices?.compactionCosts ?? fallback ?? DEFAULT_TRANSCRIPT_NOTICES.compactionCosts,
    reasoningDrops:
      notices?.reasoningDrops ?? fallback ?? DEFAULT_TRANSCRIPT_NOTICES.reasoningDrops,
  };
}
