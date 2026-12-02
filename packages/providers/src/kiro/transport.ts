// Kiro native transport for WrongStack.
//
// Kiro is not an OpenAI/Anthropic/Google wire. It speaks an AWS event-stream
// protocol over `runtime.{region}.kiro.dev/generateAssistantResponse`, with
// profile-scoped credentials, strict user/assistant alternation, and tool
// results carried inside user turns. This module owns that wire end to end.

import { randomUUID } from 'node:crypto';
import type {
  Capabilities,
  Provider,
  ProviderContextLimit,
  Request,
  StreamEvent,
  Usage,
} from '@wrongstack/contracts/types';
import { ProviderError } from '@wrongstack/contracts/types';
import { ProviderError as ProviderErrorClass } from '@wrongstack/contracts/types';
import { redactSensitiveText } from './debug.js';
import { getKiroEffortConfig } from './effort.js';
import {
  getKiroEndpoints,
  getKiroRegionFromEndpoint,
  getKiroRegionFromProfileArn,
  normalizeRegion,
  resolveApiRegion,
} from './endpoints.js';
import { parseKiroEvent, parseKiroExceptionFrame, type KiroErrorData, type KiroUsageData } from './event-parser.js';
import { decodeKiroEventStream } from './event-stream.js';
import { prepareHistory, assertHistoryWithinLimit, HISTORY_LIMIT, HISTORY_LIMIT_CONTEXT_WINDOW } from './history.js';
import {
  isKiroToolStructureRule,
  kiroConversationEntries,
  repairKiroConversation,
} from './history-validator.js';
import { getKiroCliCredentials, getKiroCliCredentialsAllowExpired, refreshViaKiroCli } from './kiro-cli.js';
import { getKiroIdeCredentials, getKiroIdeCredentialsAllowExpired } from './kiro-ide.js';
import {
  invalidateKiroProfileArn,
  KiroManagementHttpError,
  resolveKiroProfileArn,
} from './management.js';
import { getCachedModels, isCacheStale, resolveKiroModel, updateKiroModelsCache } from './models.js';
import type { ProviderLiveModel } from '../provider-account-types.js';
import { toErrorMessage } from '@wrongstack/core/utils';
import { isApiKey, kiroAuthHeaders, kiroUserAgent } from './oauth.js';
import {
  type KiroAuthMethod,
  type KiroCanonicalMessage,
  type KiroCredentials,
  type KiroModelDescriptor,
  type ToolResultMessage,
  textOf,
} from './pi-compat.js';
import {
  exponentialBackoff,
  extractKiroReason,
  firstTokenTimeoutForModel,
  isCapacityError,
  isNonRetryableBodyError,
  isTooBigError,
  KIRO_REASON_CODES,
  MAX_RETRY_DELAY,
  resolveRequestRateRetryDelay,
} from './retry.js';
import { kiroTokenTypeHeaders } from './token-type.js';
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
  toKiroToolUseId,
  TOOL_RESULT_LIMIT,
  truncate,
} from './transform.js';

const MAX_RETRIES = 3;
const IDLE_TIMEOUT_MS = 300_000;
const API_KEY_REGION = 'us-east-1';

const THINKING_TAGS = [
  { open: '<thinking>', close: '</thinking>' },
  { open: '<think>', close: '</think>' },
  { open: '<reasoning>', close: '</reasoning>' },
  { open: '<thought>', close: '</thought>' },
] as const;

export interface KiroProviderCredentials {
  accessToken: string;
  refreshToken?: string | undefined;
  /** Epoch milliseconds. */
  expiresAt?: number | undefined;
  authMethod?: KiroAuthMethod | undefined;
  region?: string | undefined;
  profileArn?: string | undefined;
  clientId?: string | undefined;
  clientSecret?: string | undefined;
  tokenEndpoint?: string | undefined;
  startUrl?: string | undefined;
  isEnterprise?: boolean | undefined;
}

