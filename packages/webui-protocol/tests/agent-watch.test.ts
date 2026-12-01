import { describe, expect, it } from 'vitest';
import {
  agentWatchesForSession,
  agentWatchNoticeLines,
  formatAgentWatchRemaining,
  parseAgentWatchNotice,
  parseAgentWatchSnapshot,
} from '../src/agent-watch.js';

const watch = { kind: 'watch', id: 'pw-1', sessionId: 's1', label: 'READY', until: 2_000 };

describe('parseAgentWatchSnapshot', () => {
  it('returns nothing for a payload without an entries array', () => {
    expect(parseAgentWatchSnapshot(null)).toEqual([]);
    expect(parseAgentWatchSnapshot([])).toEqual([]);
    expect(parseAgentWatchSnapshot({ entries: 'x' })).toEqual([]);
  });

  it('keeps well-formed entries with their optional fields', () => {
    const timer = {
      kind: 'timer',
      id: 'w-2',
      sessionId: 's1',
      label: 'check CI',
      until: 5_000,
      everyS: 60,
      fires: 2,
    };
    const full = { ...watch, command: 'bun dev', filter: 'error' };
    expect(parseAgentWatchSnapshot({ entries: [full, timer] })).toEqual([full, timer]);
  });

  it('labels an entry with its id when the label is missing', () => {
    const { label: _label, ...noLabel } = watch;
    expect(parseAgentWatchSnapshot({ entries: [noLabel] })).toEqual([{ ...watch, label: 'pw-1' }]);
  });

  it('drops empty optional strings and non-finite optional numbers', () => {
    const entry = { ...watch, command: '', filter: 3, everyS: Number.NaN, fires: '2' };
    expect(parseAgentWatchSnapshot({ entries: [entry] })).toEqual([watch]);
  });

  it('skips malformed entries', () => {
    const entries = [
      null,
      ['watch'],
      { ...watch, kind: 'cron' },
      { ...watch, id: '' },
      { ...watch, sessionId: 7 },
      { ...watch, until: Number.POSITIVE_INFINITY },
      { ...watch, until: undefined },
    ];
    expect(parseAgentWatchSnapshot({ entries })).toEqual([]);
  });
});

describe('parseAgentWatchNotice', () => {
  const notice = { sessionId: 's1', source: 'watch', handle: 'pw-1', title: '2 new lines', ts: 9 };

  it('reads each source, with and without a body', () => {
    expect(parseAgentWatchNotice({ ...notice, body: 'a\nb' })).toEqual({ ...notice, body: 'a\nb' });
    expect(parseAgentWatchNotice({ ...notice, source: 'timer', body: '' })).toEqual({
      ...notice,
      source: 'timer',
    });
    expect(parseAgentWatchNotice({ ...notice, source: 'process' })?.source).toBe('process');
  });

  it('rejects a malformed notice', () => {
    expect(parseAgentWatchNotice('notice')).toBeUndefined();
    expect(parseAgentWatchNotice({ ...notice, source: 'cron' })).toBeUndefined();
    expect(parseAgentWatchNotice({ ...notice, sessionId: '' })).toBeUndefined();
    expect(parseAgentWatchNotice({ ...notice, handle: undefined })).toBeUndefined();
    expect(parseAgentWatchNotice({ ...notice, title: 1 })).toBeUndefined();
    expect(parseAgentWatchNotice({ ...notice, ts: '9' })).toBeUndefined();
  });
});

describe('agentWatchesForSession', () => {
  const entries = [
    { kind: 'timer', id: 'w-2', sessionId: 's1', label: 't', until: 300 },
    { kind: 'watch', id: 'pw-2', sessionId: 's1', label: 'b', until: 400 },
    { kind: 'timer', id: 'w-1', sessionId: 's1', label: 't', until: 100 },
    { kind: 'watch', id: 'pw-1', sessionId: 's1', label: 'a', until: 200 },
    { kind: 'watch', id: 'pw-9', sessionId: 's2', label: 'x', until: 1 },
  ] as const;

  it('lists one session, watches first, each group soonest first', () => {
    expect(agentWatchesForSession(entries, 's1').map((e) => e.id)).toEqual([
      'pw-1',
      'pw-2',
      'w-1',
      'w-2',
    ]);
  });

  it('lists nothing without a session', () => {
    expect(agentWatchesForSession(entries, undefined)).toEqual([]);
    expect(agentWatchesForSession(entries, '')).toEqual([]);
  });
});

describe('formatAgentWatchRemaining', () => {
  it('counts down in seconds, minutes and hours', () => {
    expect(formatAgentWatchRemaining(1_000, 5_000)).toBe('0s');
    expect(formatAgentWatchRemaining(45_000, 0)).toBe('45s');
    expect(formatAgentWatchRemaining(3 * 60_000 + 10_000, 0)).toBe('3m');
    expect(formatAgentWatchRemaining(2 * 3_600_000, 0)).toBe('2h');
    expect(formatAgentWatchRemaining(3_600_000 + 4 * 60_000, 0)).toBe('1h4m');
  });
});

describe('agentWatchNoticeLines', () => {
  it('shows the first non-empty lines and counts the rest', () => {
    expect(agentWatchNoticeLines({ body: 'a\n\nb\n  \nc\nd' }, 2)).toEqual({
      lines: ['a', 'b'],
      more: 2,
    });
    expect(agentWatchNoticeLines({ body: 'a' }, 3)).toEqual({ lines: ['a'], more: 0 });
  });

  it('handles a missing body and a negative limit', () => {
    expect(agentWatchNoticeLines({}, 3)).toEqual({ lines: [], more: 0 });
    expect(agentWatchNoticeLines({ body: 'a\nb' }, -1)).toEqual({ lines: [], more: 2 });
  });
});
