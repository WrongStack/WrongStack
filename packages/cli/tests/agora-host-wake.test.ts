import { describe, expect, it, vi } from 'vitest';
import {
  type AgoraWakeJournalEntry,
  type AgoraWakeMode,
  type AgoraWakeOutcome,
  createAgoraWakeHandler,
  normalizeWakeMode,
  parseUnreadNotice,
  resolveWakeMode,
} from '../src/agora/host-wake.js';

const METHOD = 'notifications/agora/unread';

function setup(
  options: {
    mode?: AgoraWakeMode | string;
    ackRoute?: boolean;
    turn?: 'started' | 'busy' | 'approval_pending' | 'unavailable';
    budget?: number;
  } = {},
) {
  let clock = 0;
  const acks: Array<{ noticeId: string } & AgoraWakeOutcome> = [];
  const journal: AgoraWakeJournalEntry[] = [];
  const banner: number[] = [];
  const startTurn = vi.fn(() => options.turn ?? 'started');
  const handle = createAgoraWakeHandler({
    serverName: 'agora-mesh',
    port: {
      mode: () => (options.mode ?? 'turn') as AgoraWakeMode,
      showUnread: (count) => banner.push(count),
      startTurn,
    },
    prompt: (n) => `inbox ${n}`,
    ack: (noticeId, outcome) => {
      acks.push({ noticeId, ...outcome });
      return options.ackRoute ?? true;
    },
    journal: (entry) => journal.push(entry),
    now: () => clock,
    ...(options.budget !== undefined ? { hourlyBudget: options.budget } : {}),
  });
  return {
    handle,
    acks,
    journal,
    banner,
    startTurn,
    advance: (ms: number) => {
      clock += ms;
    },
  };
}

const notice = (id: string, extra: Record<string, unknown> = {}) => ({
  unread: 2,
  direct: true,
  kinds: ['direct'],
  notice_id: id,
  ...extra,
});

describe('parseUnreadNotice', () => {
  it('keeps counts, ids and kinds; drops text and anything out of bounds', () => {
    expect(
      parseUnreadNotice({
        unread: 3,
        direct: true,
        kinds: ['direct', 'has space', 7, 'task'],
        notice_id: 'n-1',
        text: 'secret body',
        from: ['agent-2'],
      }),
    ).toEqual({ unread: 3, direct: true, kinds: ['direct', 'task'], noticeId: 'n-1' });
    expect(parseUnreadNotice({ unread: 1 })).toBeUndefined();
    expect(parseUnreadNotice({ unread: -1, notice_id: 'n' })).toBeUndefined();
    expect(parseUnreadNotice({ unread: 1.5, notice_id: 'n' })).toBeUndefined();
    expect(parseUnreadNotice({ unread: 1, notice_id: 'has space' })).toBeUndefined();
    expect(parseUnreadNotice([1])).toBeUndefined();
    expect(parseUnreadNotice({ unread: 1, notice_id: 'n' })?.direct).toBe(false);
  });
});

