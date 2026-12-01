import { beforeEach, describe, expect, it, vi } from 'vitest';
import { streamCoalescer } from '../../src/lib/stream-coalescer.js';
import { useBugHuntRunStore } from '../../src/stores/bug-hunt-run-store.js';
import { useSystemPromptStore } from '../../src/stores/system-prompt-store.js';
import {
  makeOptions,
  mocks,
  type RunChatSlashCommandOptions,
  runChatSlashCommand,
  type SlashRoutingFixtureOptions,
} from './slash-routing-fixture.js';

describe('runChatSlashCommand', () => {
  let options: RunChatSlashCommandOptions;

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.goalRunState.status = 'idle';
    mocks.goalRunState.graphId = null;
    streamCoalescer.dropAll();
    options = makeOptions();
  });

  it('returns false for unknown commands', () => {
    expect(runChatSlashCommand({ ...options, raw: '/unknown' })).toBe(false);
  });

  it.each(['/auth', '/auth login', '/AUTH open', '/auth status openai'])(
    'routes %s to provider settings without sending it to the model',
    (raw) => {
      expect(runChatSlashCommand({ ...options, raw })).toBe(true);
      expect(mocks.setSettingsActiveTab).toHaveBeenCalledWith('provider');
      expect(mocks.setCurrentViewUI).toHaveBeenCalledWith('settings');
      expect(options.sendMsg).not.toHaveBeenCalled();
      expect(options.client?.send).not.toHaveBeenCalled();
    },
  );

  it('returns false for non-slash input', () => {
    expect(runChatSlashCommand({ ...options, raw: 'hello world' })).toBe(false);
  });

  describe('simple routing commands', () => {
    it.each([
      ['/help', 'addMessage'],
      ['/tools', 'listTools'],
      ['/skills', 'listSkills'], // /skill and /skills both call listSkills
      ['/diag', 'getDiag'],
      ['/stats', 'getStats'],
      ['/save', 'saveSession'],
    ] as const)('%s calls the correct handler and returns true', (cmd, handler) => {
      const opts = makeOptions({ raw: cmd });
      expect(runChatSlashCommand(opts)).toBe(true);
      if (handler === 'addMessage') {
        expect(opts.addMessage).toHaveBeenCalledTimes(1);
      } else {
        expect(opts.ws[handler as keyof typeof opts.ws]).toHaveBeenCalledTimes(1);
      }
    });

    it('/memory opens the memory manager view', () => {
      const opts = makeOptions({ raw: '/memory' });
      expect(runChatSlashCommand(opts)).toBe(true);
      expect(mocks.setCurrentViewUI).toHaveBeenCalledWith('memory');
    });
  });

  it('/clear drops pending streams, clears messages, and clears context', () => {
    const pendingFlush = vi.fn();
    streamCoalescer.push('__thinking__', 'stale reasoning', pendingFlush);

    expect(runChatSlashCommand({ ...options, raw: '/clear' })).toBe(true);
    streamCoalescer.flushAll();

    expect(pendingFlush).not.toHaveBeenCalled();
    expect(options.clearMessages).toHaveBeenCalledTimes(1);
    expect(options.client?.clearContext).toHaveBeenCalledTimes(1);
    // The lane's run flag is not part of the transcript, so the clear has to
    // settle it explicitly — ChatView shows the welcome screen (Bug Hunter and
    // performance-ratchet launchers) only for a lane that is empty AND idle.
    expect(options.setLoading).toHaveBeenCalledWith(false);
    // Nothing was in flight, so nothing to abort.
    expect(options.sendAbort).not.toHaveBeenCalled();
  });

  it('/clear aborts a run that is still in flight before wiping it', () => {
    const opts = makeOptions({ raw: '/clear', isLoading: true });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(opts.sendAbort).toHaveBeenCalledTimes(1);
    expect(opts.setLoading).toHaveBeenCalledWith(false);
  });

  it('/new opens the system-prompt picker, which owns the session start', () => {
    expect(runChatSlashCommand({ ...options, raw: '/new' })).toBe(true);
    // The picker sends `session.new` on confirm — see SystemPromptDialog. `/new`
    // gets the same hand-off as the New Session button so the two cannot drift.
    expect(useSystemPromptStore.getState().pickerOpen).toBe(true);
    expect(useSystemPromptStore.getState().pickerStartsSession).toBe(true);
    expect(options.client?.newSession).not.toHaveBeenCalled();
  });

  it('/exit sends webui.shutdown', () => {
    expect(runChatSlashCommand({ ...options, raw: '/exit' })).toBe(true);
    expect(options.client?.send).toHaveBeenCalledWith({ type: 'webui.shutdown' });
    expect(options.addMessage).toHaveBeenCalledTimes(1);
  });

  it.each(['/compact', '/compact!'])('%s calls client.compactContext', (cmd) => {
    expect(runChatSlashCommand({ ...options, raw: cmd })).toBe(true);
    expect(options.client?.compactContext).toHaveBeenCalledWith(cmd === '/compact!');
  });

  it('/repair calls client.repairContext', () => {
    expect(runChatSlashCommand({ ...options, raw: '/repair' })).toBe(true);
    expect(options.client?.repairContext).toHaveBeenCalledTimes(1);
  });

  it('/debug and /context call onOpenBreakdown', () => {
    for (const cmd of ['/debug', '/context']) {
      const opts = makeOptions({ raw: cmd });
      expect(runChatSlashCommand(opts)).toBe(true);
      expect(opts.onOpenBreakdown).toHaveBeenCalledTimes(1);
    }
  });

  it('/load calls ws.listSessions and opens the chat panel', () => {
    expect(runChatSlashCommand({ ...options, raw: '/load' })).toBe(true);
    expect(options.ws.listSessions).toHaveBeenCalledWith(50);
    expect(mocks.setSidebarOpen).toHaveBeenCalledWith(true);
    expect(mocks.selectActivity).toHaveBeenCalledWith('chat');
  });

  it.each(['/interrupt', '/abort', '/stop'])('%s calls sendAbort and setLoading(false)', (cmd) => {
    expect(runChatSlashCommand({ ...options, raw: cmd })).toBe(true);
    expect(options.sendAbort).toHaveBeenCalledTimes(1);
    expect(options.setLoading).toHaveBeenCalledWith(false);
  });

  it('/settings switches to settings view', () => {
    expect(runChatSlashCommand({ ...options, raw: '/settings' })).toBe(true);
    expect(mocks.setSidebarOpen).toHaveBeenCalledWith(false);
    expect(mocks.setCurrentViewUI).toHaveBeenCalledWith('settings');
  });

  it('/suggest sends a suggestion prompt', () => {
    expect(runChatSlashCommand({ ...options, raw: '/suggest' })).toBe(true);
    expect(options.sendMsg).toHaveBeenCalledTimes(1);
    expect(options.sendMsg).toHaveBeenCalledWith(expect.stringContaining('prompt messages'));
    expect(options.sendMsg).toHaveBeenCalledWith(expect.stringContaining('perform the work'));
    expect(options.sendMsg).toHaveBeenCalledWith(expect.stringContaining('must not assign'));
  });

  it.each(['/kill', '/ps'])('%s opens process monitor', (cmd) => {
    expect(runChatSlashCommand({ ...options, raw: cmd })).toBe(true);
    expect(options.setProcessMonitorOpen).toHaveBeenCalledWith(true);
  });
});

