/**
 * Shared constants for the MCP package.
 *
 * Centralizing these values means:
 * - Protocol version and client identity are updated in one place
 * - Reconnect parameters can be overridden via config in the future
 * - No scattered magic values across multiple files
 */
/**
 * Handshake-based protocol revisions, newest first. The modern per-request
 * revision is implemented separately in modern-protocol.ts and must never be
 * selected by an initialize handshake.
 *
 * Deliberately conservative: a revision belongs here only once its wire
 * requirements are met, because the version we send in `initialize` is a
 * promise about what the peer may then use.
 *
 * Optional features remain capability gated. Streamable HTTP, protocol
 * headers, resource indicators, structured output and elicitation are
 * supported independently of the separate server/discover request path.
 */
export const SUPPORTED_PROTOCOL_VERSIONS: readonly string[] = Object.freeze([
  '2025-11-25',
  '2025-06-18',
  '2025-03-26',
  '2024-11-05',
]);

/**
 * Pick the version to answer an `initialize` with.
 *
 * The spec's rule: echo what the peer asked for when it is supported,
 * otherwise reply with our own latest and let the peer decide whether it can
 * continue. Before this existed the server ignored the request entirely and
 * always answered `2024-11-05`, so a peer that asked for a newer revision was
 * told it had been granted nothing of the sort — silently, with no way to see
 * the mismatch.
 */
export function negotiateProtocolVersion(requested: unknown): string {
  if (typeof requested === 'string' && SUPPORTED_PROTOCOL_VERSIONS.includes(requested)) {
    return requested;
  }
  return MCP_CONSTANTS.PROTOCOL_VERSION;
}

/**
 * Decide which revision to speak *after* a server has answered `initialize`.
 *
 * The mirror image of {@link negotiateProtocolVersion}, and the client-side
 * half of the same handshake rule. A server that cannot honour the revision we
 * asked for replies with its own latest — which is a statement about the
 * server, not a grant. Adopting it verbatim (what every transport used to do:
 * `this.protocolVersion = serverMetadata.protocolVersion`) silently moved us
 * onto a revision whose semantics we do not implement, and the value was then
 * echoed back in the `MCP-Protocol-Version` header, so we told the server we
 * spoke a protocol we were not speaking.
 *
 * The revision we claim is ours to keep, never the server's to assign. The
 * version the server reported stays in `getServerMetadata()` for diagnostics;
 * it does not drive our requests, and we do not speak it.
 *
 * On an unsupported revision this THROWS. `2024-11-05` lifecycle is explicit:
 * "If the client does not support the version in the server's response, it
 * SHOULD disconnect." Every transport already unwinds on a connect throw —
 * `abort()`s its controller and marks `failed`, and `MCPClient.connect` runs
 * `close()` before rethrowing, which for stdio terminates the child process.
 * So throwing here IS the disconnect, and the reason is recorded first as a
 * structured warn line because the generic connect-failure log that follows
 * would otherwise bury it.
 */
export function assertSupportedServerProtocolVersion(serverName: string, reported: string): string {
  if (SUPPORTED_PROTOCOL_VERSIONS.includes(reported)) return reported;
  const message =
    `MCP server "${serverName}" answered \`initialize\` with protocol revision ` +
    `"${reported}", which this client does not implement (supported: ` +
    `${SUPPORTED_PROTOCOL_VERSIONS.join(', ')}); disconnecting`;
  console.warn(
    JSON.stringify({
      level: 'warn',
      event: 'mcp.protocol_version_mismatch',
      server: serverName,
      reported,
      supported: [...SUPPORTED_PROTOCOL_VERSIONS],
      message,
      timestamp: new Date().toISOString(),
    }),
  );
  throw new MCPUnsupportedProtocolVersionError(serverName, reported, message);
}

/**
 * A refused `initialize` revision, as a type rather than a message pattern.
 *
 * The refusal is deterministic — the same server will answer the same way on
 * every retry — so the registry's connect loop treats it as terminal instead
 * of spending its remaining attempts (and every later demand-wake) on a
 * handshake that can never succeed. Match on this class, never on the text.
 */
export class MCPUnsupportedProtocolVersionError extends Error {
  override readonly name = 'MCPUnsupportedProtocolVersionError';
  constructor(
    readonly serverName: string,
    readonly reported: string,
    message: string,
  ) {
    super(message);
  }
}

export const MCP_CONSTANTS = Object.freeze({
  /** MCP protocol version advertised during handshake: the newest we implement. */
  PROTOCOL_VERSION: SUPPORTED_PROTOCOL_VERSIONS[0] as string,

  /** Identity announced to MCP servers during `initialize`. */
  CLIENT_INFO: Object.freeze({
    name: 'wrongstack',
    version: '0.1.10',
  }),

  /** Reconnection behaviour when a transport disconnects. */
  RECONNECT: Object.freeze({
    /** Max full reconnect cycles before the slot is marked `failed`. */
    MAX_CYCLES: 5,
    /** Base delay between cycles (exponential backoff applied on top). */
    BASE_DELAY_MS: 1000,
    /** Jitter factor applied to the backoff (0 = no jitter, 1 = full). */
    JITTER_FACTOR: 0.2,
    /** Max connection attempts within a single cycle. */
    MAX_ATTEMPTS: 3,
    /** Base multiplier for the exponential backoff formula (`delay = BASE * multiplier^attempt`). */
    BACKOFF_MULTIPLIER: 2,
  }),

  /** Timing for graceful / forced disconnect. */
  DISCONNECT: Object.freeze({
    /** Ms to wait for in-flight requests to complete before force-closing. */
    GRACEFUL_MS: 800,
    /** Ms after which the force disconnect is triggered. */
    FORCE_TIMEOUT_MS: 1200,
  }),

  /** Lazy-connect idle lifecycle. */
  IDLE: Object.freeze({
    /** Default ms a lazy server stays connected with no tool calls before auto-sleep. */
    DEFAULT_TIMEOUT_MS: 300_000,
    /** How often the idle sweep runs (kept well below the timeout). */
    SWEEP_INTERVAL_MS: 30_000,
  }),

  /**
   * Default per-request timeout for JSON-RPC requests, used when a server
   * config sets no `requestTimeoutMs`.
   *
   * This is the single source for the three fallbacks that each spelled the
   * same number out inline (the HTTP request-timeout signal, the HTTP
   * transport's per-request default, and `MCPClient.request`).
   */
  REQUEST_TIMEOUT_MS: 60_000,

  /** Max buffer size for the SSE reader. */
  SSE_READER_MAX_BUFFER: 256 * 1024,

  /** Max characters logged from a request body. */
  REQUEST_LOG_CAP: 1024,
} as const);