export interface KiroProviderOptions {
  id?: string | undefined;
  credentials: KiroProviderCredentials;
  fetchImpl?: typeof fetch | undefined;
  onRefresh?:
    | ((credentials: {
        accessToken: string;
        refreshToken: string;
        expiresAt: number;
        region: string;
        profileArn?: string | undefined;
        authMethod: KiroAuthMethod;
        clientId?: string | undefined;
        clientSecret?: string | undefined;
        tokenEndpoint?: string | undefined;
        startUrl?: string | undefined;
        isEnterprise?: boolean | undefined;
      }) => void)
    | undefined;
  onModels?: ((models: ProviderLiveModel[]) => void) | undefined;
  capabilities?: Partial<Capabilities> | undefined;
  /** Maximum idle gap between body chunks. 0 disables it. */
  streamIdleTimeoutMs?: number | undefined;
  /** First-event deadline. Defaults to the model's known value or 90s. */
  firstTokenTimeoutMs?: number | undefined;
  /** Provider-owned token access for internal refresh/CLI fallback. */
  allowCliFallback?: boolean | undefined;
}

export class KiroProvider implements Provider {
  readonly id: string;
  readonly capabilities: Capabilities;
  private credentials: KiroProviderCredentials;
  private readonly fetchImpl: typeof fetch;
  private readonly onRefresh: KiroProviderOptions['onRefresh'];
  private readonly onModels: KiroProviderOptions['onModels'];
  private readonly idleTimeoutMs: number;
  private readonly firstTokenTimeoutMs: number | undefined;
  private readonly allowCliFallback: boolean;
  private refreshInFlight: Promise<void> | undefined;

  constructor(opts: KiroProviderOptions) {
    this.id = opts.id ?? 'kiro';
    this.credentials = { ...opts.credentials };
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.onRefresh = opts.onRefresh;
    this.onModels = opts.onModels;
    this.idleTimeoutMs = opts.streamIdleTimeoutMs ?? IDLE_TIMEOUT_MS;
    this.firstTokenTimeoutMs = opts.firstTokenTimeoutMs;
    this.allowCliFallback = opts.allowCliFallback ?? true;
    this.capabilities = {
      tools: true,
      parallelTools: true,
      vision: true,
      streaming: true,
      promptCache: false,
      systemPrompt: true,
      jsonMode: false,
      reasoning: true,
      maxContext: 0,
      cacheControl: 'none',
      topK: false,
      frequencyPenalty: false,
      presencePenalty: false,
      seed: false,
      structuredOutput: false,
      logprobs: false,
      audio: false,
      multipleCompletions: false,
      ...opts.capabilities,
    };
  }

  get accessToken(): string {
    return this.credentials.accessToken;
  }

  /** Current credential snapshot for callers that need region/profile metadata. */
  snapshot(): Readonly<KiroProviderCredentials> {
    return { ...this.credentials };
  }

  async refreshContextLimit(
    model: string,
    opts: { signal: AbortSignal },
  ): Promise<ProviderContextLimit | undefined> {
    const region = resolveApiRegion(this.credentials.region ?? API_KEY_REGION);
    if (isCacheStale(region)) {
      try {
        await this.ensureFreshCredential(opts.signal);
        const models = await updateKiroModelsCache(
          this.credentials.accessToken,
          region,
          this.credentials.profileArn,
          this.fetchImpl,
        );
        this.onModels?.(
          models.map((entry) => ({
            id: entry.id,
            name: entry.name,
            maxContext: entry.contextWindow,
            vision: entry.input.includes('image'),
          })),
        );
      } catch (error) {
        process.stderr.write(`Kiro model list refresh failed: ${toErrorMessage(error)}\n`);
      }
    }
    const match = getCachedModels(region).find(
      (entry) => entry.id === model || entry.kiroModelId === model,
    );
    return match ? { maxContext: match.contextWindow, source: 'provider' } : undefined;
  }

