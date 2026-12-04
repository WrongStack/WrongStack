import * as fsp from 'node:fs/promises';
import * as path from 'node:path';
import {
  ACP_PROTOCOL_VERSION,
  type ClientCapabilities,
  configOptionValues,
  type McpServer,
  type ProtocolHandlerOptions,
  type RequestPermissionOutcome,
  type RunTurnApi,
  type SessionConfigOption,
  type SessionMode,
  type SessionSystemPrompt,
} from './protocol-contract.js';

/**
 * `terminal/wait_for_exit` must outlast the client's own command budget. The
 * client's TerminalServer keeps a command alive for its `commandTimeoutMs`
 * (5 minutes by default) and hosts budget 5 minutes per tool call, so the
 * 60 s control-plane default would report a legitimately long command as
 * `terminal/wait_for_exit timed out after 60000ms` and then release (kill) it.
 * One minute of margin covers exit propagation; the session abort still
 * cancels the wait, and a hung client is still bounded.
 */
const TERMINAL_WAIT_TIMEOUT_MS = 6 * 60_000;

/**
 * Login without leaving the client: the client relaunches this agent with
 * `args` appended (`wstack acp auth`) in a terminal, then reconnects. Offered
 * only to clients that announce terminal login.
 */
const TERMINAL_AUTH_METHOD = {
  id: 'wrongstack-auth',
  name: 'Run wstack auth',
  description: 'Configure a WrongStack model provider in an interactive terminal.',
  type: 'terminal',
  args: ['auth'],
};

/**
 * Always offered. `authenticate` with this id re-reads the saved provider
 * configuration (written by `wstack auth`) and succeeds once a model is
 * configured. The ACP registry lists only agents that advertise a method.
 */
export const CONFIG_AUTH_METHOD_ID = 'wrongstack-config';
const CONFIG_AUTH_METHOD = {
  id: CONFIG_AUTH_METHOD_ID,
  name: 'Use WrongStack provider settings',
  description:
    'Uses the provider configured with `wstack auth`. Run it in a terminal first if none is set up.',
};

/** Whether the client can run a terminal-type auth method. */
function supportsTerminalAuth(clientCapabilities: ClientCapabilities): boolean {
  if (clientCapabilities.auth?.terminal === true) return true;
  // Pre-standard flag, still sent by the ACP registry CI and older clients.
  return clientCapabilities._meta?.['terminal-auth'] === true;
}

/** Single global mode id, sufficient for v1. */
export const DEFAULT_MODE_ID = 'code';
export const DEFAULT_MAX_SESSIONS = 64;

/**
 * The mode a session opens in: `requested` while this server still offers it,
 * else the first offered mode. A persisted mode from an older build (`code`)
 * or a removed one must not be reported as `currentModeId` outside
 * `availableModes`.
 */
export function offeredModeId(
  modes: readonly SessionMode[],
  requested: string | undefined,
): string {
  if (requested !== undefined && modes.some((m) => m.id === requested)) return requested;
  return modes[0]?.id ?? DEFAULT_MODE_ID;
}

export const DEFAULT_MODES: readonly SessionMode[] = [
  {
    id: DEFAULT_MODE_ID,
    name: 'Code',
    description: 'Default agent mode for code-generation tasks.',
  },
];

/**
 * The config options a session opens with: the static list plus the host's
 * per-session ones. With `persisted` (a cold `session/load`), each option keeps
 * its saved selection when that value is still offered. Without a per-session
 * builder the persisted list is restored as saved, as before.
 */
export async function openSessionConfigOptions(
  ctx: {
    configOptions: readonly SessionConfigOption[];
    sessionConfigOptions?: ProtocolHandlerOptions['sessionConfigOptions'];
  },
  persisted?: readonly SessionConfigOption[] | undefined,
  strict = false,
): Promise<SessionConfigOption[]> {
  if (!ctx.sessionConfigOptions) return structuredClone([...(persisted ?? ctx.configOptions)]);
  let dynamic: readonly SessionConfigOption[] = [];
  try {
    dynamic = await ctx.sessionConfigOptions(persisted);
  } catch (error) {
    // A picker that cannot be built must not keep the session from opening.
    if (strict) throw error;
  }
  const fresh = structuredClone([...ctx.configOptions, ...dynamic]);
  for (const option of fresh) {
    const saved = persisted?.find((p) => p.id === option.id);
    if (!saved) continue;
    if (option.type === 'boolean') {
      if (typeof saved.currentValue === 'boolean') option.currentValue = saved.currentValue;
      continue;
    }
    if (
      typeof saved.currentValue === 'string' &&
      configOptionValues(option).some((v) => v.value === saved.currentValue)
    ) {
      option.currentValue = saved.currentValue;
    }
  }
  return fresh;
}

/**
 * Parse an optional client-provided `systemPrompt` (ACP v2 RFD).
 * Accepts a plain string (defaults to `append`), `{ text, mode? }`, or
 * `{ append }` / `{ override }`. Returns undefined for empty/invalid input.
 */
