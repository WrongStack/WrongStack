// Feature 5: Message Transformation — Kiro request history.

import { createHash } from 'node:crypto';
import type { Tool } from '@wrongstack/contracts/types';
import {
  documentsAsText,
  imagesOf,
  type KiroCanonicalMessage,
  type KiroToolSpec,
  type PiMessage,
  type TextContent,
  type ToolCall,
  type ToolResultMessage,
} from './pi-compat.js';

export interface KiroImage {
  format: string;
  source: { bytes: string };
}
export interface KiroToolUse {
  name: string;
  toolUseId: string;
  input: Record<string, unknown>;
}
export interface KiroToolResult {
  content: Array<{ text: string }>;
  status: 'success' | 'error';
  toolUseId: string;
}
export type { KiroToolSpec };
export interface KiroUserInputMessage {
  content: string;
  modelId: string;
  origin: 'KIRO_CLI';
  images?: KiroImage[];
  userInputMessageContext?: { toolResults?: KiroToolResult[]; tools?: KiroToolSpec[] };
}
export interface KiroAssistantResponseMessage {
  content: string;
  toolUses?: KiroToolUse[];
}
export interface KiroHistoryEntry {
  userInputMessage?: KiroUserInputMessage;
  assistantResponseMessage?: KiroAssistantResponseMessage;
}

type DeveloperMessage = Omit<KiroCanonicalMessage, 'role'> & { role: 'developer' };
type KiroInputMessage = PiMessage | DeveloperMessage;

export const TOOL_RESULT_LIMIT = 250_000;
export const EMPTY_CONTENT_PLACEHOLDER = 'Please proceed with the task.';

export function sanitizeSurrogates(text: string): string {
  return text.replace(
    /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g,
    '',
  );
}

export function truncate(text: string, limit: number): string {
  if (text.length <= limit) return text;
  const half = Math.floor(limit / 2);
  // Never cut through a surrogate pair: a lone half is ill-formed UTF-16 and
  // gets rejected (or mangled to U+FFFD) when the request body is serialized.
  let headEnd = half;
  const lastHead = text.charCodeAt(headEnd - 1);
  if (headEnd > 0 && lastHead >= 0xd800 && lastHead <= 0xdbff) headEnd -= 1;
  let tailStart = text.length - half;
  const firstTail = text.charCodeAt(tailStart);
  if (tailStart < text.length && firstTail >= 0xdc00 && firstTail <= 0xdfff) tailStart += 1;
  return `${text.substring(0, headEnd)}\n... [TRUNCATED] ...\n${text.substring(tailStart)}`;
}

const KIRO_TOOL_USE_ID_PATTERN = /^[a-zA-Z0-9_.:-]{1,64}$/;

/** Preserve native Kiro ids, hash ids from other wires to a stable legal id. */
export function toKiroToolUseId(toolUseId: string): string {
  if (KIRO_TOOL_USE_ID_PATTERN.test(toolUseId)) return toolUseId;
  const digest = createHash('sha256').update(toolUseId).digest('base64url').slice(0, 32);
  return `wstack_${digest}`;
}

export function normalizeMessages(messages: KiroInputMessage[]): KiroCanonicalMessage[] {
  return messages
    .filter((msg) => {
      if (msg.role !== 'assistant') return true;
      const stop = (msg as { stopReason?: string }).stopReason;
      return stop !== 'error' && stop !== 'aborted';
    })
    .map((msg) => (msg.role === 'developer' ? { ...msg, role: 'user' as const } : msg));
}

/** Move each tool result directly after the assistant turn that issued its call. */
export function relocateDisplacedToolResults(
  messages: KiroCanonicalMessage[],
): KiroCanonicalMessage[] {
  const out: KiroCanonicalMessage[] = [];
  const pending = [...messages];
  while (pending.length > 0) {
    const msg = pending.shift() as KiroCanonicalMessage;
    out.push(msg);
    if (msg.role !== 'assistant' || !Array.isArray(msg.content)) continue;
    for (const block of msg.content) {
      if (block.type !== 'tool_use') continue;
      const at = pending.findIndex(
        (p) => p.role === 'toolResult' && (p as ToolResultMessage).toolCallId === block.id,
      );
      if (at >= 0) out.push(...pending.splice(at, 1));
    }
  }
  return out;
}

export function extractImages(msg: KiroCanonicalMessage) {
  if (msg.role === 'toolResult' || typeof msg.content === 'string') return [];
  return imagesOf(msg.content);
}

export function getContentText(msg: KiroCanonicalMessage): string {
  if (msg.role === 'toolResult') return documentsAsText(msg.content);
  return documentsAsText(msg.content);
}

export function convertToolsToKiro(tools: Tool[]): KiroToolSpec[] {
  return tools.map((tool) => ({
    toolSpecification: {
      name: tool.name,
      description: tool.description,
      inputSchema: { json: tool.inputSchema as Record<string, unknown> },
    },
  }));
}

