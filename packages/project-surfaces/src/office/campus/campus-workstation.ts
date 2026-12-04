import { classifyOfficeTool } from '../agent-office';
import { type CampusDispatch, DISPATCH_WINDOW } from './campus-dispatch';
import type { CampusAgent } from './campus-model';

export type WorkstationMode = 'off' | 'waiting' | 'reading' | 'editing' | 'terminal' | 'warning';
export type WorkstationDisplay = Exclude<WorkstationMode, 'off'>;

function toolMode(tool: string, running: boolean): WorkstationDisplay {
  const kind = classifyOfficeTool(tool);
  if (kind === 'terminal') return 'terminal';
  return running && (kind === 'write' || kind === 'edit') ? 'editing' : 'reading';
}

/** Project activity drives the avatar while settled at a desk. Older receipts age out. */
export function workstationMode(
  agent: Pick<CampusAgent, 'activity' | 'tool'>,
  history: readonly CampusDispatch[],
  now: number,
): WorkstationMode {
  if (agent.activity === 'blocked') return 'warning';
  if (agent.activity !== 'working') return 'off';

  const recent = history.find(
    (event) =>
      (event.kind === 'tool' || event.kind === 'model' || event.kind === 'memory') &&
      event.at <= now &&
      now - event.at <= DISPATCH_WINDOW,
  );
  if (recent?.state === 'failed') return 'warning';
  if (recent?.kind === 'tool') {
    if (recent.state === 'running') return toolMode(recent.label, true);
    if (agent.tool && agent.tool !== recent.label) return toolMode(agent.tool, true);
    return toolMode(recent.label, false);
  }
  if (recent?.kind === 'model' && recent.state === 'running') return 'waiting';
  if (recent) return 'reading';
  return agent.tool ? toolMode(agent.tool, true) : 'waiting';
}
