import { createHash } from 'node:crypto';
import type { EventBus } from '@wrongstack/contracts/kernel';
import { describe, expect, it } from 'vitest';
import {
  consumeOsc7577Token,
  createProgramResumeReporter,
  encodeOsc7501Status,
  encodeOsc7577Clear,
  encodeOsc7577Resume,
  OSC7577_TOKEN_ENV,
  startProgramStatusReporter,
} from '../src/terminal-protocols.js';

function fakeStdout(isTTY = true) {
  const chunks: string[] = [];
  const stdout = {
    isTTY,
    write(chunk: string) {
      chunks.push(String(chunk));
      return true;
    },
  } as unknown as NodeJS.WriteStream;
  return { stdout, chunks };
}

function fakeEventBus() {
  const handlers = new Map<string, Set<(payload: unknown) => void>>();
  const bus = {
    on(event: string, fn: (payload: unknown) => void) {
      let set = handlers.get(event);
      if (!set) {
        set = new Set();
        handlers.set(event, set);
      }
      set.add(fn);
      return () => {
        set?.delete(fn);
      };
    },
    emit(event: string, payload?: unknown) {
      for (const fn of handlers.get(event) ?? []) fn(payload);
    },
  };
  return { bus: bus as unknown as EventBus, emit: bus.emit };
}

describe('OSC 7501 (Program Status Protocol)', () => {
  it('encodes state, blocked kind, sanitized app, and base64 msg', () => {
    const seq = encodeOsc7501Status({
      state: 'blocked',
      kind: 'permission',
      app: 'wrongstack cli!',
      msg: 'Approve write\nto src/a.ts?',
    });
    const expectedMsg = Buffer.from('Approve write to src/a.ts?', 'utf8').toString('base64');
    expect(seq).toBe(
      `\x1b]7501;state=blocked:kind=permission:app=wrongstack-cli-:msg=${expectedMsg}\x1b\\`,
    );
  });

  it('omits kind when state is not blocked', () => {
    const seq = encodeOsc7501Status({
      state: 'working',
      kind: 'permission',
      app: 'wrongstack',
    });
    expect(seq).toBe('\x1b]7501;state=working:app=wrongstack\x1b\\');
  });

  it('tracks EventBus transitions, deduplicates writes, and honors blocked overrides', () => {
    const { stdout, chunks } = fakeStdout(true);
    const { bus, emit } = fakeEventBus();
    const reporter = startProgramStatusReporter({ stdout, events: bus, env: {} });

    expect(chunks).toEqual(['\x1b]7501;state=idle:app=wrongstack\x1b\\']);

    emit('iteration.started');
    emit('provider.thinking_delta'); // same payload ("Thinking") -> deduplicated
    expect(chunks).toHaveLength(2);
    expect(chunks[1]).toContain('state=working:app=wrongstack:msg=');

    emit('tool.started', { name: 'bash' });
    expect(chunks).toHaveLength(3);
    expect(chunks[2]).toContain(Buffer.from('Running bash', 'utf8').toString('base64'));

    // Blocked state holds precedence over background events until cleared
    reporter.setBlocked('permission', 'Allow bash?');
    emit('provider.text_delta');
    emit('agent.run.completed');
    expect(chunks).toHaveLength(4);
    expect(chunks[3]).toContain('state=blocked:kind=permission');

    reporter.clearBlocked('working');
    expect(chunks).toHaveLength(5);
    expect(chunks[4]).toBe('\x1b]7501;state=working:app=wrongstack\x1b\\');

    reporter.stop();
    expect(chunks[chunks.length - 1]).toBe('\x1b]7501;state=idle:app=wrongstack\x1b\\');

    // No further emissions after stop()
    const countAfterStop = chunks.length;
    emit('iteration.started');
    expect(chunks).toHaveLength(countAfterStop);
  });

  it('is a no-op when WRONGSTACK_NO_OSC_STATUS=1 or stdout is not a TTY', () => {
    const a = fakeStdout(true);
    const { bus } = fakeEventBus();
    const r1 = startProgramStatusReporter({
      stdout: a.stdout,
      events: bus,
      env: { WRONGSTACK_NO_OSC_STATUS: '1' },
    });
    r1.setBlocked('question', 'Pick one');
    expect(a.chunks).toEqual([]);

    const b = fakeStdout(false);
    const r2 = startProgramStatusReporter({ stdout: b.stdout, events: bus, env: {} });
    r2.setBlocked('auth', 'Sign in');
    expect(b.chunks).toEqual([]);
  });

  it('automatically tracks tool.confirm_needed/resolved and mcp.server.auth_state events', () => {
    const { stdout, chunks } = fakeStdout(true);
    const { bus, emit } = fakeEventBus();
    const reporter = startProgramStatusReporter({ stdout, events: bus, env: {} });

    emit('tool.confirm_needed', { toolUseId: 'c1', tool: { name: 'bash' } });
    expect(chunks[chunks.length - 1]).toContain('state=blocked:kind=permission');
    expect(chunks[chunks.length - 1]).toContain(
      Buffer.from('Approve bash', 'utf8').toString('base64'),
    );

    // Second concurrent confirm stays queued; resolving c1 switches message to c2
    emit('tool.confirm_needed', { toolUseId: 'c2', tool: { name: 'write' } });
    emit('tool.confirm_resolved', { toolUseId: 'c1' });
    expect(chunks[chunks.length - 1]).toContain('state=blocked:kind=permission');
    expect(chunks[chunks.length - 1]).toContain(
      Buffer.from('Approve write', 'utf8').toString('base64'),
    );

    // Resolving c2 returns to working
    emit('tool.confirm_resolved', { toolUseId: 'c2' });
    expect(chunks[chunks.length - 1]).toBe('\x1b]7501;state=working:app=wrongstack\x1b\\');

    // MCP reauth_required emits blocked:kind=auth until authorized
    emit('mcp.server.auth_state', { server: 'github', state: 'reauth_required' });
    expect(chunks[chunks.length - 1]).toContain('state=blocked:kind=auth');
    expect(chunks[chunks.length - 1]).toContain(
      Buffer.from('Authenticate github', 'utf8').toString('base64'),
    );

    emit('mcp.server.auth_state', { server: 'github', state: 'authorized' });
    expect(chunks[chunks.length - 1]).toBe('\x1b]7501;state=idle:app=wrongstack\x1b\\');

    reporter.stop();
  });
});

