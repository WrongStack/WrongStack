import { beforeEach, describe, expect, it } from 'vitest';
import { makeOptions, mocks, runChatSlashCommand } from './slash-routing-fixture.js';

describe('runChatSlashCommand — agent/autonomy commands', () => {
  beforeEach(() => {
    mocks.setDockSection.mockClear();
    mocks.setWorkDashboardTab.mockClear();
    mocks.setDockCustomizeOpen.mockClear();
    mocks.setSidebarOpen.mockClear();
    mocks.selectActivity.mockClear();
    mocks.setFleetMonitorOpen.mockClear();
    mocks.setCurrentViewUI.mockClear();
  });

  it('/autonomy <mode> sends autonomy.switch stamped with the foreground session', () => {
    const opts = makeOptions({ raw: '/autonomy auto' });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(opts.client?.send).toHaveBeenCalledWith({
      type: 'autonomy.switch',
      payload: { mode: 'auto', sessionId: 'sess-fg' },
    });
  });

  it('/autonomy with no arg shows usage and does not send', () => {
    const opts = makeOptions({ raw: '/autonomy' });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(opts.client?.send).not.toHaveBeenCalled();
    expect(opts.addMessage).toHaveBeenCalledWith(
      expect.objectContaining({ content: expect.stringContaining('Usage') }),
    );
  });

  it('/autonomy with invalid mode is rejected', () => {
    const opts = makeOptions({ raw: '/autonomy turbo' });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(opts.client?.send).not.toHaveBeenCalled();
  });

  it('/goal with no args opens the goal view', () => {
    const opts = makeOptions({ raw: '/goal' });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(mocks.setCurrentViewUI).toHaveBeenCalledWith('goal');
  });

  it('/fleet opens the fleet monitor', () => {
    const opts = makeOptions({ raw: '/fleet' });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(mocks.setFleetMonitorOpen).toHaveBeenCalledWith(true);
  });

  it('/worktree opens the worktrees dock chip', () => {
    const opts = makeOptions({ raw: '/worktree' });
    expect(runChatSlashCommand(opts)).toBe(true);
    // Worktrees panel moved into the Changes side panel as a tab.
    expect(mocks.setChangesPanelTab).toHaveBeenCalledWith('worktrees');
    expect(mocks.selectActivity).toHaveBeenCalledWith('changes');
    expect(mocks.setDockSection).toHaveBeenCalledWith('worktrees');
  });

  it('/mode <name> sends mode.switch stamped with the foreground session', () => {
    const opts = makeOptions({ raw: '/mode plan' });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(opts.client?.send).toHaveBeenCalledWith({
      type: 'mode.switch',
      payload: { id: 'plan', sessionId: 'sess-fg' },
    });
  });

  it('/mode with no arg lists modes', () => {
    const opts = makeOptions({ raw: '/mode' });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(opts.client?.send).toHaveBeenCalledWith({ type: 'modes.list' });
  });

  it('/mcp lists servers and opens settings', () => {
    const opts = makeOptions({ raw: '/mcp' });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(opts.client?.send).toHaveBeenCalledWith({ type: 'mcp.list' });
    expect(mocks.setSidebarOpen).toHaveBeenCalledWith(false);
    expect(mocks.setCurrentViewUI).toHaveBeenCalledWith('settings');
  });

  it.each([
    ['/doctor', false],
    ['/doctor fix', true],
  ] as const)('%s runs Config Doctor with apply=%s', (raw, apply) => {
    const opts = makeOptions({ raw });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(opts.client?.send).toHaveBeenCalledWith({
      type: 'config.doctor',
      payload: { apply },
    });
  });

  it.each([
    ['/browser allow loopback', 'allow loopback'],
    ['/network allow localhost:5173', 'allow localhost:5173'],
    ['/browser', ''],
  ] as const)('%s runs on the host instead of reaching the model', (raw, args) => {
    const opts = makeOptions({ raw });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(opts.client?.send).toHaveBeenCalledWith({
      type: 'browser.policy',
      payload: { args, sessionId: 'sess-fg' },
    });
    expect(opts.sendMsg).not.toHaveBeenCalled();
  });

  it('/doctor rejects unsupported arguments', () => {
    const opts = makeOptions({ raw: '/doctor heal' });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(opts.client?.send).not.toHaveBeenCalled();
    expect(opts.addMessage).toHaveBeenCalledWith(
      expect.objectContaining({ content: expect.stringContaining('Usage') }),
    );
  });

  it('/mcp resources requests discovery without opening settings', () => {
    const opts = makeOptions({ raw: '/mcp resources docs --refresh' });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(opts.client?.send).toHaveBeenCalledWith({
      type: 'mcp.resources',
      payload: { name: 'docs', refresh: true },
    });
    expect(mocks.setCurrentViewUI).not.toHaveBeenCalledWith('settings');
  });

  it('/mcp prompts requests prompt discovery', () => {
    const opts = makeOptions({ raw: '/mcp prompts docs' });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(opts.client?.send).toHaveBeenCalledWith({
      type: 'mcp.prompts',
      payload: { name: 'docs', refresh: false },
    });
  });

  it('/mcp read explicitly requests one resource', () => {
    const opts = makeOptions({ raw: '/mcp read docs repo://guide' });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(opts.client?.send).toHaveBeenCalledWith({
      type: 'mcp.resource.read',
      payload: { name: 'docs', uri: 'repo://guide' },
    });
  });

  it('/mcp get parses prompt arguments', () => {
    const opts = makeOptions({ raw: '/mcp get docs review target=src/' });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(opts.client?.send).toHaveBeenCalledWith({
      type: 'mcp.prompt.get',
      payload: { name: 'docs', prompt: 'review', arguments: { target: 'src/' } },
    });
  });

  it('/mcp tools lists a server tools', () => {
    const opts = makeOptions({ raw: '/mcp tools docs' });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(opts.client?.send).toHaveBeenCalledWith({
      type: 'mcp.tools',
      payload: { name: 'docs' },
    });
  });

  it('/mcp call runs a tool with its JSON input, and refuses input that is not an object', () => {
    const opts = makeOptions({ raw: '/mcp call docs search {"query": "a b"}' });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(opts.client?.send).toHaveBeenCalledWith({
      type: 'mcp.tool.call',
      payload: expect.objectContaining({ name: 'docs', tool: 'search', input: { query: 'a b' } }),
    });
    const bad = makeOptions({ raw: '/mcp call docs search [1]' });
    expect(runChatSlashCommand(bad)).toBe(true);
    expect(bad.client?.send).not.toHaveBeenCalled();
  });

  it('/mcp get rejects malformed arguments locally', () => {
    const opts = makeOptions({ raw: '/mcp get docs review malformed' });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(opts.client?.send).not.toHaveBeenCalled();
    expect(opts.addMessage).toHaveBeenCalledWith(
      expect.objectContaining({ content: expect.stringContaining('key=value') }),
    );
  });

  it('/working-dir <path> sends working_dir.set', () => {
    const opts = makeOptions({ raw: '/working-dir /tmp/x' });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(opts.client?.send).toHaveBeenCalledWith({
      type: 'working_dir.set',
      payload: { path: '/tmp/x' },
    });
  });

  it('/working-dir with no arg shows current cwd', () => {
    const opts = makeOptions({ raw: '/working-dir' });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(opts.client?.send).not.toHaveBeenCalled();
    expect(opts.addMessage).toHaveBeenCalledWith(
      expect.objectContaining({ content: expect.stringContaining('/work/proj') }),
    );
  });

  it('/goal start <title> sends goal.start and opens the view', () => {
    const opts = makeOptions({ raw: '/goal start Build the thing' });
    runChatSlashCommand(opts);
    expect(opts.client?.send).toHaveBeenCalledWith({
      type: 'goal.start',
      payload: expect.objectContaining({ title: 'Build the thing', goalId: expect.any(String) }),
    });
    expect(mocks.setCurrentViewUI).toHaveBeenCalledWith('goal');
  });

  // Typed text can come from a suggestion of the model: it must never merge.
  it.each(['merge', 'review', 'pr', 'merge goal-1'])('/goal %s only opens the goal view', (sub) => {
    const opts = makeOptions({ raw: `/goal ${sub}` });
    expect(runChatSlashCommand(opts)).toBe(true);
    const sent = vi.mocked(opts.client!.send!).mock.calls.map(([message]) => message.type);
    expect(sent.filter((type) => type !== 'goal.status')).toEqual([]);
    expect(mocks.setCurrentViewUI).toHaveBeenCalledWith('goal');
  });

  it.each([
    ['pause', 'goal-state.pause'],
    ['resume', 'goal-state.resume'],
    ['stop', 'goal.stop'],
  ] as const)('/goal %s sends %s when no phase run is active', (sub, type) => {
    const opts = makeOptions({ raw: `/goal ${sub}` });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(opts.client?.send).toHaveBeenCalledWith({ type, payload: {} });
  });

  // `/goal-state` is advertised in SLASH_COMMANDS and documented in docs/slash/goal-state.md as
  // the mission-state route; without a case it was submitted to the model as prose.
  it('/goal-state shows the mission state and opens the goal-state chip', () => {
    const opts = makeOptions({ raw: '/goal-state' });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(opts.client?.send).toHaveBeenCalledWith({ type: 'goal-state.get' });
    expect(mocks.setDockSection).toHaveBeenCalledWith('goal-state');
  });

  it('/goal-state clear reaches the mission router instead of the model', () => {
    const opts = makeOptions({ raw: '/goal-state clear' });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(opts.client?.send).toHaveBeenCalledWith({ type: 'goal-state.clear', payload: {} });
  });

  it('/review sends a review prompt to the agent', () => {
    const opts = makeOptions({ raw: '/review' });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(opts.sendMsg).toHaveBeenCalledWith(expect.stringContaining('git diff'));
  });

  it('/review <focus> includes the focus in the prompt', () => {
    const opts = makeOptions({ raw: '/review security' });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(opts.sendMsg).toHaveBeenCalledWith(expect.stringContaining('security'));
  });

  it('/fix <error> sends a diagnose-and-fix prompt', () => {
    const opts = makeOptions({ raw: '/fix TypeError: x is undefined' });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(opts.sendMsg).toHaveBeenCalledWith(expect.stringContaining('TypeError: x is undefined'));
  });

  it('/fix accepts multiline arguments such as appended file-reference contracts', () => {
    const opts = makeOptions({
      raw: '/fix\n\n@src/large.ts\n\n[File reference contract]\nRead until EOF.',
    });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(opts.sendMsg).toHaveBeenCalledWith(
      expect.stringContaining('@src/large.ts\n\n[File reference contract]\nRead until EOF.'),
    );
  });

  it('/fix with no arg targets the latest failure', () => {
    const opts = makeOptions({ raw: '/fix' });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(opts.sendMsg).toHaveBeenCalledWith(expect.stringContaining('most recent error'));
  });

  it('/terminal opens the integrated terminal', () => {
    const opts = makeOptions({ raw: '/terminal' });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(mocks.setTerminalOpen).toHaveBeenCalledWith(true);
  });
});

