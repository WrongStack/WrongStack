import { MCP_CONSTANTS, type MCPRegistry } from '@wrongstack/mcp';
import { isLaunchedByAgora } from './host-protocol.js';

export type AgoraCursorValue = string | number;
const maxWaitMs = 30 * 60 * 1000;
const minWaitSeconds = 5;
type Registry = Pick<
  MCPRegistry,
  'describe' | 'describeTools' | 'ensureConnected' | 'getHostToolPolicy'
>;

/**
 * The mesh server, only when the user chose it: a server named `agora-mesh`,
 * the one `AGORA_MESH_SERVER` pins, or `agora` when Agora launched this process.
 * A server is never adopted because its tool names look like a mesh: the
 * integration calls it unprompted and feeds its inbox text to the agent, so a
 * server configured for something else must not be picked up by its catalog.
 */
export function detectAgora(
  registry: Pick<Registry, 'describe'>,
  env: NodeJS.ProcessEnv = process.env,
  launchedByAgora: boolean = isLaunchedByAgora(),
) {
  const servers = registry.describe().filter((server) => server.enabled);
  const pinned = env.AGORA_MESH_SERVER;
  if (pinned) return servers.find((server) => server.name === pinned)?.name ?? pinned;
  if (servers.some((server) => server.name === 'agora-mesh')) return 'agora-mesh';
  if (!launchedByAgora) return undefined;
  return servers.find((server) => server.name === 'agora')?.name ?? 'agora-mesh';
}

interface InboxMessage {
  id: AgoraCursorValue;
  sender?: Record<string, unknown> | undefined;
  text?: string | undefined;
}

interface Options {
  serverName: string;
  cursor: {
    get(): AgoraCursorValue | undefined;
    set(cursor: AgoraCursorValue): Promise<void>;
  };
  onMessage(message: InboxMessage): void;
  leaderId?(): string | undefined;
  waitTimeoutMs?: number;
  /** Whether Agora launched this process; defaults to the captured host (host-protocol.ts). */
  launchedByAgora?: boolean;
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value))
    : undefined;
}

