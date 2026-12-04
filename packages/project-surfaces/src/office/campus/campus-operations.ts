import { buildAgentToolCalls, buildSnapshotToolCalls, type OfficeToolCall } from '../agent-office';
import type { VizEvent } from '../types';
import type { CampusAgent } from './campus-model';
import type { CampusStation } from './campus-stations';

export interface CampusToolReceipt {
  agent: CampusAgent;
  call: OfficeToolCall;
  station: CampusStation;
  hookBlocked: boolean;
}

function receiptStation(call: OfficeToolCall): CampusStation {
  const tool = call.toolName.toLowerCase();
  if (/(^|[_.:-])(memory|sage|recall|remember)([_.:-]|$)/.test(tool)) return 'memory';
  if (/(^|[_.:-])kanban([_.:-]|$)/.test(tool)) return 'kanban';
  if (/(^|[_.:-])github([_.:-]|$)/.test(tool)) return 'github';
  if (call.kind === 'memory') return 'memory';
  return call.fileTargets.length > 0 ? 'files' : 'tools';
}

function sessionLeaf(id: string | undefined): string | undefined {
  return id?.split('/').pop();
}

function toolOwner(event: VizEvent): string {
  const owner = event.data?.['agentId'] ?? event.data?.['subagentId'];
  if (typeof owner === 'string') return owner;
  if (event.flowGroup?.startsWith('agent:')) return event.flowGroup.slice(6);
  return event.kind === 'agent:tool' ? event.source : 'leader';
}

/** Local tool events enrich registry receipts only when there is a unique matching agent. */
export function campusToolReceipts(agents: CampusAgent[], events: VizEvent[]): CampusToolReceipt[] {
  const byId = new Map<string, CampusAgent[]>();
  for (const agent of agents) {
    const candidates = byId.get(agent.serverId) ?? [];
    candidates.push(agent);
    byId.set(agent.serverId, candidates);
    if (agent.isLeader && agent.serverId !== 'leader') {
      const leaders = byId.get('leader') ?? [];
      leaders.push(agent);
      byId.set('leader', leaders);
    }
  }
  const perAgent = new Map<string, VizEvent[]>();
  for (const event of events.slice(0, 180)) {
    const owner = toolOwner(event);
    const session = event.data?.['parentSessionId'] ?? event.data?.['sessionId'];
    const candidates = (byId.get(owner) ?? []).filter(
      (agent) =>
        typeof session !== 'string' || sessionLeaf(agent.sessionId) === sessionLeaf(session),
    );
    const [agent] = candidates;
    if (!agent || candidates.length !== 1) continue;
    const assigned = perAgent.get(agent.id) ?? [];
    assigned.push({
      ...event,
      data: { ...event.data, agentId: agent.serverId, parentSessionId: agent.sessionId },
    });
    perAgent.set(agent.id, assigned);
  }

  return agents
    .flatMap((agent) => {
      const calls = new Map<string, OfficeToolCall>();
      for (const call of buildAgentToolCalls(perAgent.get(agent.id) ?? [], agent.serverId))
        calls.set(call.id, call);
      for (const call of buildSnapshotToolCalls(
        agent.recentTools,
        agent.serverId,
        agent.sessionId,
      )) {
        const local = calls.get(call.id);
        calls.set(call.id, {
          ...local,
          ...call,
          blockedByHook: call.blockedByHook ?? local?.blockedByHook,
          fileTargets: local?.fileTargets.length ? local.fileTargets : call.fileTargets,
          output: call.output ?? local?.output,
        });
      }
      return [...calls.values()].map(
        (call): CampusToolReceipt => ({
          agent,
          call,
          station: receiptStation(call),
          // This is the runtime's explicit guard result. An ordinary failure is a tool failure.
          hookBlocked:
            call.status === 'failed' &&
            (call.blockedByHook ||
              call.output?.startsWith(
                `Tool "${call.toolName}" was blocked by a PreToolUse hook:`,
              ) ||
              false),
        }),
      );
    })
    .sort(
      (a, b) => (b.call.completedAt ?? b.call.startedAt) - (a.call.completedAt ?? a.call.startedAt),
    );
}

export interface CampusFileActivity {
  path: string;
  agent: CampusAgent;
  line?: number | undefined;
  endLine?: number | undefined;
}

export function campusAgentPath(path: string, agent: CampusAgent): string {
  if (!agent.workingDir || /^(?:[a-z]:)?[\\/]/i.test(path)) return path;
  const separator = agent.workingDir.includes('\\') ? '\\' : '/';
  return `${agent.workingDir.replace(/[\\/]$/, '')}${separator}${path}`;
}

export function campusFiles(
  agents: CampusAgent[],
  receipts: CampusToolReceipt[],
): CampusFileActivity[] {
  const files = new Map<string, CampusFileActivity>();
  for (const { agent, call } of receipts) {
    for (const { filePath, line, endLine } of call.fileTargets) {
      const path = campusAgentPath(filePath, agent);
      if (!files.has(path)) files.set(path, { path, agent, line, endLine });
    }
  }
  for (const agent of agents) {
    for (const file of agent.filesTouched ?? []) {
      const path = campusAgentPath(file, agent);
      if (!files.has(path)) files.set(path, { path, agent });
    }
  }
  return [...files.values()];
}
