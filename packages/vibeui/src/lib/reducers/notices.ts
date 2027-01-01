import { parseAgentWatchNotice, parseAgentWatchSnapshot } from '@wrongstack/webui-protocol';
import { text } from '../session-coercion';
import { MAX_MESSAGES, type SessionState } from '../session-state';
import type { FrameReducerTable } from './types';

let noticeSequence = 0;

/** A warning about the journal: the notice bar for now, a transcript note for later. */
const journalNotice = (state: SessionState, id: string, message: string): SessionState => ({
  ...state,
  notice: message,
  messages: [...state.messages, { id, role: 'system' as const, text: message, final: true }].slice(
    -MAX_MESSAGES,
  ),
});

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
  // The server reports the change once, not every failed write.
  'session.persistence': (state, p) => {
    if (typeof p.degraded !== 'boolean') return state;
    return journalNotice(
      state,
      `session.persistence-${++noticeSequence}-${p.degraded}`,
      p.degraded
        ? 'This conversation could not be saved. Check the free disk space. Recent messages may be missing when you open it again.'
        : 'This conversation is being saved again. Its earlier history may be incomplete.',
    );
  },
  // One read of a journal can report the same damage more than once.
  'session.damaged': (state, p) => {
    const detail = text(p.detail);
    const message = detail
      ? `This conversation's journal is damaged: ${detail}`
      : "This conversation's journal is damaged.";
    const id = `session.damaged-${detail}`;
    return state.messages.some((entry) => entry.id === id)
      ? state
      : journalNotice(state, id, message);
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
          id: `watch-${notice.source}-${notice.handle}-${notice.ts}-${++noticeSequence}`,
          role: 'system' as const,
          text: notice.title,
          final: true,
          watchNotice: notice,
        },
      ].slice(-MAX_MESSAGES),
    };
  },
};