describe('OSC 7577 (Program Resume Protocol)', () => {
  it('consumes and deletes OSC7577_TOKEN from env so children never inherit it', () => {
    const env: NodeJS.ProcessEnv = { [OSC7577_TOKEN_ENV]: '  secret-tok-123  ', OTHER: '1' };
    expect(consumeOsc7577Token(env)).toBe('secret-tok-123');
    expect(OSC7577_TOKEN_ENV in env).toBe(false);
    expect(env['OTHER']).toBe('1');
    expect(consumeOsc7577Token(env)).toBeUndefined();
  });

  it('encodes authenticated resume and clear sequences with exact SHA-256 MAC', () => {
    const token = 'test-secret-token';
    const seq = encodeOsc7577Resume({
      pid: 4242,
      time: 1_795_543_200,
      argv: ['wstack', '--resume', 'sess-abc'],
      cwd: '/repo/app',
      token,
    });
    const argvB64 = ['wstack', '--resume', 'sess-abc']
      .map((s) => Buffer.from(s, 'utf8').toString('base64'))
      .join(',');
    const cwdB64 = Buffer.from('/repo/app', 'utf8').toString('base64');
    const body = `pid=4242:time=1795543200:argv=${argvB64}:cwd=${cwdB64}`;
    const expectedMac = createHash('sha256').update(`${body}:${token}`, 'utf8').digest('hex');
    expect(seq).toBe(`\x1b]7577;${body}:mac=${expectedMac}\x1b\\`);

    const clearSeq = encodeOsc7577Clear({ pid: 4242, time: 1_795_543_205, token });
    const clearBody = 'pid=4242:time=1795543205:clear=1';
    const clearMac = createHash('sha256').update(`${clearBody}:${token}`, 'utf8').digest('hex');
    expect(clearSeq).toBe(`\x1b]7577;${clearBody}:mac=${clearMac}\x1b\\`);
  });

  it('rejects invalid pid, time, or malformed argv[0]', () => {
    expect(() => encodeOsc7577Resume({ pid: 0, time: 100, argv: ['wstack'], token: 't' })).toThrow(
      RangeError,
    );
    expect(() => encodeOsc7577Resume({ pid: 10, time: 0, argv: ['wstack'], token: 't' })).toThrow(
      RangeError,
    );
    expect(() => encodeOsc7577Resume({ pid: 10, time: 100, argv: [], token: 't' })).toThrow(
      RangeError,
    );
    expect(() => encodeOsc7577Resume({ pid: 10, time: 100, argv: ['-bad'], token: 't' })).toThrow(
      RangeError,
    );
  });

  it('strips token even without a TTY, deduplicates session reports, and clears cleanly', () => {
    const nonTtyEnv: NodeJS.ProcessEnv = { [OSC7577_TOKEN_ENV]: 'tok-non-tty' };
    const nonTty = fakeStdout(false);
    const disabled = createProgramResumeReporter({ stdout: nonTty.stdout, env: nonTtyEnv });
    expect(disabled.enabled).toBe(false);
    expect(OSC7577_TOKEN_ENV in nonTtyEnv).toBe(false);

    const env: NodeJS.ProcessEnv = { [OSC7577_TOKEN_ENV]: 'tok-live' };
    const { stdout, chunks } = fakeStdout(true);
    let tick = 1_795_543_200_000;
    const reporter = createProgramResumeReporter({
      stdout,
      env,
      pid: 9001,
      cwd: '/work/proj',
      now: () => tick,
    });
    expect(reporter.enabled).toBe(true);
    expect(OSC7577_TOKEN_ENV in env).toBe(false);

    reporter.reportSession('s1');
    reporter.reportSession('s1'); // deduplicated
    expect(chunks).toHaveLength(1);
    expect(chunks[0]).toContain('pid=9001:time=1795543200:argv=');

    tick += 5_000;
    reporter.reportSession('s2');
    expect(chunks).toHaveLength(2);

    tick += 5_000;
    reporter.clear();
    reporter.clear(); // deduplicated
    expect(chunks).toHaveLength(3);
    expect(chunks[2]).toContain('pid=9001:time=1795543210:clear=1:mac=');
  });
});