export function parseSystemPrompt(raw: unknown): SessionSystemPrompt | undefined {
  if (typeof raw === 'string') {
    const text = raw.trim();
    return text.length > 0 ? { mode: 'append', text } : undefined;
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined;
  const r = raw as Record<string, unknown>;
  if (typeof r.override === 'string' && r.override.trim().length > 0) {
    return { mode: 'override', text: r.override.trim() };
  }
  if (typeof r.append === 'string' && r.append.trim().length > 0) {
    return { mode: 'append', text: r.append.trim() };
  }
  if (typeof r.text === 'string' && r.text.trim().length > 0) {
    const mode = r.mode === 'override' ? 'override' : 'append';
    return { mode, text: r.text.trim() };
  }
  return undefined;
}

/**
 * Validate the `mcpServers` array a client sends with `session/new`,
 * `session/load` or `session/fork`.
 *
 * Malformed entries are dropped rather than rejecting the whole request: an
 * editor that ships one bad server config should still get a working session.
 * A dropped entry is reported through `onSkipped` so the caller can tell the
 * client instead of silently discarding what it asked for — silent discard is
 * exactly how this array came to be ignored in the first place.
 */
export function parseMcpServers(raw: unknown, onSkipped?: (reason: string) => void): McpServer[] {
  if (!Array.isArray(raw)) return [];
  const out: McpServer[] = [];
  for (const entry of raw) {
    if (typeof entry !== 'object' || entry === null) {
      onSkipped?.('entry is not an object');
      continue;
    }
    const e = entry as Record<string, unknown>;
    const name = typeof e.name === 'string' ? e.name.trim() : '';
    if (name === '' || /[\u0000-\u001f\u007f]/u.test(name)) {
      onSkipped?.('entry has no name');
      continue;
    }
    const type = typeof e.type === 'string' ? e.type : 'stdio';
    if (type === 'http' || type === 'sse') {
      if (typeof e.url !== 'string' || e.url === '') {
        onSkipped?.(`"${name}": ${type} server has no url`);
        continue;
      }
      const headers = parseNameValuePairs(e.headers);
      const url = e.url;
      // Written as two pushes rather than one with a `type` variable: the
      // discriminated union only narrows against a literal.
      out.push(
        type === 'http'
          ? { type: 'http', name, url, ...(headers ? { headers } : {}) }
          : { type: 'sse', name, url, ...(headers ? { headers } : {}) },
      );
      continue;
    }
    if (type !== 'stdio') {
      onSkipped?.(`"${name}": unknown transport "${type}"`);
      continue;
    }
    if (
      typeof e.command !== 'string' ||
      e.command === '' ||
      /[\u0000-\u001f\u007f]/u.test(e.command)
    ) {
      onSkipped?.(`"${name}": stdio server has no command`);
      continue;
    }
    // Filtering out a non-string arg would launch the server with an argv the
    // client never sent (`--port 5432` becoming a bare `--port`): report the
    // entry instead, like every other malformed one.
    if (
      e.args !== undefined &&
      e.args !== null &&
      (!Array.isArray(e.args) || e.args.some((a) => typeof a !== 'string'))
    ) {
      onSkipped?.(`"${name}": args must be an array of strings`);
      continue;
    }
    const args = Array.isArray(e.args) ? (e.args as string[]) : undefined;
    const env = parseNameValuePairs(e.env);
    // ACP 1.14 rejects duplicate env names: which value wins is undefined, so
    // the server would start with an environment nobody chose.
    const duplicate = env?.find((v, i) => env.findIndex((w) => w.name === v.name) !== i);
    if (duplicate) {
      onSkipped?.(`"${name}": env name "${duplicate.name}" is given more than once`);
      continue;
    }
    out.push({
      name,
      command: e.command,
      ...(args && args.length > 0 ? { args } : {}),
      ...(env ? { env } : {}),
    });
  }
  return out;
}

/**
 * ACP passes env vars and headers as `{name, value}[]`, not as an object.
 * The wire shape is kept as-is here — converting to a record is the
 * consumer's job — so this only drops entries that are not two strings.
 * Returns undefined when there is nothing usable so callers can spread
 * conditionally under `exactOptionalPropertyTypes`.
 */
function parseNameValuePairs(raw: unknown): Array<{ name: string; value: string }> | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: Array<{ name: string; value: string }> = [];
  for (const pair of raw) {
    if (typeof pair !== 'object' || pair === null) continue;
    const p = pair as Record<string, unknown>;
    if (typeof p.name === 'string' && p.name !== '' && typeof p.value === 'string') {
      out.push({ name: p.name, value: p.value });
    }
  }
  return out.length > 0 ? out : undefined;
}

export async function resolveSessionCwd(requested: string): Promise<string | null> {
  if (!path.isAbsolute(requested)) return null;
  const resolved = path.resolve(requested);
  try {
    const stat = await fsp.stat(resolved);
    return stat.isDirectory() ? resolved : null;
  } catch {
    return null;
  }
}

