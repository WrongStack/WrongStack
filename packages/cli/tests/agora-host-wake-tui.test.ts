import type { MCPRegistry } from '@wrongstack/mcp';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resetAgoraHostForTests } from '../src/agora/host-protocol.js';
import { installAgoraWake } from '../src/agora/host-wake-tui.js';

const METHOD = 'notifications/agora/unread';
type Listener = (name: string, method: string, params: unknown) => void;

function setup(mode: unknown) {
  resetAgoraHostForTests({ source: 'flag' });
  let listener: Listener | undefined;
  const registry = {
    describe: () => [{ name: 'agora-mesh', enabled: true }],
    subscribeServerNotifications: (fn: Listener) => {
      listener = fn;
      return () => {
        listener = undefined;
      };
    },
  } as unknown as MCPRegistry;
  const startHostTurn = vi.fn(() => 'started' as const);
  const append = vi.fn(async () => undefined);
  const dispose = installAgoraWake({
    registry,
    controller: { startHostTurn },
    sessionId: () => 'sess_1',
    append,
    mode: () => mode,
  });
  return {
    startHostTurn,
    append,
    dispose,
    send: (params: unknown) => listener?.('agora-mesh', METHOD, params),
  };
}

afterEach(() => resetAgoraHostForTests());

describe('Agora standby wiring', () => {
  it('defaults an unset setting to a turn while launched by Agora', () => {
    const t = setup(undefined);
    t.send({ unread: 2, direct: true, kinds: ['direct'], notice_id: 'n1' });
    expect(t.startHostTurn).toHaveBeenCalledWith(
      'sess_1',
      expect.stringMatching(/2 unread direct items.*mcp__agora-mesh__inbox/),
    );
    expect(t.append).toHaveBeenCalledWith(
      expect.objectContaining({ turnStarted: true, reason: 'ok' }),
    );
    t.dispose();
  });

  it('keeps explicit banner and off as opt-outs', () => {
    const banner = setup('banner');
    banner.send({ unread: 1, direct: true, kinds: ['direct'], notice_id: 'n2' });
    expect(banner.startHostTurn).not.toHaveBeenCalled();
    expect(banner.append).toHaveBeenCalledWith(
      expect.objectContaining({ turnStarted: false, reason: 'ok' }),
    );
    banner.dispose();

    const off = setup('off');
    off.send({ unread: 1, direct: true, kinds: ['direct'], notice_id: 'n3' });
    expect(off.startHostTurn).not.toHaveBeenCalled();
    expect(off.append).toHaveBeenCalledWith(expect.objectContaining({ reason: 'disabled' }));
    off.dispose();
  });
});