  async *stream(req: Request, opts: { signal: AbortSignal }): AsyncIterable<StreamEvent> {
    const model = this.resolveModel(req.model);
    const kiroModelId = resolveKiroModel(req.model, model?.kiroModelId ?? req.model);
    const region = resolveApiRegion(
      this.credentials.region ??
      (model?.baseUrl ? getKiroRegionFromEndpoint(model.baseUrl) : undefined) ??
      API_KEY_REGION,
    );
    const modelDescriptor: KiroModelDescriptor = model ?? {
      id: req.model,
      name: req.model,
      api: 'kiro-api',
      provider: 'kiro',
      baseUrl: getKiroEndpoints(region).runtime,
      reasoning: true,
      input: ['text', 'image'],
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      contextWindow: 200_000,
    };

    const messages = this.normalizeRequestMessages(req);
    const systemPrompt = this.systemPrompt(req);
    const conversationId = req.cache?.sessionId ?? randomUUID();
    const thinkingEnabled = req.reasoning?.enabled === true || modelDescriptor.reasoning;
    const effort = this.reasoningFields(req, kiroModelId, modelDescriptor);

    let lastError: unknown;
    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      if (opts.signal.aborted) throw abortReason(opts.signal);
      const emitted = { value: false };
      try {
        await this.ensureFreshCredential(opts.signal);
        const profileArn = await this.resolveProfile(region, opts.signal);
        const runtimeRegion = getKiroRegionFromProfileArn(profileArn) ?? region;
        const endpoint = new URL(
          'generateAssistantResponse',
          getKiroEndpoints(runtimeRegion).runtime,
        ).toString();
        const requestBody = this.buildRequestBody({
          messages,
          systemPrompt,
          tools: req.tools ?? [],
          kiroModelId,
          conversationId,
          profileArn,
          thinkingEnabled,
          effort,
        });
        const events = this.postAndDecode({
          endpoint,
          body: requestBody,
          model: modelDescriptor,
          signal: opts.signal,
          emitted,
        });
        for await (const event of events) {
          emitted.value = true;
          yield event;
        }
        return;
      } catch (error) {
        lastError = error;
        if (opts.signal.aborted) throw abortReason(opts.signal);
        if (emitted.value) throw error;
        const retry = await this.retryDecision(error, attempt, region, opts.signal);
        if (!retry.retry) throw error;
        await abortableDelay(retry.delayMs, opts.signal);
      }
    }
    throw lastError instanceof Error ? lastError : new Error(String(lastError));
  }

  async complete(req: Request, opts: { signal: AbortSignal }) {
    const { aggregateStream } = await import('../aggregate.js');
    return aggregateStream(this.stream(req, opts));
  }

  private resolveModel(modelId: string) {
    const region = this.credentials.region ?? API_KEY_REGION;
    return getCachedModels(resolveApiRegion(region)).find(
      (entry) => entry.id === modelId || entry.kiroModelId === modelId,
    );
  }

  private normalizeRequestMessages(req: Request): KiroCanonicalMessage[] {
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
        const resultText = typeof result.content === 'string' ? result.content : textOf(result.content);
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

  private systemPrompt(req: Request): string {
    return (req.system ?? []).map((block) => block.text).filter(Boolean).join('\n\n');
  }

  private reasoningFields(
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

  private buildRequestBody(args: {
    messages: KiroCanonicalMessage[];
    systemPrompt: string;
    tools: NonNullable<Request['tools']>;
    kiroModelId: string;
    conversationId: string;
    profileArn: string;
    thinkingEnabled: boolean;
    effort: Record<string, unknown> | undefined;
  }): Record<string, unknown> {
    const normalized = relocateDisplacedToolResults(normalizeMessages(args.messages));
    let systemPrompt = args.systemPrompt;
    if (args.thinkingEnabled && args.effort?.['output_config']) {
      const level = args.effort['output_config'] as { effort?: string };
      const budget = THINKING_BUDGET[level.effort ?? 'medium'] ?? THINKING_BUDGET.medium;
      systemPrompt = `<thinking_mode>enabled</thinking_mode><max_thinking_length>${budget}</max_thinking_length>${
        systemPrompt ? `\n${systemPrompt}` : ''
      }`;
    }

    const { history: rawHistory, systemPrepended, currentMsgStartIdx } = buildHistory(
      normalized,
      args.kiroModelId,
      systemPrompt,
    );
    const history = prepareHistory(rawHistory, true);
    const contextWindow = this.contextWindowFor(args.kiroModelId);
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

  private contextWindowFor(kiroModelId: string): number {
    const cached = getCachedModels(resolveApiRegion(this.credentials.region ?? API_KEY_REGION)).find(
      (entry) => entry.kiroModelId === kiroModelId || entry.id === kiroModelId,
    );
    return cached?.contextWindow ?? 200_000;
  }

  private async resolveProfile(region: string, signal: AbortSignal): Promise<string> {
    if (this.credentials.profileArn) return this.credentials.profileArn;
    try {
      return await resolveKiroProfileArn(
        { accessToken: this.credentials.accessToken, region },
        undefined,
        this.fetchImpl,
      );
    } catch (error) {
      if (!(error instanceof KiroManagementHttpError) || error.status !== 403) throw error;
      const fresh = await this.refreshCredential(signal, true);
      if (!fresh?.access) throw error;
      return resolveKiroProfileArn(
        { accessToken: this.credentials.accessToken, region },
        undefined,
        this.fetchImpl,
      );
    }
  }

  private async ensureFreshCredential(signal: AbortSignal): Promise<void> {
    if (isApiKey(this.credentials.accessToken)) return;
    if (this.credentials.authMethod === 'apikey') return;
    if (this.refreshInFlight) return this.refreshInFlight;
    const expiresAt = this.credentials.expiresAt;
    if (expiresAt !== undefined && Number.isFinite(expiresAt) && Date.now() < expiresAt - 60_000) {
      return;
    }
    this.refreshInFlight = this.refreshCredential(signal, false)
      .then(() => {})
      .finally(() => {
        this.refreshInFlight = undefined;
      });
    return this.refreshInFlight;
  }

  /** Refresh via the stored grant, then fall back to the machine's Kiro login. */
  private async refreshCredential(
    signal: AbortSignal,
    force: boolean,
  ): Promise<KiroCredentials | undefined> {
    const current = this.credentials;
    if (current.authMethod === 'apikey' || isApiKey(current.accessToken)) return undefined;
    const packed = unpackRefresh(current.refreshToken);
    if (packed) {
      packed.region = current.region ?? packed.region;
      packed.clientId = current.clientId ?? packed.clientId;
      packed.clientSecret = current.clientSecret ?? packed.clientSecret;
      packed.tokenEndpoint = current.tokenEndpoint ?? packed.tokenEndpoint;
    }
    if (packed && (!current.expiresAt || force || Date.now() >= current.expiresAt - 60_000)) {
      try {
        const refreshed = await refreshKiroGrant(packed, signal, this.fetchImpl);
        this.applyRefreshed(refreshed);
        return refreshed;
      } catch {
        // Fall through to a Kiro CLI/IDE-owned session below.
      }
    }

    if (!this.allowCliFallback) return undefined;
    let fallback = getKiroCliSocialTokenSafe() ?? getKiroCliCredentials();
    if (!fallback) fallback = getKiroIdeCredentials();
    if (!fallback) {
      const expired = getKiroCliCredentialsAllowExpired() ?? getKiroIdeCredentialsAllowExpired();
      if (expired) {
        const expiredPacked = unpackRefresh(expired.refresh);
        if (expiredPacked) {
          expiredPacked.region = expired.region || expiredPacked.region;
          expiredPacked.clientId = expired.clientId || expiredPacked.clientId;
          expiredPacked.clientSecret = expired.clientSecret || expiredPacked.clientSecret;
        }
        const refreshed = expiredPacked
          ? await refreshKiroGrant(expiredPacked, signal, this.fetchImpl).catch(() => undefined)
          : undefined;
        if (refreshed) {
          this.applyRefreshed(refreshed);
          return refreshed;
        }
      }
    }
    if (fallback) {
      this.applyRefreshed(fallback);
      return fallback;
    }
    const cliRefreshed = refreshViaKiroCli();
    if (cliRefreshed) {
      this.applyRefreshed(cliRefreshed);
      return cliRefreshed;
    }
    return undefined;
  }

  private applyRefreshed(refreshed: KiroCredentials): void {
    this.credentials = {
      accessToken: refreshed.access,
      refreshToken: refreshed.refresh,
      expiresAt: refreshed.expires,
      authMethod: refreshed.authMethod,
      region: refreshed.region,
      profileArn: refreshed.profileArn ?? this.credentials.profileArn,
      clientId: refreshed.clientId || this.credentials.clientId,
      clientSecret: refreshed.clientSecret || this.credentials.clientSecret,
      startUrl: refreshed.startUrl ?? this.credentials.startUrl,
      isEnterprise: refreshed.isEnterprise ?? this.credentials.isEnterprise,
      tokenEndpoint: this.credentials.tokenEndpoint,
    };
    this.onRefresh?.({
      accessToken: this.credentials.accessToken,
      refreshToken: this.credentials.refreshToken ?? '',
      expiresAt: this.credentials.expiresAt ?? Date.now() + 3_600_000,
      region: this.credentials.region ?? API_KEY_REGION,
      ...(this.credentials.profileArn ? { profileArn: this.credentials.profileArn } : {}),
      authMethod: this.credentials.authMethod ?? 'idc',
      ...(this.credentials.clientId ? { clientId: this.credentials.clientId } : {}),
      ...(this.credentials.clientSecret ? { clientSecret: this.credentials.clientSecret } : {}),
      ...(this.credentials.tokenEndpoint ? { tokenEndpoint: this.credentials.tokenEndpoint } : {}),
      ...(this.credentials.startUrl ? { startUrl: this.credentials.startUrl } : {}),
      ...(this.credentials.isEnterprise !== undefined
        ? { isEnterprise: this.credentials.isEnterprise }
        : {}),
    });
  }

  private async retryDecision(
    error: unknown,
    attempt: number,
    region: string,
    signal: AbortSignal,
  ): Promise<{ retry: boolean; delayMs: number }> {
    if (attempt >= MAX_RETRIES) return { retry: false, delayMs: 0 };
    if (error instanceof KiroManagementHttpError && error.status === 403) {
      await this.refreshCredential(signal, true);
      invalidateKiroProfileArn({ accessToken: this.credentials.accessToken, region });
      return { retry: true, delayMs: exponentialBackoff(attempt, 500, MAX_RETRY_DELAY) };
    }
    if (error instanceof ProviderErrorClass) {
      if (error.kind === 'context_overflow' || error.kind === 'quota_exhausted') {
        return { retry: false, delayMs: 0 };
      }
      if (error.status === 403) {
        await this.refreshCredential(signal, true);
        invalidateKiroProfileArn({ accessToken: this.credentials.accessToken, region });
        return { retry: true, delayMs: exponentialBackoff(attempt, 500, MAX_RETRY_DELAY) };
      }
      if (error.status === 429) {
        const reason = extractKiroReason(error.body?.raw ?? '');
        if (reason === KIRO_REASON_CODES.USER_REQUEST_RATE_EXCEEDED) {
          return {
            retry: true,
            delayMs: resolveRequestRateRetryDelay(undefined).delayMs,
          };
        }
      }
      if (error.retryable || error.status === 408 || error.status >= 500) {
        return { retry: true, delayMs: exponentialBackoff(attempt, 1000, MAX_RETRY_DELAY) };
      }
      return { retry: false, delayMs: 0 };
    }
    if (error instanceof Error && /timeout|terminated|ECONNRESET|fetch failed/i.test(error.message)) {
      return { retry: true, delayMs: exponentialBackoff(attempt, 1000, MAX_RETRY_DELAY) };
    }
    return { retry: false, delayMs: 0 };
  }

  private async *postAndDecode(args: {
    endpoint: string;
    body: Record<string, unknown>;
    model: KiroModelDescriptor;
    signal: AbortSignal;
    emitted: { value: boolean };
  }): AsyncIterable<StreamEvent> {
    const invocationId = randomUUID();
    const mid = randomUUID().replace(/-/g, '');
    const userAgent = `aws-sdk-rust/1.0.0 ua/2.1 os/other lang/rust api/codewhispererstreaming#1.28.3 m/E app/AmazonQ-For-CLI md/appVersion-1.28.3-${mid}`;
    const response = await this.fetchImpl(args.endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/vnd.amazon.eventstream',
        ...kiroAuthHeaders(this.credentials.accessToken),
        ...kiroTokenTypeHeaders(this.credentials.accessToken),
        'x-amzn-codewhisperer-optout': 'true',
        'amz-sdk-invocation-id': invocationId,
        'amz-sdk-request': 'attempt=1; max=1',
        'x-amzn-kiro-agent-mode': 'vibe',
        'x-amz-user-agent': userAgent,
        'user-agent': userAgent,
      },
      body: JSON.stringify(args.body),
      signal: args.signal,
    });
    if (!response.ok) {
      const text = redactSensitiveText(await response.text().catch(() => ''));
      throw this.httpError(response.status, response.statusText, text, response.headers);
    }
    if (!response.body) throw new Error('Kiro returned an empty response body');

    const state = new KiroStreamState(args.model, args.model.id);
    yield { type: 'message_start', model: args.model.id };
    const decoder = decodeKiroEventStream(response.body);
    const iterator = decoder[Symbol.asyncIterator]();
    let first = true;
    const firstTokenMs = this.firstTokenTimeoutMs ?? firstTokenTimeoutForModel(args.model.id);
    while (true) {
      if (args.signal.aborted) throw abortReason(args.signal);
      const next = await withDeadline(
        iterator.next(),
        first ? firstTokenMs : this.idleTimeoutMs,
        args.signal,
        first ? 'first token' : 'stream idle',
      );
      first = false;
      if (next.done) break;
      const frame = next.value;
      const messageType = frame.headers[':message-type'];
      const key = frame.headers[':event-type'] ?? frame.headers[':exception-type'] ?? '';
      let payload: Record<string, unknown> = {};
      if (frame.payload.length > 0) {
        try {
          payload = JSON.parse(new TextDecoder().decode(frame.payload)) as Record<string, unknown>;
        } catch {
          payload = {};
        }
      }
      if (messageType === 'exception' || messageType === 'error') {
        const data = parseKiroExceptionFrame(key, payload) ?? {
          error: key || 'KiroStreamError',
          kind: 'unknown' as const,
          ...(typeof payload['message'] === 'string' ? { message: payload['message'] } : {}),
        };
        throw streamErrorFromFrame(data, this.id);
      }
      const event = parseKiroEvent(key, payload);
      if (!event || event.type === 'ignored') continue;
      for (const canonical of state.consume(event)) {
        args.emitted.value = true;
        yield canonical;
      }
    }
    for (const canonical of state.finish()) {
      args.emitted.value = true;
      yield canonical;
    }
  }

  private httpError(
    status: number,
    statusText: string,
    body: string,
    headers: Headers,
  ): ProviderError {
    const reason = extractKiroReason(body);
    const message =
      isTooBigError(status, body)
        ? `Kiro API error: context_length_exceeded (${status} ${body})`
        : `Kiro API error: ${status} ${statusText} ${body}`;
    const kind = isTooBigError(status, body)
      ? 'context_overflow'
      : isNonRetryableBodyError(body)
        ? 'quota_exhausted'
        : isCapacityError(body)
          ? 'overloaded'
          : status === 401 || status === 403
            ? 'auth'
            : status === 429
              ? 'rate_limit'
              : status === 408
                ? 'timeout'
                : status >= 500
                  ? 'server'
                  : 'invalid_request';
    const retryable =
      kind === 'overloaded' ||
      kind === 'server' ||
      kind === 'timeout' ||
      (kind === 'rate_limit' && reason === KIRO_REASON_CODES.USER_REQUEST_RATE_EXCEEDED);
    const headerRetry = headers.get('retry-after-ms') ?? headers.get('retry-after');
    const retryAfterMs = headerRetry ? Number(headerRetry) * (headers.has('retry-after-ms') ? 1 : 1000) : undefined;
    return new ProviderError(message, status, retryable, this.id, {
      body: {
        message: body.slice(0, 500),
        raw: body.slice(0, 2000),
        ...(reason ? { code: reason } : {}),
        ...(Number.isFinite(retryAfterMs) ? { retryAfterMs } : {}),
      },
      kind,
    });
  }
}

