import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EventBus } from '@wrongstack/contracts/kernel';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  type AgoraReport,
  type AgoraReportTransport,
  AgoraStateReporter,
  closeHostReportsOnStop,
  deliverAgoraMail,
  installHostStateReports,
  notifyAckSender,
  refusalLog,
  reportLine,
  resumableSessionId,
  socketTransport,
  transportFor,
} from '../src/agora/host-report.js';

const servers: Server[] = [];
afterEach(async () => {
  await Promise.all(
    servers.splice(0).map((server) => new Promise((resolve) => server.close(resolve))),
  );
});

function channelPath(): string {
  const name = `wstack-agora-test-${randomUUID()}`;
  return process.platform === 'win32' ? `\\\\.\\pipe\\${name}` : join(tmpdir(), `${name}.sock`);
}

/** A node stand-in: reads the first line, answers one line, closes. */
async function fakeNode(answer: (line: string) => string) {
  const path = channelPath();
  const lines: string[] = [];
  const server = createServer((socket) => {
    let buffer = '';
    socket.setEncoding('utf8');
    socket.on('data', (chunk: string) => {
      buffer += chunk;
      const end = buffer.indexOf('\n');
      if (end === -1) return;
      const line = buffer.slice(0, end);
      lines.push(line);
      socket.end(`${answer(line)}\n`);
    });
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(path, resolve));
  return { path, lines };
}

function recorder() {
  const sent: Array<AgoraReport & { seq: number }> = [];
  const transport: AgoraReportTransport = async (report) => {
    sent.push(report);
    return { accepted: true };
  };
  return { sent, transport };
}

describe('reportLine', () => {
  it('sends only the contract fields and drops values outside their alphabet', () => {
    const line = reportLine('tok', {
      state: 'idle',
      seq: 7,
      event: 'turn end',
      sessionId: 'C:\\sessions\\x',
    });
    expect(JSON.parse(line ?? '')).toEqual({
      jsonrpc: '2.0',
      id: 1,
      method: 'agora/report_state',
      params: { token: 'tok', state: 'idle', seq: 7 },
    });
    expect(
      JSON.parse(
        reportLine('tok', {
          state: 'working',
          seq: 8,
          event: 'turn_start',
          sessionId: 'sess_01A',
        }) ?? '',
      ).params,
    ).toEqual({
      token: 'tok',
      state: 'working',
      seq: 8,
      event: 'turn_start',
      session_id: 'sess_01A',
    });
  });

  it('refuses a line over 4 KiB', () => {
    expect(reportLine('t'.repeat(5000), { state: 'idle', seq: 1 })).toBeUndefined();
  });
});

describe('socketTransport', () => {
  it('writes one line and reads the answer, including mail', async () => {
    const node = await fakeNode(() =>
      JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        result: { accepted: true, mail: { say: 'context', count: 2 } },
      }),
    );
    const answer = await socketTransport(
      node.path,
      'tok',
    )({ state: 'idle', seq: 1, event: 'turn_end' });
    expect(answer).toEqual({ accepted: true, mail: { say: 'context', count: 2 } });
    expect(JSON.parse(node.lines[0] ?? '').params).toMatchObject({ token: 'tok', state: 'idle' });
  });

  it('reports a refusal with its reason', async () => {
    const node = await fakeNode(() =>
      JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        error: {
          code: -32001,
          message: 'refused',
          data: { code: 'agent.report_refused', reason: 'bad token' },
        },
      }),
    );
    const answer = await socketTransport(node.path, 'x')({ state: 'idle', seq: 1 });
    expect(answer).toEqual({ accepted: false, refused: 'bad token' });
  });

  it('resolves undefined, never throws, when nothing listens', async () => {
    await expect(
      socketTransport(channelPath(), 'tok')({ state: 'idle', seq: 1 }),
    ).resolves.toBeUndefined();
  });
});

