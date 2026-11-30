import type { AgentWatchEntry, AgentWatchNotice } from '@wrongstack/webui-protocol';
import { create } from 'zustand';

/** Notices kept per session for the watch strip; the transcript keeps all of them. */
export const AGENT_WATCH_NOTICES_PER_SESSION = 40;

interface AgentWatchState {
  /** Every active watch and timer in the project, from `agent_watch.snapshot`. */
  entries: AgentWatchEntry[];
  /** The latest notices per session, oldest first. */
  notices: Record<string, AgentWatchNotice[]>;
  setEntries: (entries: AgentWatchEntry[]) => void;
  addNotice: (notice: AgentWatchNotice) => void;
}

export const useAgentWatchStore = create<AgentWatchState>()((set) => ({
  entries: [],
  notices: {},
  setEntries: (entries) => set({ entries }),
  addNotice: (notice) =>
    set((state) => {
      const list = [...(state.notices[notice.sessionId] ?? []), notice];
      return {
        notices: {
          ...state.notices,
          [notice.sessionId]: list.slice(-AGENT_WATCH_NOTICES_PER_SESSION),
        },
      };
    }),
}));