const THINKING_BUDGET: Record<string, number> = {
  low: 10_000,
  medium: 20_000,
  high: 30_000,
  xhigh: 50_000,
  max: 50_000,
};

function getKiroCliSocialTokenSafe(): KiroCredentials | undefined {
  try {
    // Imported lazily to keep the common API-key path free of CLI probing.
    return getKiroCliCredentials();
  } catch {
    return undefined;
  }
}

function abortReason(signal: AbortSignal): unknown {
  return signal.reason ?? new DOMException('The operation was aborted', 'AbortError');
}

function abortableDelay(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.reject(abortReason(signal));
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
      reject(abortReason(signal));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

async function withDeadline<T>(
  promise: Promise<T>,
  ms: number,
  signal: AbortSignal,
  label: string,
): Promise<T> {
  if (ms <= 0) return promise;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`Kiro ${label} timeout`)), ms);
        signal.addEventListener('abort', () => reject(abortReason(signal)), { once: true });
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function streamErrorFromFrame(data: KiroErrorData, providerId: string): ProviderError {
  const reason = data.reason;
  const status =
    data.kind === 'throttling'
      ? 429
      : data.kind === 'validation'
        ? 400
        : data.kind === 'serviceUnavailable'
          ? 503
          : 500;
  return new ProviderError(
    `Kiro API stream error: ${data.error}${data.message ? `: ${data.message}` : ''}`,
    status,
    data.kind === 'throttling' || data.kind === 'serviceUnavailable',
    providerId,
    {
      body: { message: data.message ?? data.error, ...(reason ? { code: reason } : {}) },
    },
  );
}