describe('transportFor', () => {
  it('needs both handles; on Windows a pipe name or the agora command', () => {
    expect(transportFor({ source: 'flag' })).toBeUndefined();
    expect(transportFor({ source: 'env', socket: '/run/a.sock', token: 't' }, 'linux')).toBeTypeOf(
      'function',
    );
    expect(
      transportFor({ source: 'env', socket: 'C:\\agora\\a.sock', token: 't' }, 'win32'),
    ).toBeUndefined();
    expect(
      transportFor({ source: 'env', socket: '\\\\.\\pipe\\agora-1', token: 't' }, 'win32'),
    ).toBeTypeOf('function');
    expect(
      transportFor(
        { source: 'env', socket: 'C:\\agora\\a.sock', token: 't', agentBin: 'C:\\agora.exe' },
        'win32',
      ),
    ).toBeTypeOf('function');
  });
});

describe('AgoraStateReporter', () => {
  it('keeps order with a strictly rising seq even when the clock stands still', async () => {
    const { sent, transport } = recorder();
    const reporter = new AgoraStateReporter(transport, { now: () => 1_000, sleep: async () => {} });
    reporter.report({ state: 'working' });
    reporter.report({ state: 'blocked' });
    await reporter.close({ state: 'done', event: 'exit' });
    expect(sent.map((r) => r.state)).toEqual(['working', 'blocked', 'done']);
    expect(sent.map((r) => r.seq)).toEqual([1_000_000, 1_000_001, 1_000_002]);
  });

  it('spaces reports at least 50 ms apart (20 a second)', async () => {
    const { transport } = recorder();
    let clock = 0;
    const waits: number[] = [];
    const reporter = new AgoraStateReporter(transport, {
      now: () => clock,
      sleep: async (ms) => {
        waits.push(ms);
        clock += ms;
      },
    });
    reporter.report({ state: 'working' });
    reporter.report({ state: 'idle' });
    await reporter.close();
    expect(waits).toContain(50);
  });

  it('survives a throwing transport and drops reports after close', async () => {
    let calls = 0;
    const reporter = new AgoraStateReporter(
      async () => {
        calls++;
        throw new Error('boom');
      },
      { sleep: async () => {} },
    );
    reporter.report({ state: 'working' });
    await reporter.close({ state: 'done' });
    reporter.report({ state: 'idle' });
    expect(calls).toBe(2);
  });
});

describe('refusalLog', () => {
  it('logs each refusal reason once, with the event and session', async () => {
    const lines: string[] = [];
    const log = refusalLog((message) => lines.push(message));
    const reasons = ['session', 'session', undefined, 'token\u001b[2J'];
    const reporter = new AgoraStateReporter(
      async () => {
        const refused = reasons.shift();
        return refused ? { accepted: false, refused } : { accepted: true };
      },
      { sleep: async () => {}, onAnswer: log },
    );
    for (const event of ['turn_start', 'tool_end', 'tool_end', 'turn_end'])
      reporter.report({ state: 'working', event, sessionId: 'sess_B' });
    await reporter.close();
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain(
      'refused a state report: session (event turn_start, session sess_B)',
    );
    expect(lines[1]).toContain('token?');
    expect(lines[1]).not.toContain('\u001b');
  });
});

