// Shared harness for the createSubmitController suites: a fully mocked
// SubmitControllerHost built from a small `overrides` bag, plus the captured
// action list the tests assert on. Kept out of the test files so each suite
// stays under the file-length limit and new suites reuse the same host shape.
import { vi } from 'vitest';
import type { Action, State } from '../../src/app-reducer.js';
import { createSubmitController, type SubmitControllerHost } from '../../src/submit-controller.js';

export type CapturedAction = Action & {
  type: string;
  info?: { resolve?: (value: never) => void } & Record<string, unknown>;
  entry?: { kind: string; text: string } & Record<string, unknown>;
  item?: Record<string, unknown>;
  text?: string;
  title?: string;
};

export function cell<T>(value: T): { current: T } {
  return { current: value };
}

function makeBuilder() {
  const appended: string[] = [];
  return {
    appended,
    appendText: vi.fn((text: string) => {
      appended.push(text);
    }),
    submit: vi.fn(async () => [{ type: 'text', text: appended.join('') }] as never),
  };
}

export function makeHost(
  overrides: {
    state?: Partial<State>;
    statusRef?: State['status'];
    slashResult?: Record<string, unknown>;
    capabilities?: Record<string, unknown>;
    live?: Record<string, unknown>;
    todos?: Array<Record<string, unknown>>;
    suggestions?: string[];
    enhanceEnabled?: boolean;
    midRunPicker?: boolean;
    runEnded?: boolean;
    autonomy?: 'off' | 'suggest' | 'auto' | 'eternal' | 'eternal-parallel';
    nextStepsTimer?: ReturnType<typeof setInterval> | undefined;
    settings?: Record<string, unknown>;
    sddContext?: string;
    director?: unknown;
  } = {},
) {
  const actions: CapturedAction[] = [];
  const builder = makeBuilder();
  const state = {
    status: 'idle',
    steeringPending: false,
    steerSnapshot: null,
    buffer: '',
    leader: { ctxTokens: 0, ctxMaxTokens: undefined },
    settingsPicker: { preRefineSeconds: 0 },
    ...overrides.state,
  } as State;
  const stateRef = cell({ ...state, status: overrides.statusRef ?? state.status } as State);
  const dispatch = vi.fn((action: Action) => {
    const captured = action as CapturedAction;
    actions.push(captured);
    if (captured.type === 'sendModePickerClose') {
      stateRef.current = { ...stateRef.current, status: 'idle' } as State;
    }
  });
  const attachments = {
    expand: vi.fn(async (token: string) => [{ type: 'text', text: `expanded ${token}` }]),
  };
  const ctx = {
    model: 'model-live',
    provider: { id: 'provider-live', capabilities: { maxContext: 8_000 } },
    todos: overrides.todos ?? [],
    messages: [],
    lastRequestTokens: 100,
    meta: {} as Record<string, unknown>,
    // todoTool.execute routes board writes through ctx.state.replaceTodos.
    state: {
      replaceTodos: (items: unknown[]) => {
        ctx.todos = items as typeof ctx.todos;
      },
    },
  };
  const agent = { ctx };
  const slashRegistry = {
    get: vi.fn((_name: string): { name: string } | undefined => undefined),
    dispatch: vi.fn(async (_raw: string, _ctx: unknown) => ({ ...(overrides.slashResult ?? {}) })),
  };
  const eternalLoop = vi.fn(async () => {});
  const parallelLoop = vi.fn(async () => {});
  const settings = overrides.settings ?? { shellBangWarningDontShowAgain: true };

  const host = {
    capabilities: {
      agent,
      slashRegistry,
      tokenCounter: { reset: vi.fn() },
      getSettings: vi.fn(() => settings),
      saveSettings: vi.fn(async () => null),
      getYolo: vi.fn(() => false),
      getAutonomy: vi.fn(() => overrides.autonomy ?? 'off'),
      getEternalEngine: vi.fn(() =>
        overrides.autonomy === 'eternal' ? { currentState: 'running' } : null,
      ),
      getParallelEngine: vi.fn(() =>
        overrides.autonomy === 'eternal-parallel' ? { currentState: 'running' } : null,
      ),
      getModeLabel: vi.fn(() => 'plan'),
      getToolsItems: vi.fn(() => [{ enabled: true }, { enabled: false }, { enabled: true }]),
      onExit: vi.fn(),
      clearTerminal: vi.fn(),
      onClearHistory: vi.fn(),
      getSuggestions: vi.fn(() => overrides.suggestions ?? []),
      getSDDContext: vi.fn(async () => overrides.sddContext),
      switchAutonomy: vi.fn(),
      memoryStore: undefined,
      getEnhancerReasoning: undefined,
      buildEnhancerProvider: undefined,
      getEnhanceFallbackRef: undefined,
      getConfiguredRefinerRef: undefined,
      getPickableProviders: undefined,
      ...(overrides.capabilities ?? {}),
    },
    state,
    live: {
      mouseMode: false,
      nativeMouse: false,
      model: 'model-live',
      provider: 'provider-live',
      maxContext: 8_000,
      yolo: false,
      autonomy: overrides.autonomy ?? 'off',
      modeLabel: undefined,
      setMouseMode: vi.fn(),
      setNativeMouse: vi.fn(),
      setModel: vi.fn(),
      setProvider: vi.fn(),
      setMaxContext: vi.fn(),
      setYolo: vi.fn(),
      setAutonomy: vi.fn(),
      setModeLabel: vi.fn(),
      setToolCount: vi.fn(),
      ...(overrides.live ?? {}),
    },
    refs: {
      state: stateRef,
      interrupts: cell(0),
      autoSubmitStreak: cell(0),
      autoSubmitCapWarned: cell(false),
      autoSubmitLoopGuard: cell({ reset: vi.fn() }),
      tokenPreviews: cell(new Map<string, string>()),
      attachments,
      builder: cell(builder as never),
      sessionGeneration: cell(0),
      eternalLoop: cell(eternalLoop as never),
      parallelLoop: cell(parallelLoop as never),
      enhanceEnabled: cell(overrides.enhanceEnabled ?? false),
      enhanceOriginal: cell(''),
      enhanceAbort: cell(null),
      enhanceCancelled: cell(false),
      nextStepsTimer: cell(overrides.nextStepsTimer),
      midRunSendPicker: cell(overrides.midRunPicker ?? false),
      activeController: cell(overrides.runEnded ? null : new AbortController()),
      historyScroll: cell({ scrollToBottom: vi.fn() }),
    },
    actions: {
      dispatch,
      clearDraft: vi.fn(),
      setDraft: vi.fn(),
      pasteClipboardImage: vi.fn(async () => {}),
      openPromptPicker: vi.fn(async () => {}),
      refreshGoalSummary: vi.fn(),
      exit: vi.fn(),
      runBlocks: vi.fn(async () => {}),
      liveDirector: vi.fn(() => overrides.director ?? null),
      setMemoryContextMonitor: vi.fn(),
      runSteerSequence: vi.fn((direction: string) => ({
        preamble: `STEER-PREAMBLE(${direction})`,
      })),
      setEnhanceStartedAt: vi.fn(),
      setEnhanceDuration: vi.fn(),
      setRefineProvider: vi.fn(),
      setRefineModel: vi.fn(),
      onBugHuntStarted: vi.fn(),
      stopBugHuntAfterCurrentRound: vi.fn(),
      // Normal submissions are user initiated. The hook-specific tests cover
      // the one-shot replay path; this controller harness must still satisfy
      // the complete App action contract.
      consumeBugHuntReplay: vi.fn(() => false),
      onAfterClear: vi.fn(),
    },
  } as unknown as SubmitControllerHost;

  return {
    host,
    actions,
    builder,
    dispatch,
    stateRef,
    attachments,
    slashRegistry,
    agent,
    ctx,
    eternalLoop,
    parallelLoop,
    submit: createSubmitController(host),
    capabilities: host.capabilities as unknown as Record<string, ReturnType<typeof vi.fn>>,
    liveSetters: host.live as unknown as Record<string, ReturnType<typeof vi.fn>>,
    actionFns: host.actions as unknown as Record<string, ReturnType<typeof vi.fn>>,
    refs: host.refs as unknown as Record<string, { current: unknown }>,
  };
}

export function findAction(
  h: { actions: CapturedAction[] },
  type: string,
): CapturedAction | undefined {
  return h.actions.find((a) => a.type === type);
}