export function errorToJsonRpc(err: unknown): { code: number; message: string; data?: unknown } {
  if (err && typeof err === 'object') {
    const e = err as { code?: unknown; message?: unknown; data?: unknown };
    if (
      typeof e.code === 'number' &&
      Number.isSafeInteger(e.code) &&
      typeof e.message === 'string'
    ) {
      const result: { code: number; message: string; data?: unknown } = {
        code: e.code,
        message: e.message,
      };
      if (e.data !== undefined) result.data = e.data;
      return result;
    }
  }
  const message = err instanceof Error ? err.message : String(err);
  return { code: -32603, message };
}

export function createRunTurnApi(
  sessionId: string,
  clientCapabilities: ClientCapabilities,
  request: (
    method: string,
    params: unknown,
    signal?: AbortSignal,
    timeoutMs?: number,
  ) => Promise<unknown>,
  sendSessionUpdate?: RunTurnApi['sendSessionUpdate'],
  currentModeId?: () => string | undefined,
): RunTurnApi {
  return {
    clientCapabilities,
    ...(clientCapabilities.elicitation?.form &&
    typeof clientCapabilities.elicitation.form === 'object' &&
    !Array.isArray(clientCapabilities.elicitation.form)
      ? {
          requestForm: (
            params: { message: string; requestedSchema: Record<string, unknown> },
            signal: AbortSignal,
          ) => request('elicitation/create', { sessionId, mode: 'form', ...params }, signal),
        }
      : {}),
    ...(currentModeId ? { currentModeId } : {}),
    requestPermission: async (req) => {
      const res = await request('session/request_permission', {
        sessionId,
        toolCall: req.toolCall,
        options: req.options,
      });
      const outcome = (res as { outcome?: RequestPermissionOutcome } | undefined)?.outcome;
      return outcome ?? { outcome: 'cancelled' };
    },
    readTextFile: async (params) => {
      const res = await request('fs/read_text_file', { sessionId, ...params });
      return String((res as { content?: unknown })?.content ?? '');
    },
    writeTextFile: async (params) => {
      await request('fs/write_text_file', { sessionId, ...params });
    },
    runTerminal: async ({ command, args, cwd }) => {
      const created = (await request('terminal/create', {
        sessionId,
        command,
        ...(args ? { args } : {}),
        ...(cwd ? { cwd } : {}),
      })) as { terminalId?: string };
      const terminalId = created?.terminalId;
      if (!terminalId) return { output: '', exitCode: null };
      try {
        // The client keeps the command alive for its own budget (5 minutes by
        // default), so the wait must outlast it rather than the 60 s default.
        const exit = (await request(
          'terminal/wait_for_exit',
          { sessionId, terminalId },
          undefined,
          TERMINAL_WAIT_TIMEOUT_MS,
        )) as {
          exitCode?: number | null;
        };
        const out = (await request('terminal/output', { sessionId, terminalId })) as {
          output?: unknown;
        };
        return {
          output: String(out?.output ?? ''),
          exitCode: typeof exit?.exitCode === 'number' ? exit.exitCode : null,
        };
      } finally {
        try {
          await request('terminal/release', { sessionId, terminalId });
        } catch {
          // best-effort release
        }
      }
    },
    ...(sendSessionUpdate ? { sendSessionUpdate } : {}),
  };
}

export function buildInitializeResult(
  agentName: string,
  agentVersion: string,
  clientCapabilities: ClientCapabilities = {},
  logout = false,
) {
  // Modes and config options are per-session; they travel in the session
  // responses, and InitializeResponse has no field for them.
  return {
    protocolVersion: ACP_PROTOCOL_VERSION,
    agentCapabilities: {
      ...(logout ? { auth: { logout: {} } } : {}),
      loadSession: true,
      promptCapabilities: {
        image: true,
        audio: false,
        embeddedContext: true,
      },
      // All three ACP transports are supported. stdio is mandatory per spec
      // and cannot be declined; http and sse are declared here because the
      // agent now actually connects them (see `parseMcpServers` above and the
      // per-session MCP registry in `buildAcpServerAgentFactory`). Before that
      // wiring existed the array was destructured and thrown away at every
      // entry point, so a client got a successful `session/new` and no tools —
      // flip these back to false if that connection path is ever removed.
      mcpCapabilities: {
        http: true,
        sse: true,
      },
      sessionCapabilities: {
        close: {},
        list: {},
        delete: {},
        resume: {},
        fork: {},
      },
    },
    agentInfo: {
      name: agentName,
      title: 'WrongStack',
      version: agentVersion,
    },
    authMethods: supportsTerminalAuth(clientCapabilities)
      ? [TERMINAL_AUTH_METHOD, CONFIG_AUTH_METHOD]
      : [CONFIG_AUTH_METHOD],
  };
}
