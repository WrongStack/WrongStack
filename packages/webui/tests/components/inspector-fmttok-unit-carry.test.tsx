// Bug-hunt round 8 (2026-12-06) — InspectorPanel's fleet token header must
// carry rounded thousands into millions. fmtTok rendered 999_950–999_999
// tokens as "1000.0K"; the repo's "promote on the rounded value" idiom
// (formatTokens, agent-status.fmtTok, ChatView fmtTok) now applies here too.
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { InspectorPanel } from '../../src/components/InspectorPanel';
import { useFleetStore, useUIStore } from '../../src/stores';
import { DEFAULT_LANE_ID, useChatLanes } from '../../src/stores/chat-lanes';
import {
  SESSION_DEFAULT_LANE_ID,
  setActiveSessionLane,
  useSessionLanes,
} from '../../src/stores/session-lanes';
import type { SubagentView } from '../../src/stores/types';

vi.mock('../../src/i18n', () => ({
  useAppTranslation: () => ({
    t: (k: string, opts?: unknown) => {
      if (typeof opts === 'string') return opts;
      if (opts && typeof opts === 'object' && 'defaultValue' in opts)
        return (opts as { defaultValue: string }).defaultValue;
      return k;
    },
  }),
  i18n: { t: (k: string) => k },
}));

function agentTokens(tokensIn: number, tokensOut: number): SubagentView {
  return {
    id: 'a',
    sessionId: 'sess-a',
    name: 'a',
    status: 'running',
    iteration: 0,
    toolCalls: 0,
    costUsd: 0,
    ctxPct: 0,
    ctxTokens: 0,
    maxContext: 0,
    extensions: 0,
    startedAt: Date.now(),
    toolLog: [],
    sparklineBins: [],
    tokensIn,
    tokensOut,
  } as SubagentView;
}

function seed(tokensIn: number, tokensOut: number): void {
  useFleetStore.setState({
    agents: new Map([['a', agentTokens(tokensIn, tokensOut)]]),
    leaderId: undefined,
    eventTimeline: [],
  } as never);
}

beforeEach(() => {
  useChatLanes.setState({ lanes: {}, activeSessionId: DEFAULT_LANE_ID });
  useSessionLanes.setState({ lanes: {}, activeSessionId: SESSION_DEFAULT_LANE_ID });
  setActiveSessionLane('sess-a');
  useUIStore.setState({ inspectorOpen: true, inspectorTab: 'fleet', inspectorTarget: null });
});

describe('InspectorPanel fleet token header unit carry', () => {
  it('carries 999_950 tokens into 1.0M, not 1000.0K', () => {
    seed(999_950, 999_950);
    render(<InspectorPanel />);
    const header = screen.getByText(/↓/);
    expect(header.textContent).toContain('1.0M');
    expect(header.textContent).not.toContain('1000.0K');
  });

  it('carries the exact .5 rounding edge (999_950) and 999_999', () => {
    seed(999_999, 999_999);
    render(<InspectorPanel />);
    expect(screen.getByText(/↓/).textContent).toContain('1.0M');
  });

  it('CONTROL: 500_000 tokens stays 500.0K', () => {
    seed(500_000, 500_000);
    render(<InspectorPanel />);
    expect(screen.getByText(/↓/).textContent).toContain('500.0K');
  });

  it('CONTROL: 1_500_000 tokens renders 1.5M', () => {
    seed(1_500_000, 1_500_000);
    render(<InspectorPanel />);
    expect(screen.getByText(/↓/).textContent).toContain('1.5M');
  });
});