describe('runChatSlashCommand — /queue', () => {
  it('shows empty queue message', () => {
    const opts = makeOptions({ raw: '/queue', queue: [] });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(opts.addMessage).toHaveBeenCalledWith(
      expect.objectContaining({ role: 'assistant', content: expect.stringContaining('empty') }),
    );
  });

  it('shows queued items count and preview', () => {
    const opts = makeOptions({
      raw: '/queue',
      queue: [
        { text: 'first message', mode: 'btw', addedAt: 0 },
        { text: 'second', mode: 'queue', addedAt: 1 },
      ],
    });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(opts.addMessage).toHaveBeenCalledWith(
      expect.objectContaining({ role: 'assistant', content: expect.stringContaining('2 queued') }),
    );
  });

  it('opens queue panel on /queue open', () => {
    const opts = makeOptions({ raw: '/queue open', queue: [] });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(opts.setQueuePanelOpen).toHaveBeenCalledWith(true);
  });
});

describe('runChatSlashCommand — /next', () => {
  it('/next list delegates to handleNextList', () => {
    const opts = makeOptions({ raw: '/next list' });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(opts.handleNextList).toHaveBeenCalledTimes(1);
  });

  it('/next clear shows suggestion list cleared message', () => {
    const opts = makeOptions({ raw: '/next clear' });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(opts.addMessage).toHaveBeenCalledWith(
      expect.objectContaining({ role: 'assistant', content: expect.stringContaining('cleared') }),
    );
    expect(opts.handleNextSelect).not.toHaveBeenCalled();
  });

  it('/next 1 delegates to handleNextSelect', () => {
    const opts = makeOptions({ raw: '/next 1' });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(opts.handleNextSelect).toHaveBeenCalledWith('1');
  });

  it('/enxt typo alias delegates to /next behavior', () => {
    const opts = makeOptions({ raw: '/enxt 1' });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(opts.handleNextSelect).toHaveBeenCalledWith('1');
  });
});

