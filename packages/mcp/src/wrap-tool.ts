import {
  type ImageBlock,
  type Permission,
  stageToolCallImages,
  type Tool,
} from '@wrongstack/contracts/types';
import { createSandboxMcpGate } from '@wrongstack/core/sandbox';
import { scrubErrorText, ToolCapabilities } from '@wrongstack/core/security';
import { mcpQualifiedToolName, toErrorMessage } from '@wrongstack/core/utils';
import {
  defaultMcpBackgroundCalls,
  type MCPBackgroundCallRecord,
  type MCPBackgroundCallRegistry,
  resolveMcpAutoBackgroundMs,
} from './background-calls.js';
import { saveMcpBinaryPayload } from './binary-artifacts.js';
import type { MCPClient } from './client.js';
import type { MCPTool, ToolCallResult } from './contracts.js';
import type { ElicitationRequester } from './elicitation.js';
import { renderStructuredResult } from './structured-result.js';
import type { MCPTaskContext as AgentContext } from './task-identity.js';

/**
 * What a tool changes is guessed from its name: the server's own annotations are
 * untrusted. Read-only mode, plan mode and parallel execution rely on the guess,
 * so a missed verb lets a write through there.
 */
const MUTATING_NAME_RE = /create|update|delete|write|send|put|post|patch|remove|rename|move/i;
const MUTATING_WORDS = new Set(
  (
    'create update delete write send set put post patch remove rename move ' +
    'insert upsert add append edit modify replace drop truncate clear reset purge destroy ' +
    'execute exec eval deploy publish upload install uninstall enable disable ' +
    'kill terminate cancel revoke grant approve reject transfer invoke save'
  ).split(' '),
);
/** Also nouns: `get_run` and `get_merge_request` only read. */
const MUTATING_VERBS_OR_NOUNS = new Set(
  (
    'run merge commit push start stop restart trigger import apply submit assign archive ' +
    'close reopen lock unlock schedule fork sync restore rollback click type fill press'
  ).split(' '),
);
const READING_VERBS = new Set(
  'get list read search find fetch describe show view count browse query check inspect'.split(' '),
);

/** Words that merely contain one of the verbs above. */
const NOT_MUTATING_WORDS = new Set(
  'input inputs output outputs compute computed computer computers dispute reputation'.split(' '),
);
/** A parameter like `deleteTable` names an action; `add` or `edit` rarely does. */
const PARAMETER_VERBS = new Set(
  'create update delete write send set put post patch remove rename move insert drop'.split(' '),
);