interface PackedRefresh {
  refreshToken: string;
  authMethod: KiroAuthMethod;
  region: string;
  clientId?: string | undefined;
  clientSecret?: string | undefined;
  tokenEndpoint?: string | undefined;
}

function unpackRefresh(value: string | undefined): PackedRefresh | undefined {
  if (!value) return undefined;
  const parts = value.split('|');
  const method = parts[parts.length - 1] as KiroAuthMethod | undefined;
  // The region is stored on the credential, never inside the packed grant.
  // Formats mirror kiro-cli: token|id|secret|idc, token|desktop,
  // token|clientId|tokenEndpoint|external-idp, token|apikey.
  if (method === 'desktop') {
    return { refreshToken: parts[0] ?? '', authMethod: 'desktop', region: 'us-east-1' };
  }
  if (method === 'external-idp') {
    return {
      refreshToken: parts[0] ?? '',
      authMethod: 'external-idp',
      clientId: parts[1] ?? '',
      tokenEndpoint: parts[2] ?? '',
      region: 'us-east-1',
    };
  }
  if (method === 'apikey') {
    return { refreshToken: parts[0] ?? '', authMethod: 'apikey', region: 'us-east-1' };
  }
  if (method === 'idc' || parts.length >= 3) {
    return {
      refreshToken: parts[0] ?? '',
      authMethod: 'idc',
      clientId: parts[1] ?? '',
      clientSecret: parts[2] ?? '',
      region: 'us-east-1',
    };
  }
  return { refreshToken: value, authMethod: 'idc', region: 'us-east-1' };
}

