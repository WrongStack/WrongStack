import type { ToolErrorInfo } from './tool-outcome.js';

export interface TextBlock {
  type: 'text';
  text: string;
  cache_control?: { type: 'ephemeral' | undefined };
}

/**
 * System-prompt blocks whose text is rebuilt every turn (a live peer roster, a
 * recalled-memory block, a plugin's per-turn context).
 *
 * A WeakSet keyed on block identity, not a field on {@link TextBlock}: the
 * Anthropic adapter spreads system blocks verbatim onto the wire, so any extra
 * property would leak into the request body.
 *
 * Why the wire needs to know: Anthropic marks explicit cache breakpoints, so a
 * volatile block placed after the last breakpoint costs nothing. The OpenAI
 * **Responses** wire has no breakpoints — it joins every system block into one
 * `instructions` string at the head of the cached prefix, so a block that
 * changes each turn invalidates the prefix from that point on, taking the
 * ENTIRE conversation with it. Measured live against the ChatGPT Codex
 * backend: 95% cache hits with a stable prompt, 85% with one such block
 * appended to `system`, 91% with the same bytes moved after the conversation.
 * The gap grows with the conversation, because everything after the volatile
 * block is what stops being cacheable.
 *
 * Producers mark; wire adapters that cannot express a breakpoint relocate.
 */
export const VOLATILE_SYSTEM_BLOCKS = new WeakSet<TextBlock>();

/** Mark a system block as rebuilt-every-turn. Returns the same reference. */
export function markVolatileSystemBlock(block: TextBlock): TextBlock {
  VOLATILE_SYSTEM_BLOCKS.add(block);
  return block;
}

export function isVolatileSystemBlock(block: TextBlock): boolean {
  return VOLATILE_SYSTEM_BLOCKS.has(block);
}

export interface ToolUseBlock {
  /** Host-only nested execution choice; never included in provider schemas or journals. */
  _resultFormat?: 'data' | undefined;
  type: 'tool_use';
  id: string;
  name: string;
  input: Record<string, unknown>;
  /**
   * Provider-specific opaque metadata captured from the wire response.
   * Echoed back verbatim in the next request so providers that bind
   * extra state to function calls keep working. Example: Gemini's
   * `thoughtSignature` — required for tool-use turns with thinking
   * models, otherwise the next request fails with 400 "Function call
   * is missing a thought_signature in functionCall parts".
   *
   * Keys are namespaced by intent so multiple wires can coexist:
   *   - `google.thoughtSignature` — Gemini signed-thought blob
   * Other providers can add their own keys without colliding.
   */
  providerMeta?: Record<string, unknown>;
}

export interface ToolResultBlock {
  type: 'tool_result';
  tool_use_id: string;
  /**
   * The original tool name. Useful for providers like Google Gemini that
   * need the tool name in `functionResponse.name` — the tool_use_id is
   * only a session-local identifier and is not stable across replays.
   * Always set by ToolExecutor; may be absent on manually-constructed blocks.
   */
  name?: string | undefined;
  content: string;
  is_error?: boolean | undefined;
  /**
   * Provider cache boundary. Set at request-composition time on a CLONE of the
   * trailing durable block (never on the stored message) so the conversation
   * prefix becomes an incrementally extendable cache entry. Wires that use
   * explicit markers (Anthropic) emit it; every other wire rebuilds
   * tool_result content explicitly and drops it.
   */
  cache_control?: { type: 'ephemeral' | undefined };
  /**
   * Structured tool error information. Present on error results produced
   * by the unified tool error taxonomy (tool-error-taxonomy.ts). Consumed
   * by retry logic, audit log, and observability. Stripped before sending
   * to the provider (it's an internal extension, not part of the wire format).
   */
  _toolErrorInfo?: ToolErrorInfo | undefined;
  /**
   * Structured Kanban denial details for runtime callers and observability.
   * Provider adapters deliberately serialize only the human-facing `content`.
   */
  _kanbanBoundary?:
    | (import('@wrongstack/kanban').KanbanBoundaryEvaluation & {
        boardId?: string | undefined;
        taskId?: string | undefined;
        readinessIssues?: import('@wrongstack/kanban').KanbanContractReadinessIssue[] | undefined;
      })
    | undefined;
}

export interface ImageBlock {
  type: 'image';
  source: {
    type: 'base64' | 'url';
    media_type?: string | undefined;
    data?: string | undefined;
    url?: string | undefined;
  };
}

/**
 * A document the user attached, today a PDF. It travels natively to a model
 * whose catalog entry lists PDF input (Anthropic, Gemini, OpenAI) and as its
 * extracted `text` to every other model: the fallback rides on the block, so
 * the request path needs no PDF parser and a later switch to a model without
 * PDF input still has something to send.
 */
