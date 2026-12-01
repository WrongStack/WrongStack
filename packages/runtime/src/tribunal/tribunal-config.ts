import type { Config } from '@wrongstack/contracts/types';
import { effectiveFallbackChain, parseModelRef } from '@wrongstack/core/agent';
import {
  buildReviewerAttemptLadder,
  type ReviewerAttempt,
} from '../chimera/chimera-reviewer-policy.js';

/** `extensions.tribunal` in config. Every key is optional. */
export interface TribunalConfig {
  /** `provider/model` for the reviewer; default: the session model. */
  reviewerModel?: string | undefined;
  /**
   * `provider/model` for the verifier; default: the first fallback model from a
   * different provider than the reviewer, else the session model.
   */
  verifierModel?: string | undefined;
  /** Extra `provider/model` refs tried after a failed reviewer or verifier model. */
  fallbackModels?: string[] | undefined;
  maxFiles?: number | undefined;
  /** Findings shown per run; the rest stay in the report. */
  maxFindings?: number | undefined;
  /** Also list `plausible` findings (default: confirmed only). */
  showPlausible?: boolean | undefined;
}

export interface ResolvedTribunalConfig {
  maxFiles: number;
  maxFindings: number;
  showPlausible: boolean;
  reviewerModel?: string | undefined;
  verifierModel?: string | undefined;
  fallbackModels: string[];
}

export const TRIBUNAL_DEFAULT_MAX_FINDINGS = 10;

const positiveInt = (value: unknown, fallback: number): number =>
  typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : fallback;

const ref = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim().includes('/') ? value.trim() : undefined;

export function resolveTribunalConfig(config: Config): ResolvedTribunalConfig {
  const raw = (config.extensions?.['tribunal'] ?? {}) as Record<string, unknown>;
  const fallbacks = Array.isArray(raw['fallbackModels'])
    ? (raw['fallbackModels'] as unknown[]).map(ref).filter((r): r is string => Boolean(r))
    : [];
  return {
    maxFiles: positiveInt(raw['maxFiles'], 40),
    maxFindings: positiveInt(raw['maxFindings'], TRIBUNAL_DEFAULT_MAX_FINDINGS),
    showPlausible: raw['showPlausible'] === true,
    ...(ref(raw['reviewerModel']) ? { reviewerModel: ref(raw['reviewerModel']) } : {}),
    ...(ref(raw['verifierModel']) ? { verifierModel: ref(raw['verifierModel']) } : {}),
    fallbackModels: fallbacks,
  };
}

function split(modelRef: string): { provider: string; model: string } | null {
  const parsed = parseModelRef(modelRef);
  return parsed.provider && parsed.model
    ? { provider: parsed.provider, model: parsed.model }
    : null;
}

/** The reviewer's model ladder: configured model (or session), fallbacks, session last. */
export function tribunalReviewerLadder(
  config: Config,
  tribunal: ResolvedTribunalConfig,
): ReviewerAttempt[] {
  const session = { provider: config.provider, model: config.model };
  const primary = (tribunal.reviewerModel && split(tribunal.reviewerModel)) || session;
  return buildReviewerAttemptLadder({
    assigned: { ...primary, fallbackModels: tribunal.fallbackModels },
    profileChain: effectiveFallbackChain(config),
    session,
  });
}

/**
 * The verifier's ladder. An independent judge should not share the reviewer's
 * blind spots, so without an explicit `verifierModel` it starts on the first
 * known model from another provider than the one that wrote the claims.
 */
export function tribunalVerifierLadder(
  config: Config,
  tribunal: ResolvedTribunalConfig,
  reviewerProvider: string | undefined,
): ReviewerAttempt[] {
  const session = { provider: config.provider, model: config.model };
  const pool = [...tribunal.fallbackModels, ...effectiveFallbackChain(config)];
  let primary = tribunal.verifierModel ? split(tribunal.verifierModel) : null;
  if (!primary) {
    for (const candidate of pool) {
      const parsed = split(candidate);
      if (parsed && parsed.provider !== reviewerProvider) {
        primary = parsed;
        break;
      }
    }
  }
  return buildReviewerAttemptLadder({
    assigned: { ...(primary ?? session), fallbackModels: tribunal.fallbackModels },
    profileChain: effectiveFallbackChain(config),
    session,
  });
}