function payload(value: unknown): unknown {
  if (!Array.isArray(value)) return value;
  const text = value.map(record).find((item) => item?.type === 'text')?.text;
  if (typeof text !== 'string') return value;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/** One inbox message as the mesh tools return it, with the field spellings Agora uses. */
export interface InboxEntry {
  item: Record<string, unknown>;
  id: AgoraCursorValue;
  sender: Record<string, unknown> | undefined;
  /** The sender's agent id, when the message names one. */
  to: unknown;
  text: unknown;
  kind: unknown;
}

/** The messages in an `inbox` / `inbox_wait` result (array, `messages`, or one `message`). */
export function inboxEntries(raw: unknown): InboxEntry[] {
  const envelope = record(raw);
  const entries: unknown[] = Array.isArray(raw)
    ? raw
    : Array.isArray(envelope?.messages)
      ? envelope.messages
      : [envelope?.message ?? raw];
  const out: InboxEntry[] = [];
  for (const entry of entries) {
    const item = record(entry);
    if (!item) continue;
    const id = item.message_id ?? item.id;
    if ((typeof id !== 'string' || !id) && (typeof id !== 'number' || !Number.isSafeInteger(id)))
      continue;
    const senderId = item.sender_id ?? item.from_agent_id ?? item.from ?? item.sender;
    const sender =
      record(item.sender) ??
      record(item.from) ??
      (typeof senderId === 'string' ? { id: senderId } : undefined);
    out.push({
      item,
      id,
      sender,
      to: sender?.id ?? sender?.agent_id,
      text: item.body ?? item.text ?? item.message,
      kind: item.kind ?? item.type,
    });
  }
  return out;
}

/**
 * The JSON inside a mesh tool's rendered result, as `tool.executed` carries
 * it: the text content, optionally followed by a "Structured result" block.
 */
export function parseMeshToolOutput(output: string): unknown {
  const attempt = (text: string | undefined): unknown => {
    if (!text?.trim()) return undefined;
    try {
      return JSON.parse(text);
    } catch {
      return undefined;
    }
  };
  const marker = '\n\nStructured result:\n';
  const at = output.indexOf(marker);
  return at === -1
    ? attempt(output)
    : (attempt(output.slice(0, at)) ?? attempt(output.slice(at + marker.length)));
}

/** The run's own mesh id from `workspace_status`: the agent row marked `you: true`. */
export function workspaceSelfId(raw: unknown): string | undefined {
  const value = record(raw);
  const agents = value?.agents;
  if (!Array.isArray(agents)) return undefined;
  const self = agents.map((agent) => record(agent)).find((agent) => agent?.you === true);
  const id = self?.id ?? self?.agent_id;
  if (typeof id !== 'string') return undefined;
  const trimmed = id.trim();
  return /^[A-Za-z0-9._:/-]{1,128}$/.test(trimmed) ? trimmed : undefined;
}

/**
 * The leader's mesh address in a `team_status` answer:
 * `{ leader: { node, agent, bound } }`. Only a role bound to the agent's
 * current run counts, since an agent id can be reused. An agent on another
 * machine is addressed as `node/agent`, the way its messages name it.
 */
function boundLeaderOf(leader: unknown, machine: unknown): string | undefined {
  const row = record(leader);
  if (row?.bound !== true) return undefined;
  const { node, agent } = row;
  if (typeof node !== 'string' || !node || typeof agent !== 'string' || !agent) return undefined;
  const id = node === machine ? agent : `${node}/${agent}`;
  return /^[A-Za-z0-9._:/-]{1,128}$/.test(id) ? id : undefined;
}

function leadOf(raw: unknown, machine?: unknown): string | undefined {
  const value = record(raw);
  if (value && 'leader' in value) return boundLeaderOf(value.leader, machine);
  const rows = value?.members ?? value?.agents;
  if (!Array.isArray(rows)) return undefined;
  const leads = rows.map(record).filter((row) => row?.role === 'lead');
  if (!leads.length) return undefined;
  const lead = leads[0];
  const id = lead?.agent_id ?? lead?.id;
  if (
    leads.length !== 1 ||
    lead?.you === true ||
    typeof id !== 'string' ||
    !/^[A-Za-z0-9._:/-]{1,128}$/.test(id)
  )
    throw new Error('Unconfirmed Agora leader');
  return id;
}

export class AgoraMesh {
  leaderId: string | undefined;
  private lastClient: Awaited<ReturnType<Registry['ensureConnected']>> | undefined;
  private draining = false;

  beginClose(): void {
    this.draining = true;
  }
  private consumeTail = Promise.resolve();
  private readonly waitMs: number;

  constructor(
    private readonly registry: Registry,
    private readonly options: Options,
  ) {
    const rawWait =
      typeof options.waitTimeoutMs === 'number' && Number.isFinite(options.waitTimeoutMs)
        ? options.waitTimeoutMs
        : maxWaitMs;
    this.waitMs = Math.max(1, Math.min(rawWait, maxWaitMs));
  }

  /**
   * The registry stops retrying a server that stayed away, such as during an
   * Agora node update, and drops its tools. Try again in the background at a
   * turn's start and, less and less often, while idle. Only `failed`: a server
   * the user stopped stays stopped. Returns whether a new attempt was started.
   */
  reviveIfFailed(): boolean {
    const { serverName } = this.options;
    if (this.draining) return false;
    const server = this.registry.describe().find((entry) => entry.name === serverName);
    if (!server?.enabled || server.state !== 'failed') return false;
    void this.registry.ensureConnected(serverName).catch(() => {});
    return true;
  }

  /**
   * `readInbox: false` under Agora host mode: an inbox read marks the mail
   * read on the node, which would leave the wake channel nothing to report.
   */
  async start(
    signal: AbortSignal,
    { readInbox = true }: { readInbox?: boolean } = {},
  ): Promise<{ phase: 'ready'; workspace: unknown }> {
    const workspace = await this.call('workspace_status', {}, signal);
    // Standalone Agora nodes do not always offer team_status. Check the
    // connected catalog after workspace_status has ensured discovery.
    const team = this.hasTool('team_status')
      ? await this.call('team_status', {}, signal)
      : undefined;
    try {
      const id = this.hasTool('team_status')
        ? leadOf(team, record(workspace)?.machine)
        : leadOf(workspace);
      this.leaderId = id !== workspaceSelfId(workspace) ? id : undefined;
    } catch {
      this.leaderId = undefined;
    }
    if (readInbox) await this.readInbox(signal);
    return { phase: 'ready', workspace };
  }

  async readInbox(signal: AbortSignal): Promise<void> {
    await this.poll('inbox', {}, signal);
  }

  async wait(signal: AbortSignal): Promise<void> {
    const configured = this.registry.getHostToolPolicy(this.options.serverName)?.requestTimeoutMs;
    const requestMs = configured && configured > 0 ? configured : MCP_CONSTANTS.REQUEST_TIMEOUT_MS;
    // Leave room for the empty response to cross the transport before the
    // client timer fires. Agora clamps values below five seconds anyway.
    const seconds = Math.floor(Math.min(this.waitMs, requestMs - 1_000) / 1_000);
    await this.poll('inbox_wait', { timeout_s: Math.max(minWaitSeconds, seconds) }, signal);
  }

  private hasTool(name: string): boolean {
    return (
      this.registry.describeTools(this.options.serverName)?.some((tool) => tool.name === name) ??
      false
    );
  }

  async call(name: string, args: Record<string, unknown>, signal: AbortSignal): Promise<unknown> {
    signal.throwIfAborted();
    const { serverName } = this.options;
    const policy = this.registry.getHostToolPolicy(serverName);
    if (!policy || policy.permission === 'deny') {
      throw new Error('Agora mesh is not configured or is denied.');
    }
    // The host polls and messages the mesh without a prompt, so it needs the
    // same consent an unprompted MCP call does: `auto`. An unset permission is
    // `confirm` for every other MCP tool; it is accepted here only when Agora
    // itself launched this process, since the control plane supplied the
    // server. Provenance is the host check in host-protocol.ts, not any
    // `AGORA_*` variable: the user sets `AGORA_MESH_SERVER` themselves to
    // pin a server. An explicit
    // `confirm` is never driven around.
    const launchedByAgora = this.options.launchedByAgora ?? isLaunchedByAgora();
    const permitted =
      policy.permission === 'auto' || (policy.permission === undefined && launchedByAgora);
    if (!permitted) {
      throw new Error(
        'Agora mesh calls run unprompted, so the server needs permission auto; with confirm (the default) they would bypass confirmation.',
      );
    }
    // Never demand-wake a disconnected bridge to release a lease during shutdown.
    const client = this.draining
      ? this.lastClient
      : await this.registry.ensureConnected(serverName);
    if (!client || (this.draining && name !== 'lease_release'))
      throw new Error('Agora session closed');
    this.lastClient = client;
    signal.throwIfAborted();
    if (!this.hasTool(name)) {
      throw new Error(`Agora mesh tool ${name} is unavailable or filtered by configuration.`);
    }
    const result = await client.callTool(name, args, { signal, tasks: false });
    if (result.isError) throw new Error(`Agora tool ${name} failed.`);
    const value = result.structuredContent ?? payload(result.content);
    if (record(value)?.ok === false || record(value)?.success === false) {
      throw new Error(`Agora tool ${name} did not confirm success.`);
    }
    return value;
  }

  private async poll(
    name: string,
    args: Record<string, unknown>,
    signal: AbortSignal,
  ): Promise<void> {
    const since = this.options.cursor.get();
    const raw = await this.call(name, since === undefined ? args : { ...args, since }, signal);
    const current = this.consumeTail.then(async () => {
      signal.throwIfAborted();
      // A newer read may have handled these messages while the wait was in flight.
      if (since !== this.options.cursor.get()) return;
      const seen = new Set([since]);
      for (const { item, id, sender, to, text, kind } of inboxEntries(raw)) {
        signal.throwIfAborted();
        if (seen.has(id)) continue;
        const leader = this.options.leaderId?.() ?? this.leaderId;
        // Agora also delivers presence and channel posts. A reply is already
        // part of a conversation; don't turn acknowledgements into an echo loop.
        const direct =
          kind !== 'presence' &&
          !item.channel &&
          !(typeof text === 'string' && /^\[#[^\]]+\] /.test(text)) &&
          (item.direct === true ||
            item.actionable === true ||
            item.requires_action === true ||
            ['ask', 'direct', 'dm', 'assignment', 'assign', 'handoff'].some(
              (type) => type === kind,
            ) ||
            (kind === 'message' && to === leader && !item.reply_to));
        if (direct && typeof to === 'string') {
          await this.call(
            'send_message',
            {
              to,
              body: 'Received. I will follow up with verified status.',
              ...(typeof id === 'string' ? { reply_to: id } : {}),
            },
            signal,
          );
        }
        // An acknowledgement may finish after a transcript switch.
        signal.throwIfAborted();
        this.options.onMessage({ id, sender, text: typeof text === 'string' ? text : undefined });
        // Never use an opaque server cursor, an empty timeout, or our outbound ack ID.
        await this.options.cursor.set(id);
        seen.add(id);
      }
    });
    this.consumeTail = current.catch(() => {});
    await current;
  }
}