describe('runChatSlashCommand — case insensitivity', () => {
  it('treats /CLEAR same as /clear', () => {
    const opts = makeOptions({ raw: '/CLEAR' });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(opts.clearMessages).toHaveBeenCalledTimes(1);
  });

  it('treats /Tools same as /tools', () => {
    const opts = makeOptions({ raw: '/Tools' });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(opts.ws.listTools).toHaveBeenCalledTimes(1);
  });
});

// ── Coverage completion pass (2026-07-29) ───────────────────────────────────
// The blocks below close the branches `need-tests.md` still listed as
// uncovered: /brain, /autonomy, /goal, /working-dir, /todos, /f<N> panel
// dispatch, and the small view-routing commands.

describe('runChatSlashCommand — /brain', () => {
  it('requests status with no sub-command', () => {
    const opts = makeOptions({ raw: '/brain' });
    expect(runChatSlashCommand(opts)).toBe(true);
    // Stamped: the Brain's decision log is filtered to the asking session,
    // and its reply is addressed back to that tab's lane.
    expect(opts.client?.send).toHaveBeenCalledWith({
      type: 'brain.status',
      payload: { sessionId: 'sess-fg' },
    });
  });

  it('requests status for an unrecognised sub-command', () => {
    const opts = makeOptions({ raw: '/brain wibble' });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(opts.client?.send).toHaveBeenCalledWith({
      type: 'brain.status',
      payload: { sessionId: 'sess-fg' },
    });
  });

  it.each(['off', 'low', 'medium', 'high', 'all'])('sets the risk ceiling to %s', (level) => {
    const opts = makeOptions({ raw: `/brain risk ${level}` });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(opts.client?.send).toHaveBeenCalledWith({
      type: 'brain.risk',
      payload: { level, sessionId: 'sess-fg' },
    });
    expect(opts.addMessage).toHaveBeenCalledWith(
      expect.objectContaining({ content: expect.stringContaining(`**${level}**`) }),
    );
  });

  it('lowercases the level', () => {
    const opts = makeOptions({ raw: '/brain RISK HIGH' });
    runChatSlashCommand(opts);
    expect(opts.client?.send).toHaveBeenCalledWith({
      type: 'brain.risk',
      payload: { level: 'high', sessionId: 'sess-fg' },
    });
  });

  it('prints usage when the level is missing', () => {
    const opts = makeOptions({ raw: '/brain risk' });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(opts.addMessage).toHaveBeenCalledWith(
      expect.objectContaining({ content: expect.stringContaining('Usage:') }),
    );
    expect(opts.client?.send).not.toHaveBeenCalled();
  });

  it('rejects an unknown level without sending', () => {
    const opts = makeOptions({ raw: '/brain risk extreme' });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(opts.addMessage).toHaveBeenCalledWith(
      expect.objectContaining({ content: expect.stringContaining('Unknown risk level') }),
    );
    expect(opts.client?.send).not.toHaveBeenCalled();
  });

  it('forwards a question to the Brain', () => {
    const opts = makeOptions({ raw: '/brain ask should I ship this?' });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(opts.client?.send).toHaveBeenCalledWith({
      type: 'brain.ask',
      payload: { question: 'should I ship this?', sessionId: 'sess-fg' },
    });
  });

  it('prints usage for an empty question', () => {
    const opts = makeOptions({ raw: '/brain ask' });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(opts.addMessage).toHaveBeenCalledWith(
      expect.objectContaining({ content: expect.stringContaining('/brain ask') }),
    );
    expect(opts.client?.send).not.toHaveBeenCalled();
  });
});

