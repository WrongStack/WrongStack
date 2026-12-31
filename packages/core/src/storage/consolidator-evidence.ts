import { createHash } from 'node:crypto';
import type { AgentContext } from '@wrongstack/contracts/types/context';
import { LIVE_CONTEXT_MARKER } from '@wrongstack/contracts/types/live-context';

// ── Host-verified evidence (extractive gate) ────────────────────────────

/**
 * Actual matched provenance persisted with a promoted memory. Built only
 * from text the host observed this run — never from model-supplied anchors.
 */
export interface EvidenceSourceRef {
  type: 'tool_result' | 'user';
  sessionId?: string | undefined;
  toolUseId?: string | undefined;
  /** sha-256 (truncated hex) of the matched excerpt; tool-result matches only. */
  excerptHash?: string | undefined;
}

interface ObservedText {
  text: string;
  source: Omit<EvidenceSourceRef, 'sessionId'>;
}

export interface HostEvidence {
  observed: ObservedText[];
}

/**
 * Whitespace-normalized comparison form. Deliberately CASE-SENSITIVE: a
 * lowercased comparison conflates distinct code identifiers (`Foo` vs `foo`),
 * which is not evidence of the host observing either.
 */
export function normalizeEvidenceText(value: string, cap = 400): string {
  return value
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, cap)
    .replace(/[\uD800-\uDBFF]$/, '');
}

function userAuthoredText(message: AgentContext['messages'][number]): string {
  // User-role messages can be synthetic tool carriers or have host-written
  // notes appended after the human text. Never recycle them as user evidence.
  if (message.role !== 'user' || message.origin !== 'user_input') return '';
  if (typeof message.content === 'string') return message.content;
  const authored = message.content.slice(0, message.authoredLength ?? message.content.length);
  if (authored.some((block) => block.type === 'tool_result')) return '';
  const text: string[] = [];
  for (const block of authored) {
    if (block.type !== 'text') continue;
    if (block.text === LIVE_CONTEXT_MARKER) break;
    text.push(block.text);
  }
  return text.join(' ');
}

/**
 * Bounded text the host actually observed this run: tool-result outcomes
 * (with their toolUseId) and actual user-authored messages. Completed todos
 * are model-authored plan items, NOT proof, and are excluded.
 */
export function buildHostEvidence(ctx: AgentContext): HostEvidence {
  const observed: ObservedText[] = [];
  for (const effect of ctx.sideEffects ?? []) {
    const outcome = effect.outcome;
    if (typeof outcome === 'string' && outcome.trim()) {
      observed.push({
        text: normalizeEvidenceText(outcome),
        source: { type: 'tool_result', toolUseId: effect.toolUseId },
      });
    }
  }
  for (const message of (ctx.messages ?? []).slice(-50)) {
    if (message.role !== 'user') continue;
    const text = userAuthoredText(message);
    if (text.trim()) {
      observed.push({
        text: normalizeEvidenceText(text, 1000),
        source: { type: 'user' },
      });
    }
  }
  return { observed };
}

export interface EvidenceVerification {
  verified: boolean;
  sources?: EvidenceSourceRef[];
}

/** Shorter spans are too generic to prove observation. */
const MIN_EXTRACTIVE_LENGTH = 12;

function excerptHash(excerpt: string): string {
  return createHash('sha256').update(excerpt).digest('hex').slice(0, 16);
}

/**
 * Unattended promotion requires the ENTIRE normalized `op.text` to be itself
 * extractive — a case-sensitive literal substring — of one host-observed
 * tool outcome or actual user-authored text. Interpretations, paraphrases,
 * and claims that merely QUOTE observed text without being derived from it
 * stay pending (filed for review) and are never promoted. Returns the actual
 * matched provenance (toolUseId/sessionId + excerptHash, or explicit user)
 * so the store persists where the text really came from.
 */
export function verifyEvidence(
  op: { text?: string | undefined },
  host: HostEvidence,
  sessionId: string,
): EvidenceVerification {
  if (typeof op.text !== 'string') return { verified: false };
  const claim = normalizeEvidenceText(op.text, 4000);
  if (claim.length < MIN_EXTRACTIVE_LENGTH) return { verified: false };
  const match = host.observed.find((observed) => observed.text.includes(claim));
  if (!match) return { verified: false };
  const source: EvidenceSourceRef = { ...match.source, sessionId };
  if (source.type === 'tool_result') source.excerptHash = excerptHash(claim);
  return { verified: true, sources: [source] };
}