describe('runChatSlashCommand — /f', () => {
  it('/f with no panel shows f-key list', () => {
    const opts = makeOptions({ raw: '/f' });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(opts.addMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        role: 'assistant',
        content: expect.stringContaining('F-key panels'),
      }),
    );
  });

  it('/f3 opens agents monitor via store', async () => {
    const opts = makeOptions({ raw: '/f3' });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(mocks.setAgentsMonitorOpen).toHaveBeenCalledWith(true);
  });

  it('/f 5 opens the Work dock on the plan tab', () => {
    const opts = makeOptions({ raw: '/f 5' });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(opts.ws.getPlan).toHaveBeenCalledTimes(1);
    expect(mocks.setDockSection).toHaveBeenCalledWith('work');
    expect(mocks.setWorkDashboardTab).toHaveBeenCalledWith('plan');
  });

  it('/f6 opens the Work dock on the todos tab', () => {
    const opts = makeOptions({ raw: '/f6' });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(mocks.setDockSection).toHaveBeenCalledWith('work');
    expect(mocks.setWorkDashboardTab).toHaveBeenCalledWith('todos');
  });

  it('/f10 refreshes sessions and opens the chat panel', () => {
    const opts = makeOptions({ raw: '/f10' });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(opts.ws.listSessions).toHaveBeenCalledWith(50);
    expect(mocks.setSidebarOpen).toHaveBeenCalledWith(true);
    expect(mocks.selectActivity).toHaveBeenCalledWith('chat');
  });

  it('/f11 opens the coordinator office map surface', () => {
    const opts = makeOptions({ raw: '/f11' });
    expect(runChatSlashCommand(opts)).toBe(true);
    // Office Map now lives as the 'officemap' tab of the Agent Roster view.
    expect(mocks.setAgentRosterActiveTab).toHaveBeenCalledWith('officemap');
    expect(mocks.setCurrentViewUI).toHaveBeenCalledWith('roster');
  });

  it('/f12 opens the dock chip picker', () => {
    const opts = makeOptions({ raw: '/f12' });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(mocks.setDockSection).toHaveBeenCalledWith('work');
    expect(mocks.setDockCustomizeOpen).toHaveBeenCalledWith(true);
  });
});

describe('runChatSlashCommand — /working-dir', () => {
  it('reports the current directory with no argument', () => {
    const opts = makeOptions({ raw: '/working-dir' });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(opts.addMessage).toHaveBeenCalledWith(
      expect.objectContaining({ content: expect.stringContaining('/work/proj') }),
    );
    expect(opts.client?.send).not.toHaveBeenCalled();
  });

  it('sets a new directory', () => {
    const opts = makeOptions({ raw: '/working-dir /repo/sub' });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(opts.client?.send).toHaveBeenCalledWith({
      type: 'working_dir.set',
      payload: { path: '/repo/sub' },
    });
  });

  it('/cwd is an alias', () => {
    const opts = makeOptions({ raw: '/cwd /other' });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(opts.client?.send).toHaveBeenCalledWith({
      type: 'working_dir.set',
      payload: { path: '/other' },
    });
  });
});

