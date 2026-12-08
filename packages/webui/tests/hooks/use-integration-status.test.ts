import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useHqStatus, useWrongProxyStatus } from '../../src/hooks/useIntegrationStatus';
import { useLocalPrefs } from '../../src/stores/local-prefs';

function deferredResponse() {
  let resolve!: (response: Response) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<Response>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

describe('useWrongProxyStatus and useHqStatus hooks', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    useLocalPrefs.setState({
      wrongProxyEnabled: false,
      wrongProxyUrl: 'http://localhost:3444',
      hqEnabled: false,
      hqUrl: 'http://localhost:3499',
      hqToken: '',
    });
    vi.stubGlobal('fetch', vi.fn());
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('returns disabled status when wrongProxyEnabled is false', () => {
    const { result } = renderHook(() => useWrongProxyStatus());
    expect(result.current.status).toBe('disabled');
  });

  it('probes and returns connected status when wrongProxy is enabled and server responds ok', async () => {
    vi.mocked(fetch).mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ connected: true, latencyMs: 4 }),
    } as Response);

    useLocalPrefs.setState({ wrongProxyEnabled: true, wrongProxyUrl: 'http://localhost:3444' });

    const { result } = renderHook(() => useWrongProxyStatus());

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });

    expect(result.current.status).toBe('connected');
    expect(result.current.url).toBe('http://localhost:3444');
    expect(result.current.latencyMs).not.toBeNull();
  });

  it('returns error status when wrongProxy probe fails', async () => {
    vi.mocked(fetch).mockRejectedValueOnce(new Error('Connection refused'));

    useLocalPrefs.setState({ wrongProxyEnabled: true, wrongProxyUrl: 'http://localhost:3444' });

    const { result } = renderHook(() => useWrongProxyStatus());

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });

    expect(result.current.status).toBe('error');
    expect(result.current.error).toContain('Connection refused');
  });

  it('returns disabled status when hqEnabled is false', () => {
    const { result } = renderHook(() => useHqStatus());
    expect(result.current.status).toBe('disabled');
  });

  it('probes and returns connected status when HQ is enabled and server responds ok', async () => {
    vi.mocked(fetch).mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ connected: true, latencyMs: 4 }),
    } as Response);

    useLocalPrefs.setState({
      hqEnabled: true,
      hqUrl: 'http://localhost:3499',
      hqToken: 'test-token',
    });

    const { result } = renderHook(() => useHqStatus());

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });

    expect(result.current.status).toBe('connected');
    expect(result.current.url).toBe('http://localhost:3499');
    expect(vi.mocked(fetch)).toHaveBeenCalledWith(
      '/api/integrations/hq/status',
      expect.objectContaining({
        headers: expect.objectContaining({
          accept: 'application/json',
        }),
      }),
    );
  });

  describe.each([
    { name: 'HQ', useStatus: useHqStatus, enable: { hqEnabled: true } },
    { name: 'WrongProxy', useStatus: useWrongProxyStatus, enable: { wrongProxyEnabled: true } },
  ])('$name visibility refresh', ({ useStatus, enable }) => {
    it.each(['HTTP error', 'network rejection'])(
      'keeps the newer success after an older %s',
      async (failure) => {
        useLocalPrefs.setState(enable);
        vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
        const older = deferredResponse();
        const newer = deferredResponse();
        vi.mocked(fetch).mockReturnValueOnce(older.promise).mockReturnValueOnce(newer.promise);

        const { result } = renderHook(useStatus);
        expect(fetch).toHaveBeenCalledTimes(1);
        act(() => {
          document.dispatchEvent(new Event('visibilitychange'));
        });
        expect(fetch).toHaveBeenCalledTimes(2);

        await act(async () => {
          newer.resolve(Response.json({ connected: true, latencyMs: 4 }));
        });
        expect(result.current).toMatchObject({ status: 'connected', latencyMs: 4 });

        await act(async () => {
          if (failure === 'HTTP error') {
            older.resolve(
              Response.json({ connected: false, error: 'Old failure' }, { status: 503 }),
            );
          } else {
            older.reject(new Error('Old failure'));
          }
        });
        expect(result.current, 'older probe must not overwrite newer probe status').toMatchObject({
          status: 'connected',
          latencyMs: 4,
          error: undefined,
        });
      },
    );
  });
});
