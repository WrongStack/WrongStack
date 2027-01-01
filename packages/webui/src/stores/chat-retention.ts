import type { ChatRetentionBudget, ToolExecution } from './chat-store-types';
import type { ChatMessage } from './types.js';

export function dedupeRepeatedBlocks(text: string): string {
  if (!text) return text;
  const paraSplit = text.split(/\n{2,}/);
  const paras: string[] = [];
  for (const p of paraSplit) {
    if (paras.length > 0 && paras[paras.length - 1]?.trim() === p.trim()) continue;
    paras.push(p);
  }
  const cleaned = paras.map((p) => {
    const lines = p.split('\n');
    const out: string[] = [];
    for (const line of lines) {
      if (out.length > 0 && line.trim().length > 0 && out[out.length - 1]?.trim() === line.trim()) {
        continue;
      }
      out.push(line);
    }
    return out.join('\n');
  });
  return cleaned.join('\n\n');
}

export const MAX_CHAT_MESSAGES = 1000;
export const MAX_PERSISTED_MESSAGES = 200;
export const MAX_CHAT_RETAINED_BYTES = 48 * 1024 * 1024;
export const MAX_CHAT_FIELD_CHARS = 2 * 1024 * 1024;
/**
 * Browser `localStorage` budget per lane. Full transcripts live in the server
 * session journal and replay on reconnect; `localStorage` only needs a fast
 * F5 preview + unsubmitted queue backup without blowing the ~5 MB origin quota
 * or writing multi-megabyte blobs to LevelDB.
 */
export const MAX_PERSISTED_LANE_BYTES = 512 * 1024;
export const MAX_PERSISTED_FIELD_CHARS = 32 * 1024;
export const MAX_PERSISTED_THINKING_LOG_CHARS = 32 * 1024;
/** Cap tool payloads mirrored inside `lane.executions` so large outputs aren't
 *  duplicated unboundedly in RAM alongside `lane.messages`. */
export const MAX_EXECUTION_OUTPUT_CHARS = 64 * 1024;

function safeHeadSlice(text: string, end: number): string {
  let clamped = Math.max(0, Math.min(end, text.length));
  if (clamped > 0 && clamped < text.length) {
    const code = text.charCodeAt(clamped - 1);
    if (code >= 0xd800 && code <= 0xdbff) clamped--;
  }
  return text.slice(0, clamped);
}

function safeTailSlice(text: string, length: number): string {
  let start = Math.max(0, text.length - Math.max(0, length));
  if (start > 0 && start < text.length) {
    const code = text.charCodeAt(start);
    if (code >= 0xdc00 && code <= 0xdfff) start++;
  }
  return text.slice(start);
}

export function boundChatField(text: string, maxChars = MAX_CHAT_FIELD_CHARS): string {
  const safeMax =
    typeof maxChars === 'number' && Number.isFinite(maxChars) && maxChars >= 1
      ? Math.floor(maxChars)
      : MAX_CHAT_FIELD_CHARS;
  if (text.length <= safeMax) return text;
  const marker = '\n\n… [older streamed text omitted to protect memory] …\n\n';
  if (safeMax <= marker.length) {
    const head = Math.ceil(safeMax / 2);
    return safeHeadSlice(text, head) + safeTailSlice(text, safeMax - head);
  }
  const available = safeMax - marker.length;
  const head = Math.ceil(available / 2);
  return safeHeadSlice(text, head) + marker + safeTailSlice(text, available - head);
}

const unknownBytesCache = new WeakMap<object, number>();

function estimateUnknownBytes(value: unknown): number {
  if (value === undefined) return 0;
  const cacheable = typeof value === 'object' && value !== null;
  if (cacheable) {
    const cached = unknownBytesCache.get(value as object);
    if (cached !== undefined) return cached;
  }
  let bytes: number;
  try {
    bytes = JSON.stringify(value).length * 2;
  } catch {
    bytes = MAX_CHAT_FIELD_CHARS * 2;
  }
  if (cacheable) unknownBytesCache.set(value as object, bytes);
  return bytes;
}

function normalizeRetainedMessage(message: ChatMessage, maxFieldChars: number): ChatMessage {
  const content =
    typeof message.content === 'string'
      ? boundChatField(message.content, maxFieldChars)
      : message.content;
  const toolResult =
    message.toolResult === undefined
      ? undefined
      : boundChatField(message.toolResult, maxFieldChars);
  const thinkingLog = message.thinkingLog
    ? { ...message.thinkingLog, text: boundChatField(message.thinkingLog.text, maxFieldChars) }
    : undefined;
  const toolInput =
    estimateUnknownBytes(message.toolInput) > maxFieldChars * 2
      ? '[tool input omitted from live transcript to protect memory]'
      : message.toolInput;
  if (
    content === message.content &&
    toolResult === message.toolResult &&
    thinkingLog?.text === message.thinkingLog?.text &&
    toolInput === message.toolInput
  ) {
    return message;
  }
  return {
    ...message,
    content,
    ...(toolResult !== undefined ? { toolResult } : {}),
    ...(thinkingLog ? { thinkingLog } : {}),
    ...(toolInput !== undefined ? { toolInput } : {}),
  };
}

