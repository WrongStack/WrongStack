import type { Logger } from '@wrongstack/contracts/types/logger';
import type {
  HqClientCapability,
  HqClientIdentity,
  HqEventType,
  HqHostHealth,
  HqKanbanSnapshotPayload,
  HqProjectIdentity,
  HqQueuedCommand,
  HqRedactionPolicy,
  HqSageSnapshotPayload,
} from './protocol.js';

export interface HqSocketLike {
  readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  addEventListener?(
    type: 'open' | 'close' | 'error' | 'message',
    listener: (event: unknown) => void,
  ): void;
  removeEventListener?(
    type: 'open' | 'close' | 'error' | 'message',
    listener: (event: unknown) => void,
  ): void;
  on?(type: 'open' | 'close' | 'error' | 'message', listener: (event: unknown) => void): void;
  off?(type: 'open' | 'close' | 'error' | 'message', listener: (event: unknown) => void): void;
}

export type HqSocketFactory = (url: string, init: { token?: string }) => HqSocketLike;

export interface HqPublisherCommandResult {
  acpConfig?: import('@wrongstack/contracts/types/acp-runtime').AcpRuntimeOptionsResult;
  commandId: string;
  status: 'accepted' | 'completed' | 'failed' | 'rejected';
  message?: string;
}

export type HqPublisherCommandHandler = (
  command: HqQueuedCommand,
) => void | HqPublisherCommandResult | Promise<void | HqPublisherCommandResult>;

export interface HqPublisherOptions {
  url: string;
  token?: string;
  client: HqClientIdentity;
  project: HqProjectIdentity;
  capabilities?: readonly HqClientCapability[];
  /** Announce that this client opens sessions on HQ's `start-session` (hello `startsSessions`). */
  startsSessions?: boolean;
  acpSettings?: boolean;
  /** Target-advertised built-in roles, never an authorization grant. */
  spawnRoles?: readonly string[];
  socketFactory?: HqSocketFactory;
  now?: () => string;
  idFactory?: () => string;
  reconnect?: boolean;
  reconnectBaseMs?: number;
  reconnectMaxMs?: number;
  connectWarnAfterFailures?: number;
  connectWarnCooldownMs?: number;
  maxQueuedMessages?: number;
  maxQueuedBytes?: number;
  redactionPolicy?: Partial<HqRedactionPolicy>;
  commandPollIntervalMs?: number;
  commandPollLimit?: number;
  onCommand?: HqPublisherCommandHandler;
  onKanbanSnapshot?: (snapshot: HqKanbanSnapshotPayload) => void | Promise<void>;
  onSageSnapshot?: (snapshot: HqSageSnapshotPayload) => void | Promise<void>;
  resolveEndpoint?: () => { url: string; token?: string | undefined } | undefined;
  discoveryPollMs?: number;
  heartbeatIntervalMs?: number;
  /**
   * Host-health sampler for each heartbeat. Defaults to the real one
   * (`collectHqHostHealth` on the project root); `false` sends none.
   */
  hostHealth?: false | (() => Promise<HqHostHealth | undefined>);
  warn?: (message: string) => void;
  logger?: Logger | undefined;
}

export interface HqPublishEventOptions {
  type: HqEventType | (string & {});
  payload: unknown;
  sessionId?: string;
  runId?: string;
  /** Groups several envelopes into one logical activity (see HqEventEnvelope). */
  correlationId?: string;
  timestamp?: string;
  maxSummaryLength?: number;
}
