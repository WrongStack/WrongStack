import { ProviderError, type StreamEvent, type Usage } from '@wrongstack/contracts/types';
import { redactSensitiveText } from './debug.js';
import type { KiroErrorData, KiroUsageData, parseKiroEvent } from './event-parser.js';
import type { KiroModelDescriptor } from './pi-compat.js';

export function streamErrorFromFrame(data: KiroErrorData, providerId: string): ProviderError {
  const reason = data.reason;
  const message = redactSensitiveText(data.message ?? data.error);
  const status =
    data.kind === 'throttling'
      ? 429
      : data.kind === 'validation'
        ? 400
        : data.kind === 'serviceUnavailable'
          ? 503
          : 500;
  return new ProviderError(
    `Kiro API stream error: ${message}`,
    status,
    data.kind === 'throttling' || data.kind === 'serviceUnavailable',
    providerId,
    {
      body: {
        message,
        ...(reason ? { code: reason } : {}),
        ...(data.retryAfterMilliseconds !== undefined
          ? { retryAfterMs: data.retryAfterMilliseconds }
          : {}),
      },
    },
  );
}

export class KiroStreamState {
  private readonly model: KiroModelDescriptor;
  private readonly fallbackModel: string;
  private textOpen = false;
  private thinkingOpen = false;
  private toolCalls = new Map<string, { name: string; input: string }>();
  private activeToolId: string | undefined;
  private totalText = '';
  private usage: Usage = { input: 0, output: 0 };
  private usageData: KiroUsageData = {};
  private sawTool = false;

  constructor(model: KiroModelDescriptor, fallbackModel: string) {
    this.model = model;
    this.fallbackModel = fallbackModel;
  }

  consume(event: Exclude<ReturnType<typeof parseKiroEvent>, null>): StreamEvent[] {
    if (event.type === 'ignored') return [];
    const out: StreamEvent[] = [];
    if (!this.model.id) this.model.id = this.fallbackModel;

    if (event.type === 'contextUsage') {
      const pct = event.data.contextUsagePercentage;
      this.usage.input = Math.round((pct / 100) * this.model.contextWindow);
      return out;
    }
    if (event.type === 'usage') {
      this.usageData = { ...this.usageData, ...event.data };
      if (event.data.contextUsagePercentage !== undefined) {
        this.usage.input = Math.round(
          (event.data.contextUsagePercentage / 100) * this.model.contextWindow,
        );
      }
      return out;
    }
    if (event.type === 'metering') return out;
    if (event.type === 'error') throw streamErrorFromFrame(event.data, this.model.provider);
    if (event.type === 'thinkingText') {
      out.push(...this.thinkingDelta(event.data));
      return out;
    }
    if (event.type === 'thinkingSignature') {
      if (this.thinkingOpen) out.push({ type: 'thinking_signature', signature: event.data });
      return out;
    }
    if (event.type === 'toolUse') {
      const { toolUseId, name, input, stop } = event.data;
      this.sawTool = true;
      if (!this.toolCalls.has(toolUseId)) {
        this.toolCalls.set(toolUseId, { name, input: '' });
        this.activeToolId = toolUseId;
        out.push(...this.closeThinking(), ...this.closeText(), {
          type: 'tool_use_start',
          id: toolUseId,
          name,
        });
      }
      const call = this.toolCalls.get(toolUseId)!;
      if (input) {
        call.input += input;
        out.push({ type: 'tool_use_input_delta', id: toolUseId, partial: input });
      }
      if (stop) out.push(...this.finishTool(toolUseId));
      return out;
    }
    if (event.type === 'toolUseInput') {
      if (this.activeToolId) {
        const call = this.toolCalls.get(this.activeToolId);
        if (call && event.data.input) {
          call.input += event.data.input;
          out.push({
            type: 'tool_use_input_delta',
            id: this.activeToolId,
            partial: event.data.input,
          });
        }
      }
      return out;
    }
    if (event.type === 'toolUseStop') {
      if (event.data.stop && this.activeToolId) out.push(...this.finishTool(this.activeToolId));
      return out;
    }
    if (event.type === 'content') {
      if (event.data === '') return out;
      out.push(...this.closeThinking());
      out.push(...this.emitText(event.data));
      return out;
    }
    return out;
  }

  finish(): StreamEvent[] {
    const out: StreamEvent[] = [...this.closeThinking(), ...this.closeText()];
    for (const id of this.toolCalls.keys()) out.push(...this.finishTool(id));
    const stopReason = this.stopReason();
    if (this.usageData.inputTokens !== undefined) this.usage.input = this.usageData.inputTokens;
    if (this.usageData.cacheReadInputTokens !== undefined) {
      this.usage.cacheRead = this.usageData.cacheReadInputTokens;
    }
    if (this.usageData.cacheWriteInputTokens !== undefined) {
      this.usage.cacheWrite = this.usageData.cacheWriteInputTokens;
    }
    this.usage.output = this.usageData.outputTokens ?? estimateTokens(this.totalText);
    out.push({
      type: 'message_stop',
      stopReason,
      usage: this.usage,
    });
    return out;
  }

  private stopReason(): 'end_turn' | 'tool_use' | 'max_tokens' | 'refusal' {
    switch (this.usageData.rawStopReason) {
      case 'MAX_TOKENS':
      case 'MODEL_CONTEXT_WINDOW_EXCEEDED':
        return 'max_tokens';
      case 'CONTENT_FILTERED':
        return 'refusal';
      case 'TOOL_USE':
        return this.sawTool ? 'tool_use' : 'end_turn';
      case 'END_TURN':
        return 'end_turn';
      default:
        return this.sawTool ? 'tool_use' : 'end_turn';
    }
  }

  private emitText(text: string): StreamEvent[] {
    if (!text) return [];
    this.totalText += text;
    const out: StreamEvent[] = [];
    if (!this.textOpen) {
      this.textOpen = true;
      out.push({ type: 'content_block_start', kind: 'text' });
    }
    out.push({ type: 'text_delta', text });
    return out;
  }

  private thinkingDelta(text: string): StreamEvent[] {
    const out: StreamEvent[] = [];
    if (!this.thinkingOpen) {
      this.thinkingOpen = true;
      out.push({ type: 'thinking_start' });
    }
    this.totalText += text;
    out.push({ type: 'thinking_delta', text });
    return out;
  }

  private closeThinking(): StreamEvent[] {
    if (!this.thinkingOpen) return [];
    this.thinkingOpen = false;
    return [{ type: 'thinking_stop' }];
  }

  private closeText(): StreamEvent[] {
    if (!this.textOpen) return [];
    this.textOpen = false;
    return [{ type: 'content_block_stop', index: 0 }];
  }

  private finishTool(id: string): StreamEvent[] {
    const call = this.toolCalls.get(id);
    if (!call) return [];
    this.toolCalls.delete(id);
    if (this.activeToolId === id) this.activeToolId = undefined;
    let input: unknown = {};
    if (call.input.trim()) {
      try {
        input = JSON.parse(call.input);
      } catch {
        input = { __raw: call.input };
      }
    }
    return [{ type: 'tool_use_stop', id, input }];
  }
}

function estimateTokens(text: string): number {
  return text.length === 0 ? 0 : Math.ceil(text.length / 4);
}
