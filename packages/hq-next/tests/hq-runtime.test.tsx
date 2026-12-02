// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { snapshot, T0 } from './hq/fixtures/hq';

const fetchHq = vi.fn<(path: string, init?: RequestInit) => Promise<Response>>();
const browserSockets: FixtureWebSocket[] = [];

class FixtureWebSocket {
  static OPEN = 1;
  readyState = 0;
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  send = vi.fn();

  constructor(readonly url: string) {
    browserSockets.push(this);
  }

  open(): void {
    this.readyState = FixtureWebSocket.OPEN;
    this.onopen?.();
  }

  close(): void {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.onclose?.();
  }

  deliver(message: unknown): void {
    this.onmessage?.({ data: JSON.stringify(message) });
  }
}

let HqRuntime: typeof import('../src/components/hq-runtime').HqRuntime;
let useHqStore: typeof import('../src/hq/data/store').useHqStore;
let closeHqSocket: typeof import('../src/hq/data/transport/hq-socket').closeHqSocket;
let authStorage: typeof import('../src/hq/data/auth/token-storage');

beforeEach(async () => {
  // Each test represents a fresh page load and its own module-level boot promise.
  vi.resetModules();
  browserSockets.length = 0;
  fetchHq.mockReset();
  vi.stubGlobal('fetch', fetchHq);
  vi.stubGlobal('WebSocket', FixtureWebSocket);
  window.history.replaceState(null, '', '/');
  ({ HqRuntime } = await import('../src/components/hq-runtime'));
  ({ useHqStore } = await import('../src/hq/data/store'));
  ({ closeHqSocket } = await import('../src/hq/data/transport/hq-socket'));
  authStorage = await import('../src/hq/data/auth/token-storage');
  authStorage.clearHqToken();
});