/** Exported for auth.ts. Exchanges a packed Kiro refresh credential. */
export async function refreshKiroGrant(
  packed: PackedRefresh,
  signal: AbortSignal,
  fetchImpl: typeof fetch = fetch,
): Promise<KiroCredentials> {
  if (packed.authMethod === 'apikey') {
    return {
      access: packed.refreshToken,
      refresh: `${packed.refreshToken}|apikey`,
      expires: Date.now() + 365 * 24 * 3_600_000,
      clientId: '',
      clientSecret: '',
      region: 'us-east-1',
      authMethod: 'apikey',
    };
  }
  if (packed.authMethod === 'desktop') {
    const url = `https://prod.${packed.region}.auth.desktop.kiro.dev/refreshToken`;
    const response = await fetchImpl(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'Kiro-Desktop/0.2.13 (darwin; arm64)',
      },
      body: JSON.stringify({ refreshToken: packed.refreshToken }),
      signal,
    });
    if (!response.ok) throw new Error(`Kiro desktop token refresh failed: ${response.status}`);
    const data = (await response.json()) as {
      accessToken?: string;
      refreshToken?: string;
      expiresIn?: number;
      profileArn?: string;
    };
    if (!data.accessToken) throw new Error('Kiro desktop refresh returned no access token');
    return {
      access: data.accessToken,
      refresh: `${data.refreshToken ?? packed.refreshToken}|desktop`,
      expires: Date.now() + (data.expiresIn ?? 3600) * 1000 - 5 * 60_000,
      clientId: '',
      clientSecret: '',
      region: packed.region,
      authMethod: 'desktop',
      profileArn: data.profileArn,
    };
  }
  if (packed.authMethod === 'external-idp') {
    if (!packed.tokenEndpoint) throw new Error('Kiro external IdP credential has no token endpoint');
    const response = await fetchImpl(packed.tokenEndpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
        'User-Agent': 'wrongstack',
      },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        client_id: packed.clientId ?? '',
        refresh_token: packed.refreshToken,
      }).toString(),
      signal,
    });
    if (!response.ok) throw new Error(`Kiro external IdP refresh failed: ${response.status}`);
    const data = (await response.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
    };
    if (!data.access_token) throw new Error('Kiro external IdP refresh returned no access token');
    return {
      access: data.access_token,
      refresh: `${data.refresh_token ?? packed.refreshToken}|${packed.clientId ?? ''}|${
        packed.tokenEndpoint
      }|external-idp`,
      expires: Date.now() + (data.expires_in ?? 3600) * 1000 - 5 * 60_000,
      clientId: packed.clientId ?? '',
      clientSecret: '',
      region: packed.region,
      authMethod: 'external-idp',
    };
  }

  const region = normalizeRegion(packed.region) ?? 'us-east-1';
  const response = await fetchImpl(`https://oidc.${region}.amazonaws.com/token`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...kiroUserAgent('ssooidc', 'E'),
    },
    body: JSON.stringify({
      clientId: packed.clientId ?? '',
      clientSecret: packed.clientSecret ?? '',
      refreshToken: packed.refreshToken,
      grantType: 'refresh_token',
    }),
    signal,
  });
  if (!response.ok) throw new Error(`Kiro token refresh failed: ${response.status}`);
  const data = (await response.json()) as {
    accessToken?: string;
    refreshToken?: string;
    expiresIn?: number;
  };
  if (!data.accessToken || !data.refreshToken) {
    throw new Error('Kiro token refresh returned no tokens');
  }
  return {
    access: data.accessToken,
    refresh: `${data.refreshToken}|${packed.clientId ?? ''}|${packed.clientSecret ?? ''}|idc`,
    expires: Date.now() + (data.expiresIn ?? 3600) * 1000 - 5 * 60_000,
    clientId: packed.clientId ?? '',
    clientSecret: packed.clientSecret ?? '',
    region,
    authMethod: 'idc',
  };
}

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
      format:
        block.type === 'image' ? (block.source.media_type?.split('/')[1] ?? 'png') : 'png',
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