describe('installHostStateReports', () => {
  function setup() {
    const events = new EventBus();
    const { sent, transport } = recorder();
    const reporter = new AgoraStateReporter(transport, { sleep: async () => {} });
    let sessionId = 'sess_A';
    const reports = installHostStateReports({ events, reporter, sessionId: () => sessionId });
    return {
      events,
      sent,
      reports,
      switchTo: (id: string) => {
        sessionId = id;
      },
    };
  }

  it('reports start, turn, approval and exit in order with the session id', async () => {
    const { events, sent, reports } = setup();
    const ctx = {} as never;
    events.emit('agent.run.started', { sessionId: 'sess_A', ctx, model: 'm', at: '' });
    events.emit('tool.confirm_needed', {
      sessionId: 'sess_A',
      toolUseId: 'u1',
      resolve: () => {},
    } as never);
    events.emit('tool.confirm_resolved', {
      sessionId: 'sess_A',
      toolUseId: 'u1',
      toolName: 'bash',
      decision: 'yes',
      source: 'user',
    });
    events.emit('agent.run.completed', {
      sessionId: 'sess_A',
      ctx,
      status: 'done',
      iterations: 1,
      at: '',
      durationMs: 1,
    });
    await reports.close('exit');
    expect(sent.map((r) => [r.state, r.event, r.sessionId])).toEqual([
      ['idle', 'session_start', 'sess_A'],
      ['working', 'turn_start', 'sess_A'],
      ['blocked', 'approval_request', 'sess_A'],
      ['working', 'approval_resolved', 'sess_A'],
      ['idle', 'turn_end', 'sess_A'],
      ['done', 'exit', 'sess_A'],
    ]);
    const seqs = sent.map((r) => r.seq);
    expect([...seqs].sort((a, b) => a - b)).toEqual(seqs);
    expect(new Set(seqs).size).toBe(seqs.length);
  });

  it('reports prompt refinement as working and a failed one as blocked', async () => {
    const { events, sent, reports } = setup();
    const phase = (value: 'working' | 'waiting' | 'sent' | 'cancelled', sessionId = 'sess_A') =>
      events.emit('enhance.state', { sessionId, phase: value });
    phase('working', 'sess_other');
    phase('working');
    phase('waiting');
    phase('working');
    phase('sent');
    events.emit('agent.run.started', { sessionId: 'sess_A', ctx: {} as never, model: 'm', at: '' });
    events.emit('agent.run.completed', {
      sessionId: 'sess_A',
      ctx: {} as never,
      status: 'done',
      iterations: 1,
      at: '',
      durationMs: 1,
    });
    phase('working');
    phase('cancelled');
    await reports.close();
    expect(sent.map((r) => [r.state, r.event])).toEqual([
      ['idle', 'session_start'],
      ['working', 'refine_start'],
      ['blocked', 'refine_failed'],
      ['working', 'refine_start'],
      ['working', 'turn_start'],
      ['idle', 'turn_end'],
      ['working', 'refine_start'],
      ['idle', 'refine_end'],
      ['done', 'exit'],
    ]);
  });

  it('returns to idle when a refined prompt starts no turn', async () => {
    vi.useFakeTimers();
    try {
      const { events, sent, reports } = setup();
      events.emit('enhance.state', { sessionId: 'sess_A', phase: 'working' });
      events.emit('enhance.state', { sessionId: 'sess_A', phase: 'sent' });
      await vi.advanceTimersByTimeAsync(2_000);
      await reports.close();
      expect(sent.map((r) => r.event)).toEqual([
        'session_start',
        'refine_start',
        'refine_end',
        'exit',
      ]);
      expect(sent[2]?.state).toBe('idle');
    } finally {
      vi.useRealTimers();
    }
  });

  it('sends done once from a stop signal, which never returns through execute', async () => {
    const { sent, reports } = setup();
    await closeHostReportsOnStop();
    // The later close from execute's finally (if it runs at all) adds nothing.
    await reports.close('exit_error');
    await closeHostReportsOnStop();
    expect(sent.map((r) => [r.state, r.event])).toEqual([
      ['idle', 'session_start'],
      ['done', 'exit'],
    ]);
  });

  it('marks a failed turn with outcome failed on turn_end, and only then', async () => {
    const { events, sent, reports } = setup();
    const ctx = {} as never;
    for (const status of ['failed', 'done', 'aborted', 'max_iterations'] as const) {
      events.emit('agent.run.started', { sessionId: 'sess_A', ctx, model: 'm', at: '' });
      events.emit('agent.run.completed', {
        sessionId: 'sess_A',
        ctx,
        status,
        iterations: 1,
        at: '',
        durationMs: 1,
      });
    }
    await reports.close();
    const ends = sent.filter((r) => r.event === 'turn_end');
    expect(ends.map((r) => r.outcome)).toEqual(['failed', undefined, undefined, undefined]);
    expect(ends.map((r) => r.state)).toEqual(['idle', 'idle', 'idle', 'idle']);
    // On the wire only turn_end may carry it, and only the word `failed`.
    const wire = (report: AgoraReport & { seq: number }) =>
      JSON.parse(reportLine('tok', report) ?? '').params;
    expect(wire({ state: 'idle', seq: 1, event: 'turn_end', outcome: 'failed' })).toMatchObject({
      outcome: 'failed',
    });
    expect(
      wire({ state: 'idle', seq: 2, event: 'turn_start', outcome: 'failed' }),
    ).not.toHaveProperty('outcome');
    expect(wire({ state: 'idle', seq: 3, event: 'turn_end' })).not.toHaveProperty('outcome');
  });

  it('stays blocked at the end of a turn while an approval is open', async () => {
    const { events, sent, reports } = setup();
    const ctx = {} as never;
    events.emit('agent.run.started', { sessionId: 'sess_A', ctx, model: 'm', at: '' });
    events.emit('user.input_requested', {
      sessionId: 'sess_A',
      request: { id: 'f1', title: 't' },
      resolve: () => {},
    } as never);
    events.emit('agent.run.completed', {
      sessionId: 'sess_A',
      ctx,
      status: 'done',
      iterations: 1,
      at: '',
      durationMs: 1,
    });
    await reports.close();
    expect(sent.map((r) => r.state)).toEqual(['idle', 'working', 'blocked', 'blocked', 'done']);
  });

  it('ignores other sessions and reports a switched session as a new start', async () => {
    const { events, sent, reports, switchTo } = setup();
    events.emit('agent.run.started', {
      sessionId: 'sess_child',
      ctx: {} as never,
      model: 'm',
      at: '',
    });
    switchTo('sess_B');
    events.emit('session.started', { id: 'sess_B', sessionId: 'sess_B' });
    await reports.close();
    expect(sent.map((r) => [r.event, r.sessionId])).toEqual([
      ['session_start', 'sess_A'],
      ['session_start', 'sess_B'],
      ['exit', 'sess_B'],
    ]);
  });
});

