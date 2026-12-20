import { describe, expect, it } from 'vitest';
import { wsToVizEvent } from '../../src/stores/viz-store';

describe('wsToVizEvent', () => {
  it('handles provider.text_delta', () => {
    const result = wsToVizEvent('provider.text_delta', { text: 'Hello world' });
    expect(result?.kind).toBe('provider:delta');
    expect(result?.source).toBe('provider');
    expect(result?.target).toBe('leader');
    expect(result?.magnitude).toBe(11);
    expect(result?.color).toBe('hsl(var(--info))');
  });

  it('handles provider.response', () => {
    const result = wsToVizEvent('provider.response', {
      usage: { input: 1000, output: 500, cacheRead: 100, cacheWrite: 50 },
    });
    expect(result?.kind).toBe('provider:response');
    expect(result?.label).toBe('1,000 in / 500 out');
    expect(result?.magnitude).toBe(1500);
  });

  it('handles tool.started', () => {
    const result = wsToVizEvent('tool.started', { name: 'bash' });
    expect(result?.kind).toBe('tool:started');
    expect(result?.source).toBe('bash');
    expect(result?.color).toBe('hsl(var(--warning))');
    expect(result?.flowGroup).toBe('tool:bash');
  });

  it('handles tool.executed with ok=true', () => {
    const result = wsToVizEvent('tool.executed', { name: 'read', ok: true, durationMs: 150 });
    expect(result?.kind).toBe('tool:executed');
    expect(result?.label).toBe('read ✓ (150ms)');
    expect(result?.color).toBe('hsl(var(--warning))');
  });

  it('handles tool.executed with ok=false', () => {
    const result = wsToVizEvent('tool.executed', { name: 'read', ok: false, durationMs: 50 });
    expect(result?.kind).toBe('tool:executed');
    expect(result?.label).toBe('read ✗ (50ms)');
    expect(result?.color).toBe('hsl(var(--destructive))'); // error color
  });

  it('handles subagent.event spawned', () => {
    const result = wsToVizEvent('subagent.event', {
      kind: 'spawned',
      subagentId: 'agent-42',
      name: 'Worker',
    });
    expect(result?.kind).toBe('agent:spawned');
    expect(result?.source).toBe('agent-42');
    expect(result?.label).toBe('Worker spawned');
    expect(result?.flowGroup).toBe('agent:agent-42');
  });

  it('handles subagent.event tool_executed', () => {
    const result = wsToVizEvent('subagent.event', {
      kind: 'tool_executed',
      subagentId: 'a1',
      toolName: 'write',
      ok: true,
      durationMs: 200,
    });
    expect(result?.kind).toBe('agent:tool');
    expect(result?.source).toBe('a1');
    expect(result?.target).toBe('write');
    expect(result?.magnitude).toBe(200);
  });

  it('handles subagent.event task_completed success', () => {
    const result = wsToVizEvent('subagent.event', {
      kind: 'task_completed',
      subagentId: 'a1',
      name: 'Worker',
      status: 'success',
    });
    expect(result?.kind).toBe('agent:status');
    expect(result?.color).toBe('hsl(var(--success))'); // green
  });

  it('handles subagent.event task_completed failure', () => {
    const result = wsToVizEvent('subagent.event', {
      kind: 'task_completed',
      subagentId: 'a1',
      name: 'Worker',
      status: 'failed',
    });
    expect(result?.color).toBe('hsl(var(--destructive))'); // error
  });

  it('handles subagent.event ctx_pct', () => {
    const result = wsToVizEvent('subagent.event', {
      kind: 'ctx_pct',
      subagentId: 'a1',
      load: 0.75,
      tokens: 80000,
    });
    expect(result?.kind).toBe('agent:ctx');
    expect(result?.label).toBe('ctx 75%');
    expect(result?.magnitude).toBe(80000);
  });

  it('caps subagent.event ctx_pct labels at 100%', () => {
    const result = wsToVizEvent('subagent.event', {
      kind: 'ctx_pct',
      subagentId: 'a1',
      load: 1.5,
      tokens: 150000,
    });
    expect(result?.label).toBe('ctx 100%');
  });

  it('handles subagent.event iteration_summary', () => {
    const result = wsToVizEvent('subagent.event', {
      kind: 'iteration_summary',
      subagentId: 'a1',
      partialText: 'Writing tests...',
      costUsd: 0.05,
    });
    expect(result?.kind).toBe('agent:text');
    expect(result?.magnitude).toBe(0.05);
  });

  it('handles subagent.event budget_extended', () => {
    const result = wsToVizEvent('subagent.event', {
      kind: 'budget_extended',
      subagentId: 'a1',
      name: 'Worker',
      totalExtensions: 3,
    });
    expect(result?.kind).toBe('budget:extended');
    expect(result?.magnitude).toBe(3);
  });

  it('handles mailbox.event sent', () => {
    const result = wsToVizEvent('mailbox.event', {
      event: 'mailbox.sent',
      from: 'leader',
      to: 'sub-1',
      subject: 'Start task',
    });
    expect(result?.kind).toBe('mailbox:send');
    expect(result?.source).toBe('leader');
    expect(result?.target).toBe('sub-1');
    expect(result?.label).toBe('Start task');
  });

  it('handles mailbox.event delivered', () => {
    const result = wsToVizEvent('mailbox.event', {
      event: 'mailbox.delivered',
      from: 'leader',
      to: 'sub-1',
    });
    expect(result?.kind).toBe('mailbox:deliver');
    expect(result?.source).toBe('leader');
  });

  it('reads the mailbox send event the mailbox actually emits as a send', () => {
    const result = wsToVizEvent('mailbox.event', {
      event: 'mailbox.message_sent',
      from: 'leader',
      to: 'sub-1',
      subject: 'Result',
    });
    expect(result).toMatchObject({ kind: 'mailbox:send', source: 'leader', label: 'Result' });
  });

  it('makes no activity entry for mailbox heartbeats', () => {
    expect(
      wsToVizEvent('mailbox.event', { event: 'mailbox.agent_heartbeat', agentId: 'a' }),
    ).toBeNull();
    expect(wsToVizEvent('mailbox.event', { event: 'mailbox.client_heartbeat' })).toBeNull();
  });

  it('handles iteration.started', () => {
    const result = wsToVizEvent('iteration.started', { index: 3 });
    expect(result?.kind).toBe('iteration:start');
    expect(result?.label).toBe('Iteration 3');
    expect(result?.magnitude).toBe(3);
  });

  it('handles error', () => {
    const result = wsToVizEvent('error', { message: 'Connection failed', phase: 'network' });
    expect(result?.kind).toBe('error');
    expect(result?.label).toBe('Connection failed');
    expect(result?.color).toBe('hsl(var(--destructive))');
  });

  it('handles context.compacted', () => {
    const result = wsToVizEvent('context.compacted', { saved: 4200 });
    expect(result?.kind).toBe('context:compacted');
    expect(result?.label).toBe('Compacted: 4,200 tokens');
    expect(result?.magnitude).toBe(4200);
  });

  it('handles context.repaired', () => {
    const result = wsToVizEvent('context.repaired', { removedMessages: 12 });
    expect(result?.kind).toBe('context:repaired');
    expect(result?.label).toBe('Repaired: 12 msgs');
    expect(result?.magnitude).toBe(12);
  });

  it('handles session.start', () => {
    const result = wsToVizEvent('session.start', {
      sessionId: 'sess_abc123',
      projectName: 'MyApp',
    });
    expect(result?.kind).toBe('session:start');
    expect(result?.label).toBe('MyApp');
  });

  it('handles sessions.status_update', () => {
    const result = wsToVizEvent('sessions.status_update', {
      sessions: [{ id: 's1' }, { id: 's2' }],
    });
    expect(result?.kind).toBe('fleet:snapshot');
    expect(result?.label).toBe('2 session(s)');
    expect(result?.magnitude).toBe(2);
  });

  it('returns null for unknown wsType', () => {
    const result = wsToVizEvent('unknown.event', {});
    expect(result).toBeNull();
  });

  it('returns null for unknown subagent.event kind', () => {
    const result = wsToVizEvent('subagent.event', { kind: 'unknown_kind', subagentId: 'a1' });
    expect(result).toBeNull();
  });

  it('handles missing optional fields gracefully', () => {
    const result = wsToVizEvent('provider.response', {});
    expect(result?.kind).toBe('provider:response');
    expect(result?.label).toBe('0 in / 0 out');
    expect(result?.magnitude).toBe(0);
  });

  it('truncates long text in provider:delta', () => {
    const longText = 'a'.repeat(100);
    const result = wsToVizEvent('provider.text_delta', { text: longText });
    expect(result?.label).toHaveLength(60);
    expect(result?.magnitude).toBe(100);
  });
});
