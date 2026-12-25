export const SURFACE_PROTOCOL_VERSION = 1 as const;
export const SURFACE_PROTOCOL_MIN_VERSION = 1 as const;

export const SURFACE_PROTOCOL_CAPABILITIES = [
  'protocol.directional-decoder',
  'protocol.recursive-key-safety',
  'chronicle.query',
  'chronicle.facet',
  'chronicle.facets',
  'chronicle.graph',
  'chronicle.metrics',
  'chronicle.status',
  'connections.health',
  /** Bounded topic-shift advice plus same-session provider-context boundaries. */
  'context.topic-boundary',
  /** Interview resume/discard + lastAgentText/lastRunId continuity. */
  'sdd.interview.continuity',
  /** Launch multi-agent runs from a graph id or resolved spec id. */
  'sdd.run.from_graph',
  /** `sdd.board.accept_task` / `send_back_task`: a person answers a task in review. */
  'sdd.board.review',
  /** Host-owned prompt queue per session: queue.add/remove/clear/get, queue.state/drained. */
  'session.prompt-queue',
  /** `queue.add` with `front: true` places the prompt ahead of the queued ones (steer). */
  'session.prompt-queue-front',
  /** A repeated `queue.add.requestId` queues nothing more and is answered with the current list. */
  'session.prompt-queue-dedupe',
  /** Direct user submissions receive a correlated acknowledgement after claiming their turn. */
  'session.user-ack',
  /**
   * A repeated `user_message.requestId` starts no second turn: it is acknowledged again with
   * `repeated: true`. A client may resend after a reconnect to the same `eventEpoch`.
   */
  'session.user-dedupe',
  /** Human instructions consumed at the next tool/model boundary, never peer FYI mail. */
  'session.user-btw',
  /** `prefs.update` accepts `expectedSubagentModelPlan` and refuses when the plan changed. */
  'session.subagent-plan-expected',
  /** `files.move_many` / `files.delete_many`: multi-item moves and deletions, all or nothing. */
  'files.batch',
  /** `files.copy_many`: multi-item copies of files and folders, all or nothing. */
  'files.batch-copy',
  /**
   * `mcp.list` shows header names with masked values, and `mcp.update` keeps a stored env or
   * header value sent back as the mask. Older engines would store the mask literally.
   */
  'mcp.masked-headers',
  /** `composer.warm`: the user is typing; open the provider connection ahead of the send. */
  'session.provider-warm',
  /**
   * Session frames carry a per-session `seq`; `session.subscribe` may send `cursors` +
   * `eventEpoch` and is answered with the missed frames and `session.frames_resumed`.
   */
  'session.frame-resume',
  /**
   * `command.list` / `command.run`: the slash commands the engine itself runs (the TUI's
   * commands that need no terminal), answered by `command.catalog` and `command.result`.
   */
  'command.bridge',
] as const;

export type SurfaceProtocolCapability = (typeof SURFACE_PROTOCOL_CAPABILITIES)[number];

/**
 * Advertised in `session.start.protocolCapabilities` (beside the negotiated surface
 * capabilities) only by a host that DRIVES eternal / eternal-parallel autonomy: one that runs
 * the eternal engine's iterations when a conversation switches to those modes. Choosing them
 * on any other host only stores the preference, so a client offers them only when this is
 * present. The CLI's REPL and TUI main loops drive the eternal loop, and both WebUI hosts
 * (the standalone engine behind the desktop and `wstack webui`, and the CLI-hosted
 * `wstack --webui`) drive it through their conversation path and advertise this.
 */
export const HOST_CAPABILITY_ETERNAL_AUTONOMY = 'autonomy.eternal-loop' as const;

export interface ProtocolAdvertisement {
  protocolVersion?: number | undefined;
  protocolCapabilities?: readonly string[] | undefined;
}

export interface ProtocolNegotiation {
  compatible: boolean;
  legacyPeer: boolean;
  version: number;
  capabilities: SurfaceProtocolCapability[];
}

export function protocolAdvertisement(): {
  protocolVersion: typeof SURFACE_PROTOCOL_VERSION;
  protocolCapabilities: SurfaceProtocolCapability[];
} {
  return {
    protocolVersion: SURFACE_PROTOCOL_VERSION,
    protocolCapabilities: [...SURFACE_PROTOCOL_CAPABILITIES],
  };
}

export function negotiateProtocol(peer: ProtocolAdvertisement): ProtocolNegotiation {
  const peerVersion = peer.protocolVersion;
  const legacyPeer = peerVersion === undefined;
  const compatible =
    legacyPeer ||
    (typeof peerVersion === 'number' &&
      Number.isInteger(peerVersion) &&
      peerVersion >= SURFACE_PROTOCOL_MIN_VERSION);
  if (!compatible) {
    return {
      compatible: false,
      legacyPeer: false,
      version: SURFACE_PROTOCOL_VERSION,
      capabilities: [],
    };
  }
  const version = legacyPeer
    ? SURFACE_PROTOCOL_VERSION
    : Math.min(peerVersion, SURFACE_PROTOCOL_VERSION);
  const advertised = new Set(
    Array.isArray(peer.protocolCapabilities) ? peer.protocolCapabilities : [],
  );
  return {
    compatible,
    legacyPeer,
    version,
    capabilities: SURFACE_PROTOCOL_CAPABILITIES.filter((item) => advertised.has(item)),
  };
}
