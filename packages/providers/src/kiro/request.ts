import type { Request } from '@wrongstack/contracts/types';
import { getKiroEffortConfig } from './effort.js';
import {
  assertHistoryWithinLimit,
  HISTORY_LIMIT,
  HISTORY_LIMIT_CONTEXT_WINDOW,
  prepareHistory,
} from './history.js';
import {
  isKiroToolStructureRule,
  kiroConversationEntries,
  repairKiroConversation,
} from './history-validator.js';
import {
  type KiroCanonicalMessage,
  type KiroModelDescriptor,
  type ToolResultMessage,
  textOf,
} from './pi-compat.js';
import {
  buildHistory,
  convertToolsToKiro,
  EMPTY_CONTENT_PLACEHOLDER,
  type KiroHistoryEntry,
  type KiroImage,
  type KiroToolResult,
  type KiroToolSpec,
  normalizeMessages,
  relocateDisplacedToolResults,
  sanitizeSurrogates,
  TOOL_RESULT_LIMIT,
  toKiroToolUseId,
  truncate,
} from './transform.js';

export function normalizeRequestMessages(req: Request): KiroCanonicalMessage[] {
  const out: KiroCanonicalMessage[] = [];
  for (const message of req.messages) {
    if (message.role === 'assistant') {
      out.push({ ...message, role: 'assistant' });
      continue;
    }
    if (message.role === 'system') {
      out.push({ role: 'user', content: textOf(message.content) });
      continue;
    }
    if (typeof message.content === 'string') {
      out.push({ role: 'user', content: message.content });
      continue;
    }
    const toolResults = message.content.filter((block) => block.type === 'tool_result');
    const other = message.content.filter((block) => block.type !== 'tool_result');
    for (const result of toolResults) {
      if (result.type !== 'tool_result') continue;
      const resultText =
        typeof result.content === 'string' ? result.content : textOf(result.content);
      out.push({
        role: 'toolResult',
        toolCallId: result.tool_use_id,
        content: [{ type: 'text', text: resultText }],
        ...(result.is_error ? { isError: true } : {}),
      } as unknown as ToolResultMessage);
    }
    if (other.length > 0) out.push({ role: 'user', content: other });
  }
  return out;
}

export function reasoningFields(
  req: Request,
  kiroModelId: string,
  model: KiroModelDescriptor,
): Record<string, unknown> | undefined {
  const level = req.reasoning?.enabled ? req.reasoning.effort : undefined;
  if (!level || level === 'none' || !model.reasoning) return undefined;
  const config = getKiroEffortConfig(undefined, kiroModelId);
  if (!config) return undefined;
  const target = level === 'minimal' ? 'low' : level;
  const order = ['low', 'medium', 'high', 'xhigh', 'max'];
  let effort: string | undefined = config.values.includes(target) ? target : undefined;
  if (!effort) {
    const at = order.indexOf(target);
    for (let i = at; i >= 0 && !effort; i--) {
      if (config.values.includes(order[i]!)) effort = order[i];
    }
    for (let i = at + 1; i < order.length && !effort; i++) {
      if (config.values.includes(order[i]!)) effort = order[i];
    }
  }
  effort ??= config.values[0];
  if (!effort) return undefined;
  return config.field === 'output_config'
    ? {
        output_config: { effort },
        thinking: {
          type: 'adaptive',
          ...(config.summarizedThinking ? { display: 'summarized' } : {}),
        },
      }
    : { reasoning: { effort } };
}

