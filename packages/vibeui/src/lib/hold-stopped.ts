import { isActiveAgent } from './agent-state';
import type { SessionState } from './session';

/** Keep a confirmed stop on screen until the user starts another run. */
export function holdStopped(state: SessionState): SessionState {
  return {
    ...state,
    running: false,
    runOutcome: state.runOutcome === 'error' ? state.runOutcome : 'aborted',
    agents: state.agents.map((agent) =>
      isActiveAgent(agent.status) ? { ...agent, status: 'stopped', currentTool: '' } : agent,
    ),
    tools: state.tools.map((tool) =>
      tool.status === 'running' ? { ...tool, status: 'interrupted' } : tool,
    ),
  };
}
