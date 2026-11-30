import { parseAgentWatchNotice, parseAgentWatchSnapshot } from '@wrongstack/webui-protocol';
import { text } from '../session-coercion';
import { MAX_MESSAGES } from '../session-state';
import type { FrameReducerTable } from './types';

/** Review reports surface as a notice only when actionable and for this session. */
export const noticeReducers: FrameReducerTable = {
  'chimera.report_available': (state, p) => {
    const reportSessionId = text(p.sessionId);
    if (reportSessionId && state.id && reportSessionId !== state.id) return state;
    if (p.hasActionableFindings === false) return state;
    return {
      ...state,
      notice: text(p.message) || 'A review report is ready. Open WebUI to inspect it.',
    };
  },
  // Every session's watches and timers; the strip keeps this session's own.
  'agent_watch.snapshot': (state, p) => ({ ...state, agentWatches: parseAgentWatchSnapshot(p) }),
  // A notice the agent received, as a transcript row (the session guard has run).
  'agent_watch.notice': (state, p) => {
    const notice = parseAgentWatchNotice(p);
    if (!notice) return state;
    return {
      ...state,
      messages: [
        ...state.messages,
        {
          id: `watch-${notice.source}-${notice.handle}-${notice.ts}-${state.messages.length}`,
          role: 'system' as const,
          text: notice.title,
          final: true,
          watchNotice: notice,
        },
      ].slice(-MAX_MESSAGES),
    };
  },
};