export interface DocumentBlock {
  type: 'document';
  source: {
    type: 'base64';
    media_type: 'application/pdf';
    data: string;
  };
  /** File name shown to the model and in the transcript. */
  name?: string | undefined;
  /** Extracted text, page-marked; sent in place of the file where PDFs are not accepted. */
  text: string;
  /** Page count, for labels. */
  pages?: number | undefined;
}

/** What a model without PDF input receives in place of a document block. */
export function documentAsText(b: DocumentBlock): TextBlock {
  const label = `${b.name ?? 'document.pdf'}${b.pages ? `, ${b.pages} page${b.pages === 1 ? '' : 's'}` : ''}`;
  const body =
    b.text.trim().length > 0 ? b.text : '(no extractable text: the PDF has no text layer)';
  return { type: 'text', text: `<attached-pdf name="${label}">\n${body}\n</attached-pdf>` };
}

/**
 * Chain-of-thought / extended-thinking content emitted by the model.
 *
 * Both Anthropic extended thinking (`{type:'thinking', thinking, signature}`)
 * and DeepSeek reasoning mode (top-level `reasoning_content` on the assistant
 * message) require this content to be echoed back verbatim on the next
 * request, otherwise the provider returns 400:
 *   - Anthropic: "The `content[].thinking` in the thinking mode must be passed back"
 *   - DeepSeek:  "The `reasoning_content` in the thinking mode must be passed back"
 *
 * `signature` is Anthropic-specific (an opaque integrity blob). DeepSeek
 * doesn't issue a signature — the field is absent for that provider.
 *
 * Per Anthropic, thinking blocks MUST appear before any text/tool_use blocks
 * in an assistant message. Stream builders preserve that order.
 */
export interface ThinkingBlock {
  type: 'thinking';
  thinking: string;
  signature?: string | undefined;
  providerMeta?: Record<string, unknown>;
}

export type ContentBlock =
  | TextBlock
  | ToolUseBlock
  | ToolResultBlock
  | ImageBlock
  | DocumentBlock
  | ThinkingBlock;

export function isTextBlock(b: ContentBlock): b is TextBlock {
  return b.type === 'text';
}
export function isToolUseBlock(b: ContentBlock): b is ToolUseBlock {
  return b.type === 'tool_use';
}
export function isToolResultBlock(b: ContentBlock): b is ToolResultBlock {
  return b.type === 'tool_result';
}
export function isImageBlock(b: ContentBlock): b is ImageBlock {
  return b.type === 'image';
}

const TOOL_IMAGES_SYMBOL = Symbol.for('wrongstack.tool.images');
const STAGED_TOOL_IMAGES = new WeakMap<object, Map<string, ImageBlock[]>>();

/**
 * Attach tool-produced {@link ImageBlock}s to a structured tool output or
 * {@link ToolResultBlock} as a non-enumerable symbol property so JSON
 * serialization, schema validation (`additionalProperties: false`), and
 * deep-equality checks on the output object remain unaffected.
 */
export function attachToolImages<T extends object>(target: T, images: readonly ImageBlock[]): T {
  if (images.length === 0) return target;
  const existing = getToolImages(target);
  Object.defineProperty(target, TOOL_IMAGES_SYMBOL, {
    value: existing.length > 0 ? [...existing, ...images] : [...images],
    enumerable: false,
    configurable: true,
    writable: true,
  });
  return target;
}

export function getToolImages(target: unknown): ImageBlock[] {
  if (!target || typeof target !== 'object') return [];
  const raw = (target as Record<symbol, unknown>)[TOOL_IMAGES_SYMBOL];
  return Array.isArray(raw) ? (raw.filter(isImageBlock) as ImageBlock[]) : [];
}

/**
 * Stage tool-produced {@link ImageBlock}s for a tool call whose `execute()`
 * returns a primitive string (e.g. `browser_screenshot` or `wrapMCPTool`).
 */
export function stageToolCallImages(
  ctx: object | undefined,
  toolUseId: string | undefined,
  images: readonly ImageBlock[],
): void {
  if (!ctx || typeof ctx !== 'object' || images.length === 0) return;
  let byCall = STAGED_TOOL_IMAGES.get(ctx);
  if (!byCall) {
    byCall = new Map<string, ImageBlock[]>();
    STAGED_TOOL_IMAGES.set(ctx, byCall);
  }
  const key = toolUseId ?? '';
  const prev = byCall.get(key);
  byCall.set(key, prev ? [...prev, ...images] : [...images]);
}

export function consumeStagedToolCallImages(
  ctx: object | undefined,
  toolUseId: string | undefined,
): ImageBlock[] {
  if (!ctx || typeof ctx !== 'object') return [];
  const byCall = STAGED_TOOL_IMAGES.get(ctx);
  if (!byCall) return [];
  const key = toolUseId ?? '';
  const specific = byCall.get(key) ?? [];
  byCall.delete(key);
  if (key !== '') {
    const fallback = byCall.get('') ?? [];
    byCall.delete('');
    if (fallback.length > 0) return [...specific, ...fallback];
  }
  return specific;
}