describe('runChatSlashCommand — /todos', () => {
  it('renders the live todo list with a done counter', () => {
    const opts = makeOptions({ raw: '/todos' });
    expect(runChatSlashCommand(opts)).toBe(true);
    const calls = (opts.addMessage as ReturnType<typeof vi.fn>).mock.calls;
    const content = String(calls[0]?.[0]?.content ?? '');
    expect(content).toContain('(1/2 done)');
    expect(content).toContain('[x] Write tests');
    // An in-progress todo renders its activeForm, not its content.
    expect(content).toContain('[~] Shipping feature');
  });

  it('opens the work dock on the todos tab', () => {
    runChatSlashCommand(makeOptions({ raw: '/todos' }));
    expect(mocks.setDockSection).toHaveBeenCalledWith('work');
    expect(mocks.setWorkDashboardTab).toHaveBeenCalledWith('todos');
  });

  it('clear wipes the list without rendering it', () => {
    const opts = makeOptions({ raw: '/todos clear' });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(opts.client?.clearTodos).toHaveBeenCalled();
    expect(opts.addMessage).not.toHaveBeenCalled();
  });
});

describe('runChatSlashCommand — /f panel dispatch', () => {
  it('lists the panels for a bare /f', () => {
    const opts = makeOptions({ raw: '/f' });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(opts.addMessage).toHaveBeenCalledWith(
      expect.objectContaining({ content: expect.stringContaining('F-key panels') }),
    );
  });

  it('lists the panels for an out-of-range index', () => {
    const opts = makeOptions({ raw: '/f 99' });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(opts.addMessage).toHaveBeenCalledWith(
      expect.objectContaining({ content: expect.stringContaining('F-key panels') }),
    );
  });

  it('accepts the spaced form', () => {
    const opts = makeOptions({ raw: '/f 2' });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(mocks.setFleetMonitorOpen).toHaveBeenCalledWith(true);
  });

  it('accepts the joined form', () => {
    const opts = makeOptions({ raw: '/f3' });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(mocks.setAgentsMonitorOpen).toHaveBeenCalledWith(true);
  });

  it('always closes the dock customizer first', () => {
    runChatSlashCommand(makeOptions({ raw: '/f2' }));
    expect(mocks.setDockCustomizeOpen).toHaveBeenCalledWith(false);
  });

  it('/f4 opens the worktree dock', () => {
    expect(runChatSlashCommand(makeOptions({ raw: '/f4' }))).toBe(true);
    expect(mocks.setChangesPanelTab).toHaveBeenCalledWith('worktrees');
    expect(mocks.selectActivity).toHaveBeenCalledWith('changes');
    expect(mocks.setDockSection).toHaveBeenCalledWith('worktrees');
  });

  it('/f5 requests the plan and focuses its tab', () => {
    const opts = makeOptions({ raw: '/f5' });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(opts.ws.getPlan).toHaveBeenCalled();
    expect(mocks.setWorkDashboardTab).toHaveBeenCalledWith('plan');
  });

  it('/f6 focuses the todos tab without a round-trip', () => {
    const opts = makeOptions({ raw: '/f6' });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(mocks.setWorkDashboardTab).toHaveBeenCalledWith('todos');
    expect(opts.ws.getPlan).not.toHaveBeenCalled();
  });

  it('/f7 opens the queue panel', () => {
    expect(runChatSlashCommand(makeOptions({ raw: '/f7' }))).toBe(true);
    expect(mocks.setQueuePanelOpen).toHaveBeenCalledWith(true);
  });

  it('/f8 opens the process list', () => {
    expect(runChatSlashCommand(makeOptions({ raw: '/f8' }))).toBe(true);
    expect(mocks.setProcessMonitorOpen).toHaveBeenCalledWith(true);
  });

  it('/f9 requests the goal state', () => {
    const opts = makeOptions({ raw: '/f9' });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(opts.client?.send).toHaveBeenCalledWith({ type: 'goal.get' });
    expect(mocks.setDockSection).toHaveBeenCalledWith('goal-state');
  });

  it('/f10 lists sessions with the documented cap', () => {
    const opts = makeOptions({ raw: '/f10' });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(opts.ws.listSessions).toHaveBeenCalledWith(50);
  });

  it('/f1 returns to the session panel', () => {
    expect(runChatSlashCommand(makeOptions({ raw: '/f1' }))).toBe(true);
  });

  it('/f11 and /f12 route to the office map and the statusline picker', () => {
    expect(runChatSlashCommand(makeOptions({ raw: '/f11' }))).toBe(true);
    expect(runChatSlashCommand(makeOptions({ raw: '/f12' }))).toBe(true);
    expect(mocks.setDockCustomizeOpen).toHaveBeenCalledWith(true);
  });
});

