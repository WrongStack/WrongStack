import type { LoomRunStatus } from '@wrongstack/webui-protocol';

export type LoomChatStatus = LoomRunStatus | 'starting' | 'start-failed';

export interface LoomChatRun {
  runId: string;
  ref: string;
  status: LoomChatStatus;
  message?: string;
  result?: string;
  costUsd?: number;
  elapsedMs?: number;
  startedAt?: string;
  updatedAt?: string;
  approval?: {
    seq: number;
    node: string;
    message: string;
    options: string[];
    expiresAt?: string;
  };
}

/** The parsed `loom.chat.state` payload. */
export interface LoomChatState {
  runs: LoomChatRun[];
  /** Older runs exist but were cut from the list. */
  truncated: boolean;
}

export function record(value: unknown): Record<string, unknown> | undefined {
  return value != null && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value))
    : undefined;
}

const STATUS = {
  starting: 'Starting…',
  'start-failed': 'Could not start',
  running: 'Running',
  waiting: 'Waiting for approval',
  success: 'Succeeded',
  failure: 'Failed',
  cancelled: 'Cancelled',
  interrupted: 'Interrupted',
} satisfies Record<LoomChatStatus, string>;

export function statusLabel(status: LoomChatStatus): string {
  return STATUS[status];
}

function isStatus(value: unknown): value is LoomChatStatus {
  return typeof value === 'string' && Object.hasOwn(STATUS, value);
}

/** A non-negative finite number, or undefined. */
function amount(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;
}

export function readChatRuns(value: unknown): LoomChatRun[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.flatMap((raw): LoomChatRun[] => {
    const run = record(raw);
    if (!run) return [];
    const { runId, ref, status, message, result } = run;
    if (typeof runId !== 'string' || typeof ref !== 'string' || !isStatus(status)) return [];
    const approval = record(run['approval']);
    const seq = approval?.['seq'];
    const node = approval?.['node'];
    const question = approval?.['message'];
    const options = approval?.['options'];
    const expiresAt = approval?.['expiresAt'];
    const costUsd = amount(run['costUsd']);
    const elapsedMs = amount(run['elapsedMs']);
    return [
      {
        runId,
        ref,
        status,
        ...(typeof message === 'string' ? { message } : {}),
        ...(typeof result === 'string' ? { result } : {}),
        ...(costUsd !== undefined ? { costUsd } : {}),
        ...(elapsedMs !== undefined ? { elapsedMs } : {}),
        ...(typeof run['startedAt'] === 'string' ? { startedAt: run['startedAt'] } : {}),
        ...(typeof run['updatedAt'] === 'string' ? { updatedAt: run['updatedAt'] } : {}),
        ...(status === 'waiting' &&
        typeof seq === 'number' &&
        Number.isSafeInteger(seq) &&
        seq > 0 &&
        typeof node === 'string' &&
        typeof question === 'string' &&
        Array.isArray(options)
          ? {
              approval: {
                seq,
                node,
                message: question,
                options: options.filter((item): item is string => typeof item === 'string'),
                ...(typeof expiresAt === 'string' ? { expiresAt } : {}),
              },
            }
          : {}),
      },
    ];
  });
}