describe('mid-turn reports', () => {
  it('reports a leader tool at most once a second, never a worker tool or idle', async () => {
    const events = new EventBus();
    const { sent, transport } = recorder();
    const reporter = new AgoraStateReporter(transport, { sleep: async () => {} });
    let clock = 0;
    const reports = installHostStateReports({
      events,
      reporter,
      sessionId: () => 'sess_A',
      now: () => clock,
    });
    const tool = (agentId: string) =>
      events.emit('tool.completed', {
        name: 'read',
        id: `t${clock}`,
        sessionId: 'sess_A',
        agentId,
        durationMs: 1,
        outputChars: 1,
      });
    tool('leader'); // idle: no turn running
    events.emit('agent.run.started', { sessionId: 'sess_A', ctx: {} as never, model: 'm', at: '' });
    tool('leader');
    clock = 500;
    tool('leader');
    tool('worker-1');
    clock = 1_200;
    tool('leader');
    await reports.close();
    expect(sent.map((r) => r.event)).toEqual([
      'session_start',
      'turn_start',
      'tool_end',
      'tool_end',
      'exit',
    ]);
  });
});

describe('deliverAgoraMail', () => {
  const line = (n: number) => `${n} unread`;
  function deliver(say: 'context' | 'block', event: string) {
    const notices: Array<{ sessionId: string; notice: Record<string, unknown> }> = [];
    deliverAgoraMail({
      mail: { say, count: 3 },
      report: { state: 'idle', event },
      sessionId: 'sess_A',
      line,
      now: () => 42,
      enqueue: (sessionId, notice) => notices.push({ sessionId, notice }),
    });
    return notices;
  }

  it('adds the fixed line to context without starting a turn', () => {
    expect(deliver('context', 'tool_end')).toEqual([
      {
        sessionId: 'sess_A',
        notice: { source: 'host', handle: 'agora-mail', title: '3 unread', seq: '42', wake: false },
      },
    ]);
  });

  it('continues after a turn only for block on turn_end', () => {
    expect(deliver('block', 'turn_end')[0]?.notice.wake).toBe(true);
    expect(deliver('block', 'tool_end')[0]?.notice.wake).toBe(false);
  });
});

describe('resumableSessionId', () => {
  it('drops the date folder so the id passes Agora and still resumes', () => {
    expect(resumableSessionId('2026-12-17/sess_01MA2')).toBe('sess_01MA2');
    expect(resumableSessionId('sess_01MA2')).toBe('sess_01MA2');
  });
});

describe('leader runs only', () => {
  it('ignores another agent run on the same bus, even with the leader session id', async () => {
    const events = new EventBus();
    const { sent, transport } = recorder();
    const leaderCtx = {};
    const reports = installHostStateReports({
      events,
      reporter: new AgoraStateReporter(transport, { sleep: async () => {} }),
      sessionId: () => 'sess_A',
      isLeaderRun: (ctx) => ctx === leaderCtx,
    });
    events.emit('agent.run.started', {
      sessionId: 'sess_A',
      ctx: leaderCtx as never,
      model: 'm',
      at: '',
    });
    events.emit('agent.run.completed', {
      sessionId: 'sess_A',
      ctx: {} as never,
      status: 'done',
      iterations: 1,
      at: '',
      durationMs: 1,
    });
    await reports.close();
    expect(sent.map((r) => r.state)).toEqual(['idle', 'working', 'done']);
  });
});