describe('runChatSlashCommand — misc view routing', () => {
  it('/collab reveals the collab dock', () => {
    expect(runChatSlashCommand(makeOptions({ raw: '/collab' }))).toBe(true);
    expect(mocks.setDockSection).toHaveBeenCalledWith('collab');
  });

  it.each(['/worktree', '/worktrees'])('%s reveals the worktrees dock', (raw) => {
    expect(runChatSlashCommand(makeOptions({ raw }))).toBe(true);
    expect(mocks.setDockSection).toHaveBeenCalledWith('worktrees');
  });

  it('/fleet opens the fleet monitor', () => {
    expect(runChatSlashCommand(makeOptions({ raw: '/fleet' }))).toBe(true);
    expect(mocks.setFleetMonitorOpen).toHaveBeenCalledWith(true);
  });

  it('/agents opens the agents monitor', () => {
    expect(runChatSlashCommand(makeOptions({ raw: '/agents' }))).toBe(true);
    expect(mocks.setAgentsMonitorOpen).toHaveBeenCalledWith(true);
  });

  it.each(['/load', '/resume'])('%s lists recent sessions', (raw) => {
    const opts = makeOptions({ raw });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(opts.ws.listSessions).toHaveBeenCalledWith(50);
  });

  it.each(['/interrupt', '/abort', '/stop', '/int'])('%s aborts the run', (raw) => {
    const opts = makeOptions({ raw });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(opts.sendAbort).toHaveBeenCalled();
    expect(opts.setLoading).toHaveBeenCalledWith(false);
  });

  it('/plan requests the plan and focuses its tab', () => {
    const opts = makeOptions({ raw: '/plan' });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(opts.ws.getPlan).toHaveBeenCalled();
    expect(mocks.setWorkDashboardTab).toHaveBeenCalledWith('plan');
  });

  it('/export downloads the transcript and confirms', () => {
    const opts = makeOptions({ raw: '/export' });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(opts.addMessage).toHaveBeenCalledWith(
      expect.objectContaining({ content: expect.stringContaining('exported') }),
    );
  });

  it('/enhance reports the toggled state', () => {
    const opts = makeOptions({ raw: '/enhance' });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(opts.toggleRefineEnabled).toHaveBeenCalled();
    // The mocked store reports refineEnabled: false, so the toggle enables it.
    expect(opts.addMessage).toHaveBeenCalledWith(
      expect.objectContaining({ content: 'Prompt refinement enabled.' }),
    );
  });

  it.each(['/suggest', '/next-steps'])('%s asks the agent for follow-ups', (raw) => {
    const opts = makeOptions({ raw });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(opts.sendMsg).toHaveBeenCalledWith(expect.stringContaining('Suggest exact prompt'));
  });

  it.each(['/prompt', '/prompts'])('%s opens the prompt library', (raw) => {
    expect(runChatSlashCommand(makeOptions({ raw }))).toBe(true);
    expect(mocks.setPromptLibraryOpen).toHaveBeenCalledWith(true);
  });

  describe('Proof-Driven Hunt slash commands (/bughunt, /sechunt, /racehunt, /debloat, /uipolish, /typehunt, /testgap)', () => {
    it.each([
      ['/bughunt', 'proof-driven-bug-hunter', undefined],
      ['/sechunt', 'proof-driven-security-hardener', 'sechunt'],
      ['/secproof', 'proof-driven-security-hardener', 'sechunt'],
      ['/racehunt', 'proof-driven-race-leak-hunter', 'racehunt'],
      ['/leakhunt', 'proof-driven-race-leak-hunter', 'racehunt'],
      ['/flakehunt', 'proof-driven-race-leak-hunter', 'racehunt'],
      ['/debloat', 'proof-driven-dead-code-excisor', 'debloat'],
      ['/deadcode', 'proof-driven-dead-code-excisor', 'debloat'],
      ['/excise', 'proof-driven-dead-code-excisor', 'debloat'],
      ['/uipolish', 'proof-driven-ui-a11y-ratchet', 'uipolish'],
      ['/a11yhunt', 'proof-driven-ui-a11y-ratchet', 'uipolish'],
      ['/uihunt', 'proof-driven-ui-a11y-ratchet', 'uipolish'],
      ['/typehunt', 'proof-driven-type-boundary-guard', 'typehunt'],
      ['/boundaryhunt', 'proof-driven-type-boundary-guard', 'typehunt'],
      ['/testgap', 'proof-driven-blind-spot-tester', 'testgap'],
      ['/covhunt', 'proof-driven-blind-spot-tester', 'testgap'],
      ['/invarianthunt', 'proof-driven-blind-spot-tester', 'testgap'],
    ] as const)(
      '%s requests builtin prompt %s and records run state',
      (cmd, slug, expectedMode) => {
        const opts = makeOptions({
          raw: `${cmd} --rounds 3 packages/core`,
          sessionId: 'sess-hunt',
        });
        expect(runChatSlashCommand(opts)).toBe(true);
        expect(opts.client?.send).toHaveBeenCalledWith({
          type: 'prompts.content',
          payload: { slug },
        });
        const activeRun = useBugHuntRunStore.getState().runs['sess-hunt'];
        expect(activeRun).toEqual({
          scope: 'packages/core',
          totalRounds: 3,
          currentRound: 1,
          requestId: null,
          ...(expectedMode ? { mode: expectedMode } : {}),
        });
      },
    );

    it('stops an active hunt after the current round on /<cmd> stop', () => {
      useBugHuntRunStore.getState().start('sess-hunt', {
        scope: 'packages/webui',
        totalRounds: 4,
        currentRound: 2,
        requestId: 'req-2',
        mode: 'sechunt',
      });
      const opts = makeOptions({ raw: '/sechunt stop', sessionId: 'sess-hunt' });
      expect(runChatSlashCommand(opts)).toBe(true);
      expect(useBugHuntRunStore.getState().runs['sess-hunt']).toBeUndefined();
      expect(opts.addMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          role: 'assistant',
          content: expect.stringContaining(
            'Stopping **Proof-Driven Security Hardener** after round 2/4 finishes.',
          ),
        }),
      );
    });

    it('rejects out-of-range --rounds values in WebUI', () => {
      const opts = makeOptions({ raw: '/debloat --rounds 99 src', sessionId: 'sess-hunt' });
      expect(runChatSlashCommand(opts)).toBe(true);
      expect(opts.client?.send).not.toHaveBeenCalled();
      expect(opts.addMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          role: 'assistant',
          content: expect.stringContaining('Usage: `/debloat [--rounds 1..10] [scope]`'),
        }),
      );
    });
  });
});