class KiroStreamState {
  private readonly model: KiroModelDescriptor;
  private readonly fallbackModel: string;
  private textOpen = false;
  private thinkingOpen = false;
  private thinkingBuffer = '';
  private activeEndTag = '</thinking>';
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
        out.push(...this.closeText(), { type: 'tool_use_start', id: toolUseId, name });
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
      out.push(...this.textDelta(event.data));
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

  private textDelta(text: string): StreamEvent[] {
    const out: StreamEvent[] = [];
    let rest = text;
    while (rest.length > 0) {
      if (this.thinkingOpen) {
        const end = rest.indexOf(this.activeEndTag);
        if (end < 0) {
          const tail = longestTagPrefixSuffix(rest, this.activeEndTag);
          const safe = rest.slice(0, rest.length - tail);
          if (safe) {
            this.thinkingBuffer += safe;
            out.push({ type: 'thinking_delta', text: safe });
          }
          rest = rest.slice(safe.length);
          break;
        }
        if (end > 0) {
          const part = rest.slice(0, end);
          this.thinkingBuffer += part;
          out.push({ type: 'thinking_delta', text: part });
        }
        rest = rest.slice(end + this.activeEndTag.length);
        out.push({ type: 'thinking_stop' });
        this.thinkingOpen = false;
        if (rest.startsWith('\n\n')) rest = rest.slice(2);
        continue;
      }

      const found = findEarliestTag(rest);
      if (!found) {
        out.push(...this.emitText(rest));
        break;
      }
      if (found.at > 0) out.push(...this.emitText(rest.slice(0, found.at)));
      this.thinkingOpen = true;
      this.activeEndTag = found.tag.close;
      this.thinkingBuffer = '';
      out.push({ type: 'thinking_start' });
      rest = rest.slice(found.at + found.tag.open.length);
    }
    return out;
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
      this.thinkingBuffer = '';
      out.push({ type: 'thinking_start' });
    }
    this.thinkingBuffer += text;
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

function findEarliestTag(
  text: string,
): { at: number; tag: (typeof THINKING_TAGS)[number] } | undefined {
  let best: { at: number; tag: (typeof THINKING_TAGS)[number] } | undefined;
  for (const tag of THINKING_TAGS) {
    const at = text.indexOf(tag.open);
    if (at >= 0 && (!best || at < best.at)) best = { at, tag };
  }
  return best;
}

function longestTagPrefixSuffix(text: string, tag: string): number {
  const max = Math.min(text.length, tag.length - 1);
  for (let length = max; length > 0; length--) {
    if (text.endsWith(tag.slice(0, length))) return length;
  }
  return 0;
}

function estimateTokens(text: string): number {
  return text.length === 0 ? 0 : Math.ceil(text.length / 4);
}

export { KiroManagementHttpError, parseKiroEvent };
