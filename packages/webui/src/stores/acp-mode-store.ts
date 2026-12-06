import type { AcpNativeModeSelector } from '@wrongstack/contracts/types/acp-runtime';
import { create } from 'zustand';

/**
 * The ACP agent's own operating modes for a tab (`<sessionId>/<agentId>`).
 * Updated both by explicit `acp.mode` requests and by live `acp.mode` broadcasts
 * pushed whenever the ACP agent changes its own mode mid-turn (`current_mode_update`
 * / `config_option_update`).
 */
interface AcpModeState {
  byKey: Record<string, AcpNativeModeSelector[]>;
  record: (key: string, modes: AcpNativeModeSelector[]) => void;
}

export const acpModeKey = (sessionId: string | null | undefined, agentId: string) =>
  `${sessionId ?? ''}/${agentId}`;

export const useAcpModeStore = create<AcpModeState>((set) => ({
  byKey: {},
  record: (key, modes) => set((state) => ({ byKey: { ...state.byKey, [key]: modes } })),
}));
