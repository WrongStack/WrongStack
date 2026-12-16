import type { HqMailboxEventAction } from '@wrongstack/contracts/types/hq-mailbox-publisher';
import type { MailboxMessageType } from '@wrongstack/contracts/types/mailbox';

/**
 * The HQ dashboard's view of a mailbox message type.
 *
 * Derived from the canonical `MailboxMessageType` union in `@wrongstack/contracts`
 * instead of restating it: a hand-maintained copy here silently diverged the
 * moment the union grew, and the HQ summary then refused to describe messages
 * the mailbox could actually hold.
 */
export type HqMailboxMessageType = MailboxMessageType;

export type HqMailboxPriority = 'low' | 'normal' | 'high';
export type HqMailboxAudience = 'all' | 'leaders';

export type HqMailboxAgentStatus =
  | 'idle'
  | 'running'
  | 'streaming'
  | 'waiting_user'
  | 'error'
  | 'offline';

/** Delivery scope derived from the recipient address. */
export type HqMailboxMessageScope = 'project' | 'session' | 'agent';

export interface HqMailboxMessageSummary {
  mailId: string; // unique UUID per message record, used for deduplication
  messageId: string;
  from: string;
  to: string;
  /** Delivery scope inferred from `to` for UI labeling. */
  scope: HqMailboxMessageScope;
  /** Session id from `to` when `scope === 'session'`. */
  recipientSessionId?: string;
  type: HqMailboxMessageType;
  audience?: HqMailboxAudience;
  subject: string;
  priority: HqMailboxPriority;
  timestamp: string;
  replyTo?: string;
  senderSessionId?: string;
  completed: boolean;
  /** Explicit false distinguishes restore from legacy publishers. */
  deleted?: boolean;
  completedBy?: string;
  completedAt?: string;
  unreadCount?: number;
  readCount?: number;
  hasBody: boolean;
  bodyPreview?: string;
  outcomePreview?: string;
  task?: {
    taskId?: string;
    agentRole?: string;
    agentName?: string;
    status?: 'pending' | 'in_progress' | 'completed' | 'failed';
  };
}

export interface HqMailboxAgentSummary {
  agentId: string;
  name: string;
  role?: string;
  sessionId: string;
  status: HqMailboxAgentStatus;
  currentTool?: string;
  currentTask?: string;
  iterations: number;
  toolCalls: number;
  lastActivityAt: string;
  lastSeenAt: string;
  online: boolean;
  source?: 'cli' | 'webui' | 'mcp' | 'acp' | 'http';
}

export interface HqMailboxSnapshotPayload {
  /** Owner message/receipt watermark, not the publisher envelope sequence. */
  revision?: number;
  machineId?: string;
  observedAt?: string;
  mailboxId: string;
  scope: 'project' | 'global';
  messages: readonly HqMailboxMessageSummary[];
  agents: readonly HqMailboxAgentSummary[];
  totals: {
    messages: number;
    unread: number;
    incomplete: number;
    highPriority: number;
    onlineAgents: number;
  };
}

export interface HqMailboxEventPayload {
  revision?: number;
  machineId?: string;
  mailboxId: string;
  action: HqMailboxEventAction;
  message?: HqMailboxMessageSummary;
  agent?: HqMailboxAgentSummary;
  summary?: string;
}

export interface HqMailboxSummary {
  revision?: number;
  machineId?: string;
  mailboxId: string;
  projectId: string;
  scope: 'project' | 'global';
  messageCount: number;
  unreadCount: number;
  incompleteCount: number;
  highPriorityCount: number;
  onlineAgentCount: number;
  lastActivityAt: string;
}
