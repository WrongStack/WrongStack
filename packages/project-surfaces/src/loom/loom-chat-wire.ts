import {
  type LoomChatRunStatus,
  type LoomChatRunView,
  parseLoomChatState,
} from '@wrongstack/webui-protocol';

export type LoomChatStatus = LoomChatRunStatus;
export type LoomChatRun = LoomChatRunView;

export interface LoomChatState {
  runs: LoomChatRun[];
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

/** An invalid list must not clear a pending approval from the current view. */
export function readChatRuns(value: unknown): LoomChatRun[] | undefined {
  if (!Array.isArray(value)) return;
  return parseLoomChatState({ runs: value }).runs.map(({ approval, ...run }) =>
    run.status === 'waiting' && approval ? { ...run, approval } : run,
  );
}