afterEach(() => {
  cleanup();
  closeHqSocket();
  authStorage.clearHqToken();
  window.history.replaceState(null, '', '/');
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function RuntimeStatus() {
  const connected = useHqStore((state) => state.connected);
  const version = useHqStore((state) => state.snapshot?.hqVersion);
  const authRequired = useHqStore((state) => state.authRequired);
  return (
    <div>
      <p>{authRequired ? 'Gate required' : 'Session ready'}</p>
      <p>{connected ? 'Link online' : 'Link offline'}</p>
      <p>{version ?? 'No snapshot received'}</p>
    </div>
  );
}

describe('HQ Runtime', () => {
  it('finishes bootstrap before opening one socket across StrictMode remounts and keeps the live snapshot', async () => {
    window.history.replaceState(null, '', '/fleet/?view=recent#bootstrap=fixture-code');
    authStorage.setHqToken('fixture-old-token');
    let finishBootstrap!: (response: Response) => void;
    const bootstrap = new Promise<Response>((resolve) => {
      finishBootstrap = resolve;
    });
    let finishHydration!: (response: Response) => void;
    const hydration = new Promise<Response>((resolve) => {
      finishHydration = resolve;
    });
    fetchHq.mockImplementation(async (path) => {
      if (path === '/api/auth/bootstrap') return bootstrap;
      if (path === '/api/auth/status') return Response.json({ loggedIn: true, authKind: 'token' });
      if (path === '/api/snapshot') return hydration;
      throw new Error(`Unexpected HQ request ${path}`);
    });

    const runtime = (
      <StrictMode>
        <HqRuntime surface="desktop">
          <RuntimeStatus />
        </HqRuntime>
      </StrictMode>
    );
    const first = render(runtime);
    expect(screen.getByText('Connecting to HQ…')).toBeVisible();
    expect(screen.queryByText('Session ready')).toBeNull();
    expect(browserSockets).toHaveLength(0);
    first.unmount();
    render(runtime);
    expect(fetchHq.mock.calls).toEqual([
      [
        '/api/auth/bootstrap',
        expect.objectContaining({
          method: 'POST',
          credentials: 'same-origin',
          body: JSON.stringify({ code: 'fixture-code' }),
        }),
      ],
    ]);

    await act(async () => finishBootstrap(Response.json({ loggedIn: true })));
    expect(screen.getByText('Session ready')).toBeVisible();
    expect(screen.getByText('Link offline')).toBeVisible();
    expect(window.location.search).toBe('?view=recent');
    expect(window.location.hash).toBe('');
    expect(authStorage.resolveHqToken()).toBeNull();
    expect(fetchHq.mock.calls.map(([path]) => path)).toEqual([
      '/api/auth/bootstrap',
      '/api/auth/status',
      '/api/snapshot',
    ]);
    expect(fetchHq.mock.calls[1]?.[1]?.headers).toEqual({});
    expect(browserSockets).toHaveLength(1);
    const socket = browserSockets[0]!;
    expect(new URL(socket.url).pathname).toBe('/ws/browser');
    expect(new URL(socket.url).search).toBe('');

    act(() => {
      socket.open();
      socket.deliver({
        type: 'hq.snapshot',
        snapshot: { ...snapshot(T0), hqVersion: 'live-version' },
      });
    });
    expect(screen.getByText('Link online')).toBeVisible();
    expect(screen.getByText('live-version')).toBeVisible();
    await act(async () =>
      finishHydration(Response.json({ ...snapshot(T0), hqVersion: 'older-http-version' })),
    );
    expect(screen.getByText('live-version')).toBeVisible();
    expect(screen.queryByText('older-http-version')).toBeNull();
  });

  it('scrubs a legacy token, renews its cookie on reconnect and refreshes once after resume rejection', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    window.history.replaceState(null, '', '/fleet/?tab=summary&token=fixture-token#view');
    let snapshots = 0;
    fetchHq.mockImplementation(async (path) => {
      if (path === '/api/auth/upgrade') return Response.json({ loggedIn: true });
      if (path === '/api/auth/status') return Response.json({ loggedIn: true, authKind: 'token' });
      if (path === '/api/snapshot') {
        snapshots += 1;
        const generatedAt = new Date(Date.parse(T0) + snapshots * 1000).toISOString();
        return Response.json({ ...snapshot(generatedAt), hqVersion: `snapshot-${snapshots}` });
      }
      throw new Error(`Unexpected HQ request ${path}`);
    });

    await act(async () => {
      render(
        <HqRuntime surface="desktop">
          <RuntimeStatus />
        </HqRuntime>,
      );
    });
    expect(window.location.search).toBe('?tab=summary');
    expect(window.location.hash).toBe('#view');
    expect(authStorage.resolveHqToken()).toBe('fixture-token');
    expect(screen.getByText('snapshot-1')).toBeVisible();
    expect(fetchHq.mock.calls.map(([path]) => path)).toEqual([
      '/api/auth/upgrade',
      '/api/auth/status',
      '/api/snapshot',
    ]);
    expect(browserSockets).toHaveLength(1);

    act(() => browserSockets[0]!.open());
    expect(screen.getByText('Link online')).toBeVisible();
    await act(async () => {
      browserSockets[0]!.close();
    });
    expect(screen.getByText('Link offline')).toBeVisible();
    const upgrades = fetchHq.mock.calls.filter(([path]) => path === '/api/auth/upgrade');
    expect(upgrades).toHaveLength(2);
    expect(upgrades[1]?.[1]?.headers).toEqual({ Authorization: 'Bearer fixture-token' });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(browserSockets).toHaveLength(2);

    await act(async () => {
      browserSockets[1]!.open();
      browserSockets[1]!.deliver({ type: 'hq.resume_reject' });
    });
    expect(screen.getByText('Link online')).toBeVisible();
    expect(screen.getByText('snapshot-2')).toBeVisible();
    expect(fetchHq.mock.calls.filter(([path]) => path === '/api/snapshot')).toHaveLength(2);
  });

  it('stops a mobile token session at the password gate before reading fleet data', async () => {
    const { default: MobileLayout } = await import('../src/app/mobile/layout');
    window.history.replaceState(null, '', '/mobile/');
    fetchHq.mockImplementation(async (path) => {
      if (path === '/api/auth/status') {
        return Response.json({
          loggedIn: true,
          authKind: 'token',
          tokenMode: true,
          passwordMode: true,
        });
      }
      throw new Error(`Unexpected HQ request ${path}`);
    });

    render(
      <MobileLayout>
        <p>Fleet workspace</p>
      </MobileLayout>,
    );
    expect(await screen.findByLabelText('Password')).toBeVisible();
    expect(screen.queryByText('Fleet workspace')).toBeNull();
    expect(screen.queryByRole('tab', { name: 'Browser token' })).toBeNull();
    expect(browserSockets).toHaveLength(0);
    expect(fetchHq.mock.calls.map(([path]) => path)).toEqual([
      '/api/auth/status',
      '/api/auth/status',
    ]);
  });

  it('starts the mobile data plane for an authenticated password session', async () => {
    window.history.replaceState(null, '', '/mobile/');
    fetchHq.mockImplementation(async (path) => {
      if (path === '/api/auth/status') {
        return Response.json({ loggedIn: true, authKind: 'password', passwordMode: true });
      }
      if (path === '/api/snapshot')
        return Response.json({ ...snapshot(), hqVersion: 'mobile-version' });
      throw new Error(`Unexpected HQ request ${path}`);
    });

    render(
      <HqRuntime surface="mobile">
        <RuntimeStatus />
      </HqRuntime>,
    );
    expect(await screen.findByText('mobile-version')).toBeVisible();
    expect(screen.getByText('Session ready')).toBeVisible();
    expect(screen.queryByText('Gate required')).toBeNull();
    expect(browserSockets).toHaveLength(1);
    expect(fetchHq.mock.calls.map(([path]) => path)).toEqual(['/api/auth/status', '/api/snapshot']);
  });
});
