/**
 * TechStack — `Provider` → {@link ResearchLlm} adapter.
 *
 * Mirrors the capability-probing pattern established by the WebUI completion
 * handler (`packages/webui-server/src/server/completion-handlers.ts`,
 * `loadLlmSuggestions`): prefer strict structured output, fall back to JSON
 * mode, fall back again to prompt-only discipline. Providers differ, and a
 * research pass must not be exclusive to the ones with schema support.
 *
 * @see docs/archive/specs/techstack-sdd.md §4.2
 */

import type { Provider, Request } from '@wrongstack/contracts/types';
import type { ResearchLlm, ResearchLlmRequest } from './types.js';

/** How the caller reaches a live provider. A getter, not a captured value —
 * the user can switch model or rotate credentials mid-session, and a snapshot
 * of the provider would silently go stale. */
export type LlmAccessor = () => { provider: Provider; model: string } | undefined;

const DEFAULT_TIMEOUT_MS = 45_000;

/**
 * Build a {@link ResearchLlm} from a provider accessor, or `undefined` when no
 * provider is currently wired — which is the signal `TechStackEngine` uses to
 * skip the research stage entirely and stay a deterministic tool.
 */
export function createProviderLlm(
  accessor: LlmAccessor,
  options: { readonly timeoutMs?: number | undefined } = {},
): ResearchLlm | undefined {
  if (!accessor()) return undefined;

  return async (req: ResearchLlmRequest): Promise<string> => {
    req.signal?.throwIfAborted();
    // Re-resolve per call so a mid-session model switch takes effect.
    const llm = accessor();
    if (!llm) throw new Error('TechStack research: no provider available');

    const request: Request = {
      model: llm.model,
      system: [{ type: 'text', text: req.system }],
      messages: [{ role: 'user', content: req.prompt }],
      ...(req.maxTokens === undefined ? {} : { maxTokens: req.maxTokens }),
    };
    const rawTimeoutMs = options.timeoutMs ?? req.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    const timeoutMs =
      typeof rawTimeoutMs === 'number' && Number.isFinite(rawTimeoutMs) && rawTimeoutMs > 0
        ? Math.min(2_147_483_647, rawTimeoutMs)
        : DEFAULT_TIMEOUT_MS;

    if (llm.provider.capabilities.structuredOutput) {
      request.responseFormat = {
        type: 'json_schema',
        jsonSchema: { name: req.schemaName, strict: false, schema: req.schema },
      };
    } else if (llm.provider.capabilities.jsonMode) {
      request.responseFormat = { type: 'json_object' };
    }

    const timer = new AbortController();
    const onAbort = () => {
      timer.abort(new Error('TechStack research: cancelled'));
    };
    req.signal?.addEventListener('abort', onAbort, { once: true });
    const to = setTimeout(() => {
      timer.abort(new Error('TechStack research: LLM timeout'));
    }, timeoutMs);
    to.unref?.();

    try {
      const res = await llm.provider.complete(request, { signal: timer.signal });
      timer.signal.throwIfAborted();
      return res.content
        .filter((block) => block.type === 'text')
        .map((block) => block.text)
        .join('\n')
        .trim();
    } finally {
      req.signal?.removeEventListener('abort', onAbort);
      clearTimeout(to);
      timer.abort();
    }
  };
}

// ── Response parsing ──────────────────────────────────────────────────────

/** Strip one outer Markdown fence without touching inner fences. */
function stripOuterFence(text: string): string {
  const trimmed = text.trim();
  const match = trimmed.match(/^```(?:[a-z0-9_-]+)?\s*\r?\n([\s\S]*?)\r?\n```$/i);
  return (match?.[1] ?? trimmed).trim();
}

/**
 * Pull the outermost JSON object out of a response.
 *
 * Even with `json_object` set, models prepend prose often enough that a bare
 * `JSON.parse` is a coin flip. Same salvage the completion handler does
 * (`extractJson`).
 */
/** Index just past the `}` matching the `{` at `start`, or undefined when unbalanced. */
function balancedEnd(text: string, start: number): number | undefined {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = start; index < text.length; index++) {
    const char = text[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') inString = true;
    else if (char === '{') depth++;
    else if (char === '}' && --depth === 0) return index + 1;
  }
  return undefined;
}

/**
 * Pull the outermost JSON object out of a response.
 *
 * Four salvage passes, in order:
 *
 *   1. Try every `{` and pick the first BALANCED object that parses. Prose
 *      around the object has braces of its own ("see the range {>=1.0}"),
 *      and the first-`{`/last-`}` slice pulled that prose in. `JSON.parse`
 *      then failed, `parseFindings` was skipped, and the whole cluster's
 *      findings were dropped without a trace.
 *   2. If no balanced object exists, the response is a maxTokens-cut prefix
 *      (canonical shape: outermost `{` never closes). Repair the prefix by
 *      closing any unclosed string / object / array. A recovered prefix
 *      still yields every finding whose object completed before the cut.
 *   3. If the unclosed `{` was prose, take the first object behind it that
 *      did close and parses.
 *   4. Fall through to the raw trimmed text — `JSON.parse` will throw and
 *      `parseResearchJson` will return null, preserving the r25 promise that
 *      a truly unrecoverable response degrades the cluster to zero findings
 *      rather than failing the analyze job.
 */