describe('runChatSlashCommand — /autonomy', () => {
  it.each(['off', 'suggest', 'auto', 'eternal', 'eternal-parallel'])('switches to %s', (mode) => {
    const opts = makeOptions({ raw: `/autonomy ${mode}` });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(opts.client?.send).toHaveBeenCalledWith({
      type: 'autonomy.switch',
      payload: { mode, sessionId: 'sess-fg' },
    });
  });

  it('prints usage with no mode', () => {
    const opts = makeOptions({ raw: '/autonomy' });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(opts.addMessage).toHaveBeenCalledWith(
      expect.objectContaining({ content: expect.stringContaining('Usage:') }),
    );
    expect(opts.client?.send).not.toHaveBeenCalled();
  });

  it('rejects an unknown mode', () => {
    const opts = makeOptions({ raw: '/autonomy yolo' });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(opts.addMessage).toHaveBeenCalledWith(
      expect.objectContaining({ content: expect.stringContaining('Unknown autonomy mode') }),
    );
    expect(opts.client?.send).not.toHaveBeenCalled();
  });

  it('is case-insensitive about the mode', () => {
    const opts = makeOptions({ raw: '/autonomy ETERNAL' });
    runChatSlashCommand(opts);
    expect(opts.client?.send).toHaveBeenCalledWith({
      type: 'autonomy.switch',
      payload: { mode: 'eternal', sessionId: 'sess-fg' },
    });
  });
});

