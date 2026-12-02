/**
 * Local type surface for the Kiro provider.
 *
 * Kiro speaks its own AWS event-stream protocol, unrelated to the three
 * OpenAI/Anthropic/Google wire families. These types are the small subset of
 * pi-ai shapes the transport was written against, expressed with WrongStack's
 * canonical contracts so the provider has no pi dependency.
 */

import type {
  ContentBlock,
  ImageBlock,
  Message as CanonicalMessage,
  TextBlock,
  ThinkingBlock,
  ToolResultBlock,
  ToolUseBlock,
} from '@wrongstack/contracts/types';

export type Role = 'user' | 'assistant' | 'toolResult' | 'system' | 'developer';

export interface KiroCanonicalMessage extends Omit<CanonicalMessage, 'role' | 'content'> {
  role: Role;
  content: string | ContentBlock[];
}

export type PiMessage = KiroCanonicalMessage;
export type Message = KiroCanonicalMessage;

export type TextContent = TextBlock;
export type ThinkingContent = ThinkingBlock;
export type ImageContent = ImageBlock;
export type ToolCall = ToolUseBlock;
export type ToolResultMessage = {
  role: 'toolResult';
  toolCallId: string;
  toolName?: string;
  content: ContentBlock[];
  isError?: boolean;
  timestamp?: number;
};
export type UserMessage = {
  role: 'user';
  content: string | ContentBlock[];
  timestamp?: number;
};
export type AssistantMessage = {
  role: 'assistant';
  content: ContentBlock[];
  api?: string;
  provider?: string;
  model?: string;
  usage: KiroPiUsage;
  stopReason: KiroPiStopReason;
  errorMessage?: string;
  timestamp: number;
};

export type KiroPiStopReason = 'stop' | 'length' | 'toolUse' | 'error' | 'aborted';

export interface KiroPiUsage {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  totalTokens: number;
  cost: { input: number; output: number; cacheRead: number; cacheWrite: number; total: number };
  contextPercent?: number;
  cacheEstimated?: boolean;
}

export interface KiroToolSpec {
  toolSpecification: {
    name: string;
    description: string;
    inputSchema: { json: Record<string, unknown> };
  };
}

export interface KiroModelDescriptor {
  id: string;
  name: string;
  api: string;
  provider: string;
  baseUrl: string;
  reasoning: boolean;
  input: Array<'text' | 'image'>;
  cost: { input: number; output: number; cacheRead: number; cacheWrite: number };
  contextWindow: number;
  maxTokens?: number | undefined;
  thinkingLevelMap?: Record<string, string> | undefined;
  firstTokenTimeout?: number;
}

export type KiroCredentials = {
  access: string;
  refresh: string;
  expires: number;
  clientId: string;
  clientSecret: string;
  region: string;
  authMethod: KiroAuthMethod;
  profileArn?: string | undefined;
  startUrl?: string | undefined;
  isEnterprise?: boolean | undefined;
};

export type KiroAuthMethod = 'idc' | 'desktop' | 'external-idp' | 'apikey';
export type KiroLoginMethod = 'auto' | 'builder-id' | 'google' | 'github';

/** A deferred stream sink compatible with the provider's event pushes. */
export class KiroEventSink<T> {
  private readonly events: T[] = [];
  private readonly waiters: Array<(result: IteratorResult<T>) => void> = [];
  private done = false;

  push(event: T): void {
    const waiter = this.waiters.shift();
    if (waiter) waiter({ value: event, done: false });
    else this.events.push(event);
  }

  end(): void {
    if (this.done) return;
    this.done = true;
    while (this.waiters.length > 0) this.waiters.shift()?.({ value: undefined as never, done: true });
  }

  [Symbol.asyncIterator](): AsyncIterator<T> {
    return {
      next: (): Promise<IteratorResult<T>> => {
        const event = this.events.shift();
        if (event !== undefined) return Promise.resolve({ value: event, done: false });
        if (this.done) return Promise.resolve({ value: undefined as never, done: true });
        return new Promise((resolve) => this.waiters.push(resolve));
      },
      return: async (): Promise<IteratorResult<T>> => {
        this.end();
        return { value: undefined as never, done: true };
      },
    };
  }
}

export function contentBlocks(content: string | ContentBlock[]): ContentBlock[] {
  return typeof content === 'string' ? [{ type: 'text', text: content }] : content;
}

export function textOf(content: string | ContentBlock[]): string {
  if (typeof content === 'string') return content;
  return content
    .map((block) => {
      if (block.type === 'text') return block.text;
      if (block.type === 'thinking') return block.thinking;
      return '';
    })
    .join('');
}

export function toolResultsOf(content: string | ContentBlock[]): ToolResultBlock[] {
  return typeof content === 'string' ? [] : content.filter((b) => b.type === 'tool_result');
}

export function imagesOf(content: string | ContentBlock[]): ImageBlock[] {
  return typeof content === 'string' ? [] : content.filter((b) => b.type === 'image');
}

export function documentsAsText(content: string | ContentBlock[]): string {
  if (typeof content === 'string') return content;
  return content
    .map((block) => {
      if (block.type === 'text') return block.text;
      if (block.type === 'document') {
        const label = block.name ?? 'document.pdf';
        return `<attached-pdf name="${label}">\n${block.text}\n</attached-pdf>`;
      }
      return '';
    })
    .join('');
}