export function buildRequestBody(args: {
  messages: KiroCanonicalMessage[];
  systemPrompt: string;
  tools: NonNullable<Request['tools']>;
  kiroModelId: string;
  conversationId: string;
  profileArn: string;
  contextWindow: number;
  effort: Record<string, unknown> | undefined;
}): Record<string, unknown> {
  const normalized = relocateDisplacedToolResults(normalizeMessages(args.messages));
  let systemPrompt = args.systemPrompt;
  if (args.effort?.['output_config']) {
    const level = args.effort['output_config'] as { effort?: string };
    const budget = THINKING_BUDGET[level.effort ?? 'medium'] ?? THINKING_BUDGET.medium;
    systemPrompt = `<thinking_mode>enabled</thinking_mode><max_thinking_length>${budget}</max_thinking_length>${
      systemPrompt ? `\n${systemPrompt}` : ''
    }`;
  }

  const {
    history: rawHistory,
    systemPrepended,
    currentMsgStartIdx,
  } = buildHistory(normalized, args.kiroModelId, systemPrompt);
  const history = prepareHistory(rawHistory, true);
  const contextWindow = args.contextWindow;
  const dynamicHistoryLimit = Math.floor(
    (contextWindow / HISTORY_LIMIT_CONTEXT_WINDOW) * HISTORY_LIMIT,
  );
  assertHistoryWithinLimit(history, dynamicHistoryLimit);

  const currentMessages = normalized.slice(currentMsgStartIdx);
  const first = currentMessages[0];
  let currentContent = '';
  const currentToolResults: KiroToolResult[] = [];
  let currentImages: KiroImage[] | undefined;

  if (first?.role === 'assistant') {
    const arm = assistantPayload(first);
    if (arm.content || arm.toolUses.length > 0) {
      const last = history[history.length - 1];
      const previous = last?.assistantResponseMessage;
      if (history.length > 0 && !last?.userInputMessage && previous) {
        previous.content =
          previous.content && arm.content
            ? `${previous.content}\n\n${arm.content}`
            : previous.content || arm.content;
        if (arm.toolUses.length > 0) {
          previous.toolUses = [...(previous.toolUses ?? []), ...arm.toolUses];
        }
      } else {
        history.push({
          assistantResponseMessage: {
            content: arm.content,
            ...(arm.toolUses.length > 0 ? { toolUses: arm.toolUses } : {}),
          },
        });
      }
    }
    for (const message of currentMessages.slice(1)) {
      if (message.role !== 'toolResult') continue;
      currentToolResults.push(...toolResultsFrom(message));
      const images = imagesFrom(message);
      if (images.length > 0) {
        currentImages = [...(currentImages ?? []), ...images];
      }
    }
  } else if (first?.role === 'toolResult') {
    for (const message of currentMessages) {
      if (message.role !== 'toolResult') continue;
      currentToolResults.push(...toolResultsFrom(message));
      const images = imagesFrom(message);
      if (images.length > 0) currentImages = [...(currentImages ?? []), ...images];
    }
  } else if (first?.role === 'user') {
    currentContent = textOf(first.content);
    if (systemPrompt && !systemPrepended) currentContent = `${systemPrompt}\n\n${currentContent}`;
    const images = imagesFrom(first);
    if (images.length > 0) currentImages = images;
  }

  const baseTools = args.tools.length > 0 ? convertToolsToKiro(args.tools) : [];
  const finalTools = history.length > 0 ? addPlaceholderTools(baseTools, history) : baseTools;
  let context: { toolResults?: KiroToolResult[]; tools?: KiroToolSpec[] } | undefined;
  if (currentToolResults.length > 0 || finalTools.length > 0) {
    context = {};
    if (currentToolResults.length > 0) context.toolResults = currentToolResults;
    if (finalTools.length > 0) context.tools = finalTools;
  }
  if (currentContent === '' && currentToolResults.length === 0) {
    currentContent = EMPTY_CONTENT_PLACEHOLDER;
  }

  const entries = kiroConversationEntries(history, {
    content: currentContent,
    modelId: args.kiroModelId,
    origin: 'KIRO_CLI',
    ...(currentImages ? { images: currentImages } : {}),
    ...(context ? { userInputMessageContext: context } : {}),
  });
  const repair = repairKiroConversation(entries);
  const repairedCurrent = repair.entries[repair.entries.length - 1]?.userInputMessage;
  let wireHistory: KiroHistoryEntry[];
  let wireContent: string;
  let wireContext: typeof context;
  if (repairedCurrent) {
    wireHistory = repair.entries.slice(0, -1);
    wireContent = repairedCurrent.content;
    wireContext = repairedCurrent.userInputMessageContext;
  } else {
    wireHistory = [];
    wireContent = currentContent || EMPTY_CONTENT_PLACEHOLDER;
    wireContext = context?.tools?.length ? { tools: context.tools } : undefined;
  }
  const remaining = repair.remaining.filter((entry) => isKiroToolStructureRule(entry.rule));
  if (remaining.length > 0) {
    // The request may still be rejected, but the agent sees a diagnostic
    // instead of a silent failure.
    console.warn(
      `[wrongstack-kiro] outbound history violates ${remaining
        .map((entry) => `${entry.rule}@${entry.index}`)
        .join(', ')} after repair`,
    );
  }

  return {
    conversationState: {
      chatTriggerType: 'MANUAL',
      agentTaskType: 'vibe',
      conversationId: args.conversationId,
      currentMessage: {
        userInputMessage: {
          content: sanitizeSurrogates(wireContent),
          modelId: args.kiroModelId,
          origin: 'KIRO_CLI',
          ...(currentImages ? { images: currentImages } : {}),
          ...(wireContext ? { userInputMessageContext: wireContext } : {}),
        },
      },
      ...(wireHistory.length > 0 ? { history: wireHistory } : {}),
    },
    ...(args.effort ? { additionalModelRequestFields: args.effort } : {}),
    profileArn: args.profileArn,
    agentMode: 'vibe',
  };
}

