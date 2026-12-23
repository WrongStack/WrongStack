/**
 * TUI live sessions callbacks — extracted from the runTui() options literal.
 *
 * Phase C step 4. getLiveSessions queries the SessionRegistry for live
 * sessions across all projects.
 *
 * Reads mutable state (wpaths) through TuiRuntimeState.
 */
import * as path from 'node:path';
import type { TuiRuntimeState } from './tui-runtime-state.js';

interface LiveSessionsContext {
  state: TuiRuntimeState;
}

/**
 * List live sessions from the global SessionRegistry.
 * Filters out 'stale' entries. Called when the F10 sessions panel opens.
 */
export async function getLiveSessions(ctx: LiveSessionsContext) {
  const { getSessionRegistry } = await import('@wrongstack/core/storage');
  const globalRoot = path.dirname(ctx.state.wpaths.globalConfig);
  const registry = getSessionRegistry(globalRoot);
  const sessions = await registry.list();
  return sessions
    .filter((s) => s.status !== 'stale')
    .map((s) => ({
      sessionId: s.sessionId,
      projectName: s.projectName,
      projectSlug: s.projectSlug,
      projectRoot: s.projectRoot,
      workingDir: s.workingDir,
      gitBranch: s.gitBranch,
      status: s.status,
      pid: s.pid,
      // Which surface owns it — 'tui' | 'webui' | 'cli' | 'repl'. The /resume
      // picker names it when it refuses a live session, because "open
      // somewhere else" is not actionable and "open in the WebUI (pid 1234)"
      // is. Optional on the registry entry for back-compat with older rows.
      clientType: s.clientType,
      startedAt: s.startedAt,
      agentCount: s.agentCount,
      agents: s.agents.map((a) => ({
        id: a.id,
        name: a.name,
        status: a.status,
        currentTool: a.currentTool,
        iterations: a.iterations,
        toolCalls: a.toolCalls,
        lastActivityAt: a.lastActivityAt,
      })),
    }));
}