function extractJsonObject(text: string): { json: string; complete: boolean } {
  const trimmed = stripOuterFence(text);

  // Pass 1: balanced outermost object.
  for (let start = trimmed.indexOf('{'); start !== -1; start = trimmed.indexOf('{', start + 1)) {
    const end = balancedEnd(trimmed, start);
    if (end === undefined) break;
    const candidate = trimmed.slice(start, end);
    try {
      JSON.parse(candidate);
      return { json: candidate, complete: true };
    } catch {
      // Braces in prose are not JSON — try the next `{`.
    }
  }

  // Pass 2, outermost object first, then pass 3.
  const { repairs, closed } = scanUnclosed(trimmed);
  for (const [candidates, complete] of [
    [repairs, false],
    [closed, true],
  ] as const) {
    for (const candidate of candidates) {
      try {
        JSON.parse(candidate);
        return { json: candidate, complete };
      } catch {
        // Try the next one.
      }
    }
  }

  // Unrecoverable — let `parseResearchJson` return null.
  return { json: trimmed, complete: false };
}

/** Unclosed `{` worth a repair. Real answers have one; the rest is prose or junk. */
const MAX_REPAIR_STARTS = 16;

/**
 * One pass over a text whose outermost object never closes.
 *
 * `repairs` are prefixes made parseable by closing what the cut left open, for
 * each unclosed `{` from the outside in. The stack holds `{` and `[` in nesting
 * order, so the closers come out in reverse: `{"a":[1` → `{"a":[1]}`. Each has
 * two forms:
 *
 *  - Closed where the text ends. An open string gets its `"`, after dropping an
 *    escape the cut interrupted: right after a `\` or inside a partial `\uXXXX`
 *    the quote would be swallowed (`\"`) or the escape invalid (`\uD83"`).
 *  - Closed after the last value followed by a `,` or a closer, which is whole.
 *    The first form is no JSON when the cut fell between values: inside a key,
 *    after a `:` or `,`, or in a literal.
 *
 * `closed` are the outermost objects that did close, in order.
 */
function scanUnclosed(text: string): { repairs: string[]; closed: string[] } {
  let inString = false;
  let escaped = false;
  // Index of the `\` that opened the escape currently being scanned; escapes
  // only exist inside strings, and only the last one can still be incomplete.
  let escapeStart = -1;
  const stack: Array<{ closer: string; at: number }> = [];
  const spans: Array<{ start: number; end: number }> = [];
  // After the last whole value only openers follow, so the containers around it
  // are the first `wholeDepth` entries of the final stack.
  let wholeEnd = 0;
  let wholeDepth = 0;
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (inString) {
      if (escaped)
        escaped = false; // this char completes a 2-char escape
      else if (char === '\\') {
        escaped = true;
        escapeStart = index;
      } else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') {
      inString = true;
    } else if (char === '{' || char === '[') {
      stack.push({ closer: char === '{' ? '}' : ']', at: index });
    } else if (char === '}' || char === ']') {
      const opener = stack.pop();
      // Mismatched closer (prose between containers) — bail.
      if (opener?.closer !== char) return { repairs: [], closed: [] };
      if (char === '}') {
        while (spans.length > 0 && spans[spans.length - 1]!.start > opener.at) spans.pop();
        spans.push({ start: opener.at, end: index + 1 });
      }
      wholeEnd = index + 1;
      wholeDepth = stack.length;
    } else if (char === ',') {
      wholeEnd = index;
      wholeDepth = stack.length;
    }
  }
  let ended = text;
  if (inString) {
    // The cut landed mid-escape when the text ends right after a `\`, or when
    // everything past an unescaped `\` is `u` plus fewer than 4 hex digits.
    // (A stale `escapeStart` from an earlier, properly closed string can never
    // satisfy either test: the closed string's `"` would sit inside the slice.)
    const incompleteEscape =
      escapeStart >= 0 && (escaped || /^\\u[0-9a-fA-F]{0,3}$/.test(text.slice(escapeStart)));
    ended = `${incompleteEscape ? text.slice(0, escapeStart) : text}"`;
  }
  const close = (from: number, to: number): string =>
    stack
      .slice(from, to)
      .reverse()
      .map((opener) => opener.closer)
      .join('');
  const starts = stack
    .flatMap((opener, depth) => (opener.closer === '}' ? [{ at: opener.at, depth }] : []))
    .slice(0, MAX_REPAIR_STARTS);
  const repairs = starts.flatMap(({ at, depth }) => [
    ended.slice(at) + close(depth, stack.length),
    ...(wholeDepth > depth ? [text.slice(at, wholeEnd) + close(depth, wholeDepth)] : []),
  ]);
  return { repairs, closed: spans.map(({ start, end }) => text.slice(start, end)) };
}

/**
 * Parse a research response into a plain object, or `null` when the model
 * returned something unusable.
 *
 * Never throws: an unparseable research response degrades that cluster to zero
 * findings, it does not fail the analyze job.
 */
export function parseResearchJson(text: string): Record<string, unknown> | null {
  return parseResearchResponse(text).value;
}

/** {@link parseResearchJson}, plus whether the answer was whole or had to be repaired. */
export function parseResearchResponse(text: string): {
  value: Record<string, unknown> | null;
  complete: boolean;
} {
  const { json, complete } = extractJsonObject(text);
  try {
    const parsed: unknown = JSON.parse(json);
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
      ? { value: parsed as Record<string, unknown>, complete }
      : { value: null, complete: false };
  } catch {
    return { value: null, complete: false };
  }
}