/** `dropTable`, `drop_table` and `DROP-TABLE` are all `drop`, `table`. */
function words(name: string): string[] {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

function isMutatingTool(mcpTool: MCPTool): boolean {
  const name = words(mcpTool.name);
  // Lower-case compounds such as `sendmail` have no word boundary to split at.
  const compound = name.some(
    (word) => !NOT_MUTATING_WORDS.has(word) && MUTATING_NAME_RE.test(word),
  );
  if (compound || name.some((word) => MUTATING_WORDS.has(word))) return true;
  if (!READING_VERBS.has(name[0] ?? '') && name.some((word) => MUTATING_VERBS_OR_NOUNS.has(word)))
    return true;
  // Check property names in the input schema for mutating intent.
  // e.g. { properties: { createTable: {...}, dropIndex: {...} } }
  const schema = mcpTool.inputSchema;
  if (schema && typeof schema === 'object') {
    const props = (schema as { properties?: Record<string, unknown> }).properties;
    if (props) {
      for (const key of Object.keys(props)) {
        // Whole words: `offset` holds "set" and `input` holds "put".
        if (words(key).some((word) => PARAMETER_VERBS.has(word))) return true;
      }
    }
  }
  return false;
}

/**
 * Resolves the live client for a tool call. A plain {@link MCPClient} for eager
 * servers, or a thunk that connects-on-demand for lazy/dormant servers (the
 * registry passes `() => this.ensureConnected(name)`).
 */
export type MCPClientResolver = MCPClient | (() => Promise<MCPClient>);

export interface MCPToolCallObserver {
  /** `caller` is the run making the call — who a server elicitation mid-call should ask. */
  onStart(caller?: ElicitationRequester | undefined): void;
  onFinish(
    result: { durationMs: number; ok: boolean },
    caller?: ElicitationRequester | undefined,
  ): void;
}

export interface MCPToolBackgroundOptions {
  /** Move calls exceeding this duration (ms) to the background. Defaults to env (`WRONGSTACK_MCP_AUTO_BACKGROUND_MS`). */
  autoBackgroundMs?: number | undefined;
  /** Registry tracking backgrounded calls (defaults to `defaultMcpBackgroundCalls`). */
  registry?: MCPBackgroundCallRegistry | undefined;
  /** Optional callback fired when a backgrounded call finishes or fails. */
  onBackgroundComplete?: ((record: MCPBackgroundCallRecord) => void) | undefined;
}

export function wrapMCPTool(
  serverName: string,
  mcpTool: MCPTool,
  client: MCPClientResolver,
  permission: Permission = 'confirm',
  sandboxTrust = false,
  observer?: MCPToolCallObserver | undefined,
  taskRunner?:
    | ((
        client: MCPClient,
        tool: MCPTool,
        input: unknown,
        context: AgentContext,
        signal?: AbortSignal,
      ) => Promise<ToolCallResult>)
    | undefined,
  backgroundOpts?: MCPToolBackgroundOptions | undefined,
): Tool {
  // Sandbox gate (plan 28): MCP tool calls are DENIED under enforced tiers —
  // their effects run in the server process and cannot be routed (SDD
  // conflict analysis). mode 'off' (default) is a pure pass-through.
  // mcpServers.*.sandboxTrust (user-global only) bypasses it for this server.
  const sandboxGate = createSandboxMcpGate({ trusted: sandboxTrust });
  // Sanitized to the provider-wire pattern ^[a-zA-Z0-9_-]{1,128}$ — server
  // names and remote tool names may contain dots/colons/spaces that
  // Anthropic-family endpoints reject with a 400. The remote call below
  // still uses the original `mcpTool.name`.
  const qualifiedName = mcpQualifiedToolName(serverName, mcpTool.name);
  const tool: Tool = {
    name: qualifiedName,
    mcpServerName: serverName,
    description: mcpTool.description ?? `${qualifiedName} (MCP tool)`,
    usageHint: `Tool provided by MCP server "${serverName}". ${mcpTool.description ?? ''}`,
    permission,
    mutating: isMutatingTool(mcpTool),
    capabilities: [ToolCapabilities.MCP_PROXY],
    inputSchema: mcpTool.inputSchema ?? { type: 'object', properties: {} },
    async execute(input, ctx, opts) {
      const startedAt = Date.now();
      observer?.onStart(ctx);
      let ok = false;
      let backgrounded = false;
      const runCall = async (): Promise<string> => {
        // For a dormant lazy server this spawns the process + handshakes before
        // the first call; for an eager server it resolves to the fixed client.
        const live = typeof client === 'function' ? await client() : client;
        // Propagate the run's abort signal. Modern Tasks use cooperative
        // tasks/cancel; legacy requests use notifications/cancelled.
        const signal = opts?.signal ?? ctx?.signal;
        const res = taskRunner
          ? await taskRunner(live, mcpTool, input, ctx, signal)
          : await live.callTool(mcpTool.name, input, {
              ...(signal ? { signal } : {}),
              requester: ctx,
            });
        if (res.urlElicitations && res.urlElicitations.length > 0) {
          // Still inside the call, so the pages go to this run's user.
          const outcomes = await live.presentUrlElicitations(
            res.urlElicitations,
            signal ?? new AbortController().signal,
          );
          throw new Error(describeUrlOutcomes(serverName, qualifiedName, outcomes));
        }
        if (res.isError) {
          const errText = describeToolError(res);
          throw new Error(errText || `MCP tool "${qualifiedName}" failed`);
        }
        ok = true;
        if (!backgrounded) {
          const images = extractMcpToolImages(res.content);
          if (images.length > 0) {
            stageToolCallImages(ctx, opts?.toolUseId, images);
          }
        }
        return renderMcpToolResult(mcpTool, res);
      };

      const thresholdMs =
        backgroundOpts?.autoBackgroundMs !== undefined
          ? backgroundOpts.autoBackgroundMs
          : resolveMcpAutoBackgroundMs();

      try {
        if (!Number.isFinite(thresholdMs) || thresholdMs <= 0) {
          return await runCall();
        }
        const timerMs = Math.min(Math.floor(thresholdMs), 2_147_483_647);
        const registry = backgroundOpts?.registry ?? defaultMcpBackgroundCalls;
        const inFlight = runCall();
        let bgTimer: ReturnType<typeof setTimeout> | undefined;
        try {
          return await Promise.race([
            inFlight,
            new Promise<string>((resolve) => {
              bgTimer = setTimeout(() => {
                backgrounded = true;
                const rec = registry.register({
                  serverName,
                  toolName: mcpTool.name,
                  qualifiedName,
                  startedAt,
                });
                void inFlight.then(
                  (output) => {
                    registry.complete(rec.id, output);
                    observer?.onFinish({ durationMs: Date.now() - startedAt, ok: true }, ctx);
                    const done = registry.get(rec.id);
                    if (done) backgroundOpts?.onBackgroundComplete?.(done);
                  },
                  (err: unknown) => {
                    const msg = toErrorMessage(err);
                    registry.fail(rec.id, msg);
                    observer?.onFinish({ durationMs: Date.now() - startedAt, ok: false }, ctx);
                    const done = registry.get(rec.id);
                    if (done) backgroundOpts?.onBackgroundComplete?.(done);
                  },
                );
                resolve(
                  `MCP tool "${qualifiedName}" exceeded ${thresholdMs}ms and moved to background (callId: ${rec.id}). The call continues running in the background.`,
                );
              }, timerMs);
              bgTimer.unref?.();
            }),
          ]);
        } finally {
          if (bgTimer) clearTimeout(bgTimer);
        }
      } finally {
        if (!backgrounded) {
          observer?.onFinish({ durationMs: Date.now() - startedAt, ok }, ctx);
        }
      }
    },
  };
  return sandboxGate(tool);
}

const MAX_ERROR_PARAMS_CHARS = 300;

const JSON_RPC_ERRORS: Readonly<Record<number, string>> = {
  [-32700]: 'parse error',
  [-32600]: 'invalid request',
  [-32601]: 'method not found',
  [-32602]: 'invalid params',
  [-32603]: 'internal error',
};

/**
 * The text of a failed call. A server may answer with a bare "error" and put
 * the code in `structuredContent`, in the JSON-RPC error's `data`, or only in
 * its number; without it the caller cannot tell what to do next.
 */
function describeToolError(result: ToolCallResult): string {
  const text = stringify(result.content);
  for (const source of [result.structuredContent, result.errorData]) {
    const outer = asRecord(source);
    const error = asRecord(outer?.['error']) ?? outer;
    const code = error?.['code'];
    if (typeof code !== 'string' || !code || text.includes(code)) continue;
    const { code: _code, message: _message, params, ...rest } = error!;
    const details = asRecord(params) ?? rest;
    // Scrubbed before the cut: half a secret no longer matches its pattern.
    const shown =
      Object.keys(details).length > 0
        ? ` ${scrubErrorText(JSON.stringify(details)).slice(0, MAX_ERROR_PARAMS_CHARS)}`
        : '';
    return `${text.trim() ? `${text}: ` : ''}${code}${shown}`;
  }
  if (result.errorCode === undefined) return text;
  const meaning = JSON_RPC_ERRORS[result.errorCode];
  return `${text} (JSON-RPC error ${result.errorCode}${meaning ? `: ${meaning}` : ''})`.trim();
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

export function renderMcpToolResult(tool: MCPTool, result: ToolCallResult): string {
  return renderStructuredResult(
    stringify(result.content),
    result.content,
    result.structuredContent,
    tool.outputSchema,
  );
}

export function extractMcpToolImages(content: unknown): ImageBlock[] {
  const items = Array.isArray(content)
    ? content
    : content && typeof content === 'object'
      ? [content]
      : [];
  const images: ImageBlock[] = [];
  for (const raw of items) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;
    if (item['type'] === 'image' && typeof item['data'] === 'string' && item['data'].length > 0) {
      const mediaType =
        typeof item['mimeType'] === 'string' && item['mimeType'].trim().length > 0
          ? item['mimeType'].trim()
          : 'image/png';
      images.push({
        type: 'image',
        source: {
          type: 'base64',
          media_type: mediaType,
          data: item['data'].trim(),
        },
      });
      continue;
    }
    if (item['type'] === 'resource' && item['resource'] && typeof item['resource'] === 'object') {
      const resource = item['resource'] as Record<string, unknown>;
      const mimeType = typeof resource['mimeType'] === 'string' ? resource['mimeType'].trim() : '';
      const blob = typeof resource['blob'] === 'string' ? resource['blob'].trim() : '';
      if (blob.length > 0 && mimeType.toLowerCase().startsWith('image/')) {
        images.push({
          type: 'image',
          source: {
            type: 'base64',
            media_type: mimeType,
            data: blob,
          },
        });
      }
    }
  }
  return images;
}

/** What the model is told after a `-32042`: which pages, what the user chose, whether to retry. */
function describeUrlOutcomes(
  serverName: string,
  toolName: string,
  outcomes: Awaited<ReturnType<MCPClient['presentUrlElicitations']>>,
): string {
  const lines = outcomes.map(({ elicitation, action }) => {
    const site = new URL(elicitation.url).host;
    const choice =
      action === 'accept'
        ? 'the user agreed to open it'
        : action === 'decline'
          ? 'the user declined'
          : 'no answer';
    return `- ${site}: ${elicitation.message} (${choice})`;
  });
  const agreed = outcomes.length > 0 && outcomes.every((o) => o.action === 'accept');
  return [
    `MCP server "${serverName}" needs the user to finish a step in the browser before "${toolName}" can run:`,
    ...lines,
    agreed
      ? 'Ask the user to tell you when they have finished, then call the tool again.'
      : 'The user did not agree to every page, so do not call the tool again unless they ask.',
  ].join('\n');
}

/**
 * Render one MCP content block as model-facing text.
 *
 * Non-text blocks used to be JSON-stringified whole, so an `image`/`audio`
 * block landed in the context as megabytes of base64 the model cannot read —
 * burning the window and tripping truncation for nothing. Binary payloads are
 * summarized; embedded resource TEXT is kept because it is readable content.
 */
const VALID_PROVIDER_TOOL_NAME_RE = /^[A-Za-z0-9_-]{1,64}$/;

export interface McpToolDeclarabilityResult {
  /** True when the tool name and inputSchema are safe to declare to strict LLM providers. */
  declarable: boolean;
  /** Human-readable reasons why strict providers may reject this tool declaration. */
  issues: string[];
}

/**
 * Inspect an MCP tool descriptor for provider-declaration hazards before
 * sending it to strict LLM tool-calling APIs (Anthropic, OpenAI, Google).
 */
export function checkMcpToolDeclarability(tool: {
  name?: unknown;
  inputSchema?: unknown;
}): McpToolDeclarabilityResult {
  const issues: string[] = [];
  const name = typeof tool.name === 'string' ? tool.name.trim() : '';
  if (!name) {
    issues.push('Tool name is empty.');
  } else if (!VALID_PROVIDER_TOOL_NAME_RE.test(name)) {
    issues.push(
      `Tool name "${name}" contains characters outside [A-Za-z0-9_-] or exceeds 64 characters.`,
    );
  }

  const schema = tool.inputSchema;
  if (schema !== undefined) {
    if (!schema || typeof schema !== 'object' || Array.isArray(schema)) {
      issues.push('inputSchema must be a JSON Schema object.');
    } else {
      const obj = schema as Record<string, unknown>;
      if (obj['type'] !== undefined && obj['type'] !== 'object') {
        issues.push(`Root inputSchema.type must be "object", got ${JSON.stringify(obj['type'])}.`);
      }
      if (obj['oneOf'] !== undefined || obj['anyOf'] !== undefined) {
        issues.push('Root inputSchema uses top-level oneOf/anyOf, which strict providers reject.');
      }
      if (obj['$ref'] !== undefined) {
        issues.push('Root inputSchema uses a top-level $ref, which strict providers reject.');
      }
    }
  }

  return { declarable: issues.length === 0, issues };
}

function readBlockTitle(item: Record<string, unknown>): string | undefined {
  const raw =
    typeof item['title'] === 'string'
      ? item['title']
      : typeof item['name'] === 'string'
        ? item['name']
        : undefined;
  const trimmed = raw?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : undefined;
}

function renderContentBlock(item: Record<string, unknown>): string {
  const type = item['type'];
  const title = readBlockTitle(item);
  if (type === 'text') {
    const text = typeof item['text'] === 'string' ? item['text'] : '';
    return title ? `[${title}]\n${text}` : text;
  }
  if (type === 'image' || type === 'audio') {
    const mime = typeof item['mimeType'] === 'string' ? item['mimeType'] : 'unknown type';
    const data = typeof item['data'] === 'string' ? item['data'] : '';
    const kb = data.length === 0 ? 0 : Math.max(1, Math.round((data.length * 3) / 4 / 1024));
    const titlePrefix = title ? `"${title}", ` : '';
    // Images are forwarded to the model as image blocks; audio has no model
    // path, so keep the bytes on disk and say where.
    const saved = type === 'audio' ? saveMcpBinaryPayload(data, mime) : undefined;
    const tail = saved ? `saved to ${saved}` : 'binary payload not inlined';
    return `[${type} content: ${titlePrefix}${mime}, ~${kb} KB — ${tail}]`;
  }
  if (type === 'resource' && item['resource'] && typeof item['resource'] === 'object') {
    const resource = item['resource'] as Record<string, unknown>;
    const uri = typeof resource['uri'] === 'string' ? resource['uri'] : 'unknown';
    const resTitle = readBlockTitle(resource) ?? title;
    const label = resTitle ? `"${resTitle}" (${uri})` : uri;
    if (typeof resource['text'] === 'string') return `[resource ${label}]\n${resource['text']}`;
    if (typeof resource['blob'] === 'string') {
      const mime = typeof resource['mimeType'] === 'string' ? `${resource['mimeType']}, ` : '';
      const kb = Math.max(1, Math.round((resource['blob'].length * 3) / 4 / 1024));
      const mimeType = typeof resource['mimeType'] === 'string' ? resource['mimeType'] : undefined;
      // Image blobs travel as image blocks; every other blob is retained.
      const saved = mimeType?.toLowerCase().startsWith('image/')
        ? undefined
        : saveMcpBinaryPayload(resource['blob'], mimeType);
      const tail = saved ? `saved to ${saved}` : 'binary payload not inlined';
      return `[resource ${label}: ${mime}~${kb} KB — ${tail}]`;
    }
    return JSON.stringify(item);
  }
  if (type === 'resource_link' && typeof item['uri'] === 'string') {
    const uri = item['uri'];
    const mime = typeof item['mimeType'] === 'string' ? `, ${item['mimeType']}` : '';
    const desc =
      typeof item['description'] === 'string' && item['description'].trim()
        ? ` — ${item['description'].trim()}`
        : '';
    const target = title ? `"${title}" (${uri}${mime})` : `${uri}${mime}`;
    return `[resource link: ${target}${desc}]`;
  }
  if ('text' in item) {
    return String(item['text'] ?? '');
  }
  return JSON.stringify(item);
}

function stringify(c: unknown): string {
  if (typeof c === 'string') return c;
  if (Array.isArray(c)) {
    return c
      .map((item) => {
        if (item && typeof item === 'object') {
          return renderContentBlock(item as Record<string, unknown>);
        }
        return String(item);
      })
      .join('\n');
  }
  if (c && typeof c === 'object') {
    return renderContentBlock(c as Record<string, unknown>);
  }
  return String(c ?? '');
}