describe('runChatSlashCommand — /goal', () => {
  it('opens the goal view with no sub-command', () => {
    const opts = makeOptions({ raw: '/goal' });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(opts.client?.send).not.toHaveBeenCalled();
  });

  it('starts a goal with a title', () => {
    const opts = makeOptions({ raw: '/goal start Ship the thing' });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(opts.client?.send).toHaveBeenCalledWith({
      type: 'goal.start',
      payload: expect.objectContaining({ title: 'Ship the thing', goalId: expect.any(String) }),
    });
  });

  it('prints usage when start has no title', () => {
    const opts = makeOptions({ raw: '/goal start' });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(opts.addMessage).toHaveBeenCalledWith(
      expect.objectContaining({ content: expect.stringContaining('/goal start') }),
    );
    expect(opts.client?.send).not.toHaveBeenCalled();
  });

  it.each([
    ['pause', 'goal-state.pause'],
    ['resume', 'goal-state.resume'],
    ['stop', 'goal.stop'],
  ])('%s sends %s', (sub, type) => {
    const opts = makeOptions({ raw: `/goal ${sub}` });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(opts.client?.send).toHaveBeenCalledWith({ type, payload: {} });
  });

  it('treats free text as a persistent mission', () => {
    const opts = makeOptions({ raw: '/goal wibble' });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(opts.client?.send).toHaveBeenCalledWith({
      type: 'goal-state.set',
      payload: { goal: 'wibble', sessionId: 'sess-fg' },
    });
  });

  it.each([
    ['save', 'goal.save'],
    ['list', 'goal.list'],
  ])('routes /goal %s without replacing the mission', (sub, type) => {
    const opts = makeOptions({ raw: `/goal ${sub}` });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(opts.client?.send).toHaveBeenCalledWith({ type, payload: {} });
    expect(opts.client?.send).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: 'goal-state.set' }),
    );
  });

  it('loads a saved run by title and can request resume', () => {
    const opts = makeOptions({ raw: '/goal load --resume Build auth' });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(opts.client?.send).toHaveBeenCalledWith({
      type: 'goal.load',
      payload: { query: 'Build auth', resume: true },
    });
  });

  it('resumes a stopped phase graph instead of the persistent mission', () => {
    mocks.goalRunState.status = 'stopped';
    mocks.goalRunState.graphId = 'saved-graph';
    const opts = makeOptions({ raw: '/goal resume' });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(opts.client?.send).toHaveBeenCalledWith({
      type: 'goal.resume',
      payload: { graphId: 'saved-graph', goalId: 'saved-graph' },
    });
  });

  it('routes /goal refine without replacing the mission', () => {
    const opts = makeOptions({ raw: '/goal refine' });
    expect(runChatSlashCommand(opts)).toBe(true);
    expect(opts.client?.send).toHaveBeenCalledWith({
      type: 'goal-state.refine',
      payload: { sessionId: 'sess-fg' },
    });
    expect(opts.client?.send).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: 'goal-state.set' }),
    );
  });
});