function retainedChatMessageBytes(message: ChatMessage): number {
  let bytes =
    384 +
    (typeof message.content === 'string' ? message.content.length * 2 : 0) +
    (message.toolResult?.length ?? 0) * 2 +
    (message.thinkingLog?.text.length ?? 0) * 2 +
    estimateUnknownBytes(message.toolInput);
  for (const attachment of message.attachments ?? []) {
    bytes += (attachment.dataUrl?.length ?? 0) * 2 + 192;
  }
  for (const line of message.sageLines ?? []) bytes += line.length * 2;
  for (const line of message.progressLines ?? []) bytes += line.length * 2;
  return bytes;
}

export function retainWebChatMessages(
  messages: readonly ChatMessage[],
  budget: ChatRetentionBudget = {},
): ChatMessage[] {
  const maxMessages = Math.max(
    1,
    Math.floor(
      typeof budget.maxMessages === 'number' && Number.isFinite(budget.maxMessages)
        ? budget.maxMessages
        : MAX_CHAT_MESSAGES,
    ),
  );
  const maxBytes = Math.max(
    1,
    Math.floor(
      typeof budget.maxBytes === 'number' && Number.isFinite(budget.maxBytes)
        ? budget.maxBytes
        : MAX_CHAT_RETAINED_BYTES,
    ),
  );
  const maxFieldChars = Math.max(
    1,
    Math.floor(
      typeof budget.maxFieldChars === 'number' && Number.isFinite(budget.maxFieldChars)
        ? budget.maxFieldChars
        : MAX_CHAT_FIELD_CHARS,
    ),
  );
  const retained: ChatMessage[] = [];
  let bytes = 0;

  for (let index = messages.length - 1; index >= 0 && retained.length < maxMessages; index -= 1) {
    let message = normalizeRetainedMessage(messages[index]!, maxFieldChars);
    let messageBytes = retainedChatMessageBytes(message);
    if (messageBytes > maxBytes && message.attachments?.some((item) => item.dataUrl)) {
      message = {
        ...message,
        attachments: message.attachments.map((item) => ({ ...item, dataUrl: undefined })),
      };
      messageBytes = retainedChatMessageBytes(message);
    }
    if (retained.length > 0 && bytes + messageBytes > maxBytes) break;
    retained.push(message);
    bytes += messageBytes;
  }

  retained.reverse();
  return retained;
}

/**
 * Bound a lane's already-sliced message list to a `localStorage`-safe byte
 * budget (newest messages win). Messages within `maxFieldChars` keep their
 * original object identity so memoized callers and unit tests see no needless
 * cloning.
 */
export function boundPersistedMessages(
  messages: readonly ChatMessage[],
  maxBytes = MAX_PERSISTED_LANE_BYTES,
  maxFieldChars = MAX_PERSISTED_FIELD_CHARS,
): ChatMessage[] {
  if (messages.length === 0) return [];
  const safeMaxBytes =
    typeof maxBytes === 'number' && Number.isFinite(maxBytes) && maxBytes > 0
      ? maxBytes
      : MAX_PERSISTED_LANE_BYTES;
  const safeMaxFieldChars =
    typeof maxFieldChars === 'number' && Number.isFinite(maxFieldChars) && maxFieldChars > 0
      ? Math.floor(maxFieldChars)
      : MAX_PERSISTED_FIELD_CHARS;
  const retained: ChatMessage[] = [];
  let bytes = 0;

  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const raw = messages[index]!;
    const message = normalizeRetainedMessage(raw, safeMaxFieldChars);
    const messageBytes = retainedChatMessageBytes(message);
    if (retained.length > 0 && bytes + messageBytes > safeMaxBytes) break;
    retained.push(message);
    bytes += messageBytes;
  }

  retained.reverse();
  return retained;
}

export function indexToolMessages(messages: readonly ChatMessage[]): Map<string, string> {
  const index = new Map<string, string>();
  for (const m of messages) {
    if (m.role === 'tool' && m.toolUseId) index.set(m.toolUseId, m.id);
  }
  return index;
}

export function boundExecutionPayload(exec: ToolExecution): ToolExecution {
  const output =
    typeof exec.output === 'string'
      ? boundChatField(exec.output, MAX_EXECUTION_OUTPUT_CHARS)
      : exec.output;
  const input =
    estimateUnknownBytes(exec.input) > MAX_EXECUTION_OUTPUT_CHARS * 2
      ? '[tool input omitted from execution index to protect memory]'
      : exec.input;
  if (output === exec.output && input === exec.input) return exec;
  return { ...exec, input, output };
}

export function indexToolExecutions(messages: readonly ChatMessage[]): Map<string, ToolExecution> {
  const index = new Map<string, ToolExecution>();
  for (const message of messages) {
    if (message.role !== 'tool' || !message.toolUseId) continue;
    index.set(
      message.toolUseId,
      boundExecutionPayload({
        id: message.toolUseId,
        name: message.toolName ?? 'tool',
        input: message.toolInput,
        output: message.toolResult,
        durationMs: message.toolDurationMs,
        ok: message.isError !== true,
        startedAt: message.timestamp,
        ...(message.toolResult !== undefined ? { completedAt: message.timestamp } : {}),
      }),
    );
  }
  return index;
}