describe('notifyAckSender', () => {
  it('sends agora/notify_ack with the token and the outcome', async () => {
    const node = await fakeNode(() =>
      JSON.stringify({ jsonrpc: '2.0', id: 2, result: { accepted: true } }),
    );
    const send = notifyAckSender({ source: 'env', socket: node.path, token: 'tok' });
    await expect(
      send?.({ noticeId: 'n1', accepted: true, turnStarted: false, reason: 'busy' }),
    ).resolves.toBe(true);
    expect(JSON.parse(node.lines[0] ?? '')).toEqual({
      jsonrpc: '2.0',
      id: 2,
      method: 'agora/notify_ack',
      params: {
        token: 'tok',
        notice_id: 'n1',
        accepted: true,
        turn_started: false,
        reason: 'busy',
      },
    });
  });

  it('has no route without a socket, or on Windows without a pipe name', () => {
    expect(notifyAckSender({ source: 'flag' })).toBeUndefined();
    expect(
      notifyAckSender({ source: 'env', socket: 'C:\\a.sock', token: 't' }, 'win32'),
    ).toBeUndefined();
  });
});

describe('route fields (protocol v2)', () => {
  it('sends only plain provider/model/effort values', () => {
    const params = JSON.parse(
      reportLine('tok', {
        state: 'idle',
        seq: 1,
        route: { provider: 'anthropic', model: 'claude-opus-5-5@2026', effort: 'has space' },
      }) ?? '',
    ).params;
    expect(params).toMatchObject({ provider: 'anthropic', model: 'claude-opus-5-5@2026' });
    expect(params).not.toHaveProperty('effort');
    expect(
      JSON.parse(
        reportLine('tok', { state: 'idle', seq: 1, route: { model: 'x'.repeat(129) } }) ?? '',
      ).params,
    ).not.toHaveProperty('model');
  });

  function routed(initial: { provider?: string; model?: string; effort?: string } | undefined) {
    const events = new EventBus();
    const { sent, transport } = recorder();
    let route = initial;
    const reports = installHostStateReports({
      events,
      reporter: new AgoraStateReporter(transport, { sleep: async () => {} }),
      sessionId: () => 'sess_A',
      ...(initial ? { route: () => route } : {}),
    });
    return {
      events,
      sent,
      reports,
      set: (next: typeof initial) => {
        route = next;
      },
    };
  }

  it('reports the route at session start and again only when it changes', async () => {
    const t = routed({ provider: 'p1', model: 'm1', effort: 'high' });
    const ctx = {} as never;
    t.events.emit('agent.run.started', { sessionId: 'sess_A', ctx, model: 'm1', at: '' });
    t.set({ provider: 'p2', model: 'm2' });
    t.events.emit('provider.model_switched', {} as never);
    t.events.emit('provider.model_switched', {} as never);
    t.set({ provider: 'p2', model: 'm2', effort: 'low' });
    t.events.emit('agent.run.completed', {
      sessionId: 'sess_A',
      ctx,
      status: 'done',
      iterations: 1,
      at: '',
      durationMs: 1,
    });
    await t.reports.close();
    expect(t.sent.map((r) => [r.event, r.route])).toEqual([
      ['session_start', { provider: 'p1', model: 'm1', effort: 'high' }],
      ['turn_start', undefined],
      ['route_changed', { provider: 'p2', model: 'm2' }],
      ['turn_end', { provider: 'p2', model: 'm2', effort: 'low' }],
      ['exit', undefined],
    ]);
  });

  it('never sends route fields without the v2 getter', async () => {
    const t = routed(undefined);
    t.events.emit('provider.model_switched', {} as never);
    await t.reports.close();
    expect(t.sent.every((r) => r.route === undefined)).toBe(true);
    expect(t.sent.map((r) => r.event)).toEqual(['session_start', 'exit']);
  });
});