export function convertImagesToKiro(
  images: Array<{ source: { media_type?: string | undefined; data?: string | undefined } }>,
): KiroImage[] {
  return images.map((img) => ({
    format: img.source.media_type?.split('/')[1] || 'png',
    source: { bytes: img.source.data ?? '' },
  }));
}

function appendToolResult(
  history: KiroHistoryEntry[],
  result: KiroToolResult,
  images: KiroImage[],
  modelId: string,
): void {
  const last = history[history.length - 1];
  const previous = last?.userInputMessage;
  if (previous) {
    if (images.length > 0) previous.images = [...(previous.images ?? []), ...images];
    previous.userInputMessageContext ??= {};
    previous.userInputMessageContext.toolResults = [
      ...(previous.userInputMessageContext.toolResults ?? []),
      result,
    ];
    return;
  }
  history.push({
    userInputMessage: {
      content: '',
      modelId,
      origin: 'KIRO_CLI',
      ...(images.length > 0 ? { images } : {}),
      userInputMessageContext: { toolResults: [result] },
    },
  });
}

export function buildHistory(
  messages: KiroCanonicalMessage[],
  modelId: string,
  systemPrompt?: string,
): { history: KiroHistoryEntry[]; systemPrepended: boolean; currentMsgStartIdx: number } {
  const history: KiroHistoryEntry[] = [];
  let systemPrepended = false;

  let currentMsgStartIdx = messages.length - 1;
  while (currentMsgStartIdx > 0 && messages[currentMsgStartIdx]?.role === 'toolResult') {
    currentMsgStartIdx--;
  }
  if (currentMsgStartIdx >= 0 && messages[currentMsgStartIdx]?.role === 'assistant') {
    const content = messages[currentMsgStartIdx]?.content;
    const hasToolCall = Array.isArray(content) && content.some((b) => b.type === 'tool_use');
    if (!hasToolCall) currentMsgStartIdx++;
  }

  const historyMessages = messages.slice(0, currentMsgStartIdx);
  for (let i = 0; i < historyMessages.length; i++) {
    const msg = historyMessages[i]!;
    if (msg.role === 'user') {
      let content = getContentText(msg);
      if (systemPrompt && !systemPrepended) {
        content = `${systemPrompt}\n\n${content}`;
        systemPrepended = true;
      }
      const images = extractImages(msg);
      const uim: KiroUserInputMessage = {
        content: sanitizeSurrogates(content),
        modelId,
        origin: 'KIRO_CLI',
        ...(images.length > 0 ? { images: convertImagesToKiro(images) } : {}),
      };
      const previous = history[history.length - 1]?.userInputMessage;
      if (previous) {
        previous.content =
          previous.content && uim.content
            ? `${previous.content}\n\n${uim.content}`
            : previous.content || uim.content;
        if (uim.images) previous.images = [...(previous.images ?? []), ...uim.images];
      } else {
        history.push({ userInputMessage: uim });
      }
      continue;
    }

    if (msg.role === 'assistant') {
      let armContent = '';
      const armToolUses: KiroToolUse[] = [];
      let armHadBlocks = false;
      if (Array.isArray(msg.content)) {
        for (const block of msg.content) {
          if (block.type === 'text') {
            armContent += (block as TextContent).text;
            armHadBlocks = true;
          } else if (block.type === 'thinking') {
            armHadBlocks = true;
          } else if (block.type === 'tool_use') {
            const tc = block as ToolCall;
            armToolUses.push({
              name: tc.name,
              toolUseId: toKiroToolUseId(tc.id),
              input: tc.input as Record<string, unknown>,
            });
            armHadBlocks = true;
          }
        }
      }
      if (!armContent && armToolUses.length === 0 && !armHadBlocks) continue;
      history.push({
        assistantResponseMessage: {
          content: armContent,
          ...(armToolUses.length > 0 ? { toolUses: armToolUses } : {}),
        },
      });
      continue;
    }

    if (msg.role === 'toolResult') {
      const trMsg = msg as ToolResultMessage;
      const toolResults: KiroToolResult[] = [
        {
          content: [{ text: truncate(getContentText(msg), TOOL_RESULT_LIMIT) }],
          status: trMsg.isError ? 'error' : 'success',
          toolUseId: toKiroToolUseId(trMsg.toolCallId),
        },
      ];
      const toolImages = [...imagesOf(trMsg.content)];
      let j = i + 1;
      while (j < historyMessages.length && historyMessages[j]?.role === 'toolResult') {
        const next = historyMessages[j] as ToolResultMessage;
        toolResults.push({
          content: [{ text: truncate(getContentText(next), TOOL_RESULT_LIMIT) }],
          status: next.isError ? 'error' : 'success',
          toolUseId: toKiroToolUseId(next.toolCallId),
        });
        toolImages.push(...imagesOf(next.content));
        j++;
      }
      i = j - 1;
      const images = convertImagesToKiro(toolImages);
      toolResults.forEach((result, index) => {
        appendToolResult(history, result, index === 0 ? images : [], modelId);
      });
    }
  }
  return { history, systemPrepended, currentMsgStartIdx };
}