describe('/tribunal', () => {
  function tribunalOptions(raw: string) {
    const send = vi.fn(() => true);
    const addMessage = vi.fn();
    const base = makeOptions();
    // Typed against the routing contract: a drift in the client's `on`/`send` shape fails here
    // instead of passing behind a cast.
    const client: SlashRoutingFixtureOptions['client'] = {
      ...base.client,
      on: vi.fn(() => () => {}),
      send,
    };
    const options = makeOptions({ raw, addMessage, client });
    return { options, send, addMessage };
  }

  it('submits the review to the engine, never to the model, without claiming it started', () => {
    const { options, send, addMessage } = tribunalOptions('/tribunal main..HEAD --plausible');
    expect(runChatSlashCommand(options)).toBe(true);
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'command.run',
        payload: expect.objectContaining({ name: 'tribunal', args: 'main..HEAD --plausible' }),
      }),
    );
    expect(options.sendMsg).not.toHaveBeenCalled();
    expect(addMessage.mock.calls).toEqual([
      [
        {
          role: 'assistant',
          content:
            '⚖️ Tribunal request submitted. Once the review begins, the reviewer and verifier usually take a few minutes.',
        },
      ],
    ]);
  });

  it('requests /tribunal help from the engine without announcing a review', () => {
    const { options, send, addMessage } = tribunalOptions('/tribunal help');
    expect(runChatSlashCommand(options)).toBe(true);
    expect(send).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        type: 'command.run',
        payload: expect.objectContaining({ name: 'tribunal', args: 'help' }),
      }),
    );
    expect(options.sendMsg).not.toHaveBeenCalled();
    expect(addMessage).not.toHaveBeenCalled();
  });

  it('reports only the connection error when the command frame is refused', () => {
    const { options, send, addMessage } = tribunalOptions('/tribunal HEAD');
    send.mockReturnValue(false);

    expect(runChatSlashCommand(options)).toBe(true);
    expect(send).toHaveBeenCalledTimes(1);
    expect(options.sendMsg).not.toHaveBeenCalled();
    expect(addMessage.mock.calls).toEqual([
      [{ role: 'assistant', content: '⚠️ /tribunal was not sent: the connection is unavailable.' }],
    ]);
  });
});