const THINKING_BUDGET: Record<string, number> = {
  low: 10_000,
  medium: 20_000,
  high: 30_000,
  xhigh: 50_000,
  max: 50_000,
};

function toolResultsFrom(message: KiroCanonicalMessage): KiroToolResult[] {
  if (message.role !== 'toolResult') return [];
  const tr = message as ToolResultMessage;
  return [
    {
      content: [{ text: truncate(textOf(tr.content), TOOL_RESULT_LIMIT) }],
      status: tr.isError ? 'error' : 'success',
      toolUseId: toKiroToolUseId(tr.toolCallId),
    },
  ];
}

function imagesFrom(message: KiroCanonicalMessage): KiroImage[] {
  if (typeof message.content === 'string') return [];
  return message.content
    .filter((block) => block.type === 'image')
    .map((block) => ({
      format: block.type === 'image' ? (block.source.media_type?.split('/')[1] ?? 'png') : 'png',
      source: { bytes: block.type === 'image' ? (block.source.data ?? '') : '' },
    }));
}

function assistantPayload(message: KiroCanonicalMessage): {
  content: string;
  toolUses: Array<{ name: string; toolUseId: string; input: Record<string, unknown> }>;
} {
  if (typeof message.content === 'string') return { content: message.content, toolUses: [] };
  let content = '';
  const toolUses: Array<{ name: string; toolUseId: string; input: Record<string, unknown> }> = [];
  for (const block of message.content) {
    if (block.type === 'text') content += block.text;
    else if (block.type === 'tool_use') {
      toolUses.push({
        name: block.name,
        toolUseId: toKiroToolUseId(block.id),
        input: block.input,
      });
    }
  }
  return { content, toolUses };
}

function addPlaceholderTools(tools: KiroToolSpec[], history: KiroHistoryEntry[]): KiroToolSpec[] {
  const names = new Set<string>();
  for (const entry of history) {
    for (const use of entry.assistantResponseMessage?.toolUses ?? []) names.add(use.name);
  }
  const existing = new Set(tools.map((tool) => tool.toolSpecification.name));
  const missing = [...names].filter((name) => !existing.has(name));
  if (missing.length === 0) return tools;
  return [
    ...tools,
    ...missing.map((name) => ({
      toolSpecification: {
        name,
        description: 'Tool',
        inputSchema: { json: { type: 'object' as const, properties: {} } },
      },
    })),
  ];
}
