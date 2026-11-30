import type { AcpRuntimeCommand } from '@wrongstack/contracts/types/acp-runtime';
import { create } from 'zustand';

/**
 * One ACP session's live native slash commands (`acp.commands`), keyed by the
 * tab's session id. Suggestions and dispatch read only their own session's
 * entry, so a second tab's agent can never offer its commands in this one —
 * and a tab with a plain provider never sees an agent's commands at all.
 */
export interface AcpCommandsEntry {
  /** The agent the catalog belongs to; a mid-session model switch re-keys it. */
  agentId: string;
  commands: AcpRuntimeCommand[];
  /** When the catalog was read. The composer refreshes stale entries, since
   *  the first leader turn often creates the agent's session and its first
   *  advertised commands. */
  at: number;
}

interface AcpCommandsState {
  bySession: Record<string, AcpCommandsEntry>;
  record: (sessionId: string, agentId: string, commands: AcpRuntimeCommand[]) => void;
}

export const useAcpCommandsStore = create<AcpCommandsState>((set) => ({
  bySession: {},
  record: (sessionId, agentId, commands) =>
    set((state) => ({
      bySession: { ...state.bySession, [sessionId]: { agentId, commands, at: Date.now() } },
    })),
}));