describe('Agora wake handler', () => {
  it('turn mode: starts a turn with the fixed prompt and acknowledges ok', () => {
    const t = setup();
    t.handle('agora-mesh', METHOD, notice('n1'));
    expect(t.startTurn).toHaveBeenCalledWith('inbox 2');
    expect(t.banner).toEqual([2]);
    expect(t.acks).toEqual([{ noticeId: 'n1', accepted: true, turnStarted: true, reason: 'ok' }]);
    expect(t.journal[0]).toMatchObject({ noticeId: 'n1', unread: 2, turnStarted: true });
  });

  it('reads direct as the count Agora sends, and starts a turn only when it is above zero', () => {
    const t = setup();
    t.handle(
      'agora-mesh',
      METHOD,
      notice('n1', { unread: 3, direct: 2, kinds: ['ask', 'message'] }),
    );
    expect(t.startTurn).toHaveBeenCalledWith('inbox 3');
    expect(t.acks[0]).toMatchObject({ accepted: true, turnStarted: true, reason: 'ok' });
    for (const direct of [0, -1, 1.5, '2']) {
      expect(parseUnreadNotice({ unread: 1, direct, notice_id: 'n' })?.direct).toBe(false);
    }
  });

  it('banner mode shows the count and never starts a turn', () => {
    const t = setup({ mode: 'banner' });
    t.handle('agora-mesh', METHOD, notice('n1'));
    expect(t.startTurn).not.toHaveBeenCalled();
    expect(t.banner).toEqual([2]);
    expect(t.acks[0]).toMatchObject({ accepted: true, turnStarted: false, reason: 'ok' });
  });

  it('off mode acknowledges disabled and shows nothing', () => {
    const t = setup({ mode: 'off' });
    t.handle('agora-mesh', METHOD, notice('n1'));
    expect(t.banner).toEqual([]);
    expect(t.acks[0]).toMatchObject({ accepted: false, reason: 'disabled' });
  });

  it('reports busy and approval_pending, counting for the banner only', () => {
    const busy = setup({ turn: 'busy' });
    busy.handle('agora-mesh', METHOD, notice('n1'));
    expect(busy.acks[0]).toMatchObject({ accepted: true, turnStarted: false, reason: 'busy' });
    expect(busy.banner).toEqual([2]);
    const approval = setup({ turn: 'approval_pending' });
    approval.handle('agora-mesh', METHOD, notice('n1'));
    expect(approval.acks[0]).toMatchObject({ turnStarted: false, reason: 'approval_pending' });
  });

  it('does not start a turn for non-direct mail or a zero count; zero clears the banner', () => {
    const t = setup();
    t.handle('agora-mesh', METHOD, notice('n1', { direct: false }));
    t.handle('agora-mesh', METHOD, notice('n2', { unread: 0 }));
    expect(t.startTurn).not.toHaveBeenCalled();
    expect(t.banner).toEqual([2, 0]);
  });

  it('refuses another server, malformed params and duplicates, journaled and not acked', () => {
    const t = setup();
    t.handle('stranger', METHOD, notice('n1'));
    t.handle('agora-mesh', METHOD, { unread: 'many', notice_id: 'n2' });
    t.handle('agora-mesh', METHOD, notice('n3'));
    t.handle('agora-mesh', METHOD, notice('n3'));
    expect(t.journal.map((e) => e.refused)).toEqual([
      'wrong_server',
      'malformed',
      undefined,
      'duplicate',
    ]);
    // A duplicate is never acted on twice, but its first ack is repeated.
    expect(t.acks.map((a) => a.noticeId)).toEqual(['n3', 'n3']);
    expect(t.acks[1]).toEqual(t.acks[0]);
    expect(t.startTurn).toHaveBeenCalledTimes(1);
  });

  it('ignores other notification methods entirely', () => {
    const t = setup();
    t.handle('agora-mesh', 'notifications/other', notice('n1'));
    expect(t.journal).toEqual([]);
    expect(t.acks).toEqual([]);
  });

  it('rate-limits to the hourly budget and recovers after an hour', () => {
    const t = setup({ budget: 2 });
    t.handle('agora-mesh', METHOD, notice('a'));
    t.handle('agora-mesh', METHOD, notice('b'));
    t.handle('agora-mesh', METHOD, notice('c'));
    expect(t.acks.map((a) => a.reason)).toEqual(['ok', 'ok', 'rate_limited']);
    t.advance(60 * 60 * 1000);
    t.handle('agora-mesh', METHOD, notice('d'));
    expect(t.acks.at(-1)?.reason).toBe('ok');
    expect(t.startTurn).toHaveBeenCalledTimes(3);
  });
});

describe('wake mode and journal bounds', () => {
  it('starts turns only for the exact word turn', () => {
    expect(normalizeWakeMode('turn')).toBe('turn');
    expect(normalizeWakeMode('off')).toBe('off');
    expect(normalizeWakeMode('Turn')).toBe('banner');
    expect(normalizeWakeMode('turns')).toBe('banner');
    expect(normalizeWakeMode(undefined)).toBe('banner');
    const typo = setup({ mode: 'trun' });
    typo.handle('agora-mesh', METHOD, notice('n1'));
    expect(typo.startTurn).not.toHaveBeenCalled();
    expect(typo.banner).toEqual([2]);
  });

  it('defaults to standby (turn) under Agora and banner elsewhere', () => {
    expect(resolveWakeMode(undefined, true)).toBe('turn');
    expect(resolveWakeMode(null, true)).toBe('banner');
    expect(resolveWakeMode(undefined, false)).toBe('banner');
    expect(resolveWakeMode('banner', true)).toBe('banner');
    expect(resolveWakeMode('off', true)).toBe('off');
    expect(resolveWakeMode('turn', false)).toBe('turn');
    expect(resolveWakeMode('trun', true)).toBe('banner');
    expect(resolveWakeMode('Turn', true)).toBe('banner');
  });

  it('caps refusals a stranger can write to the journal', () => {
    const t = setup();
    for (let i = 0; i < 100; i++) t.handle('stranger', METHOD, notice(`x${i}`));
    expect(t.journal.length).toBe(30);
    t.advance(60 * 60 * 1000);
    t.handle('stranger', METHOD, notice('later'));
    expect(t.journal.length).toBe(31);
  });

  it('journals whether an ack route existed', () => {
    const t = setup({ ackRoute: false });
    t.handle('agora-mesh', METHOD, notice('n1'));
    expect(t.journal[0]).toMatchObject({ noticeId: 'n1', ackSent: false });
  });
});
