// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { HostPollFailures, watchHostTimeout } from '../src/host-poll';
import { RuntimeGate } from '../src/RuntimeGate';

const request = vi.hoisted(() => vi.fn());
vi.mock('../src/platform', () => ({ request }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const timeout = new Error('socket (os error 10060)');
const host = document.createElement('div');
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  vi.useFakeTimers();
  root = createRoot(host);
  request.mockReset().mockResolvedValue({ status: 'running' });
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.useRealTimers();
});
const show = () =>
  act(async () =>
    root.render(
      <RuntimeGate scope="profile">
        <input />
      </RuntimeGate>,
    ),
  );
const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

it('checks status after a lost open response without replaying open', async () => {
  request.mockRejectedValueOnce(timeout);
  await show();
  await advance(1000);
  expect(host.querySelector('input')).not.toBeNull();
  expect(request.mock.calls.map(([method]) => method)).toEqual(['profile.open', 'profile.status']);
});

it('keeps the page mounted during repeated delays and resumes normal polling', async () => {
  await show();
  const input = host.querySelector('input');
  expect(input).not.toBeNull();
  request.mockRejectedValueOnce(timeout).mockRejectedValueOnce(timeout.message);
  await advance(2000);
  expect(host.querySelector('input')).toBe(input);
  await advance(3000);
  expect(request).toHaveBeenCalledTimes(6);
  expect(host.querySelector('input')).toBe(input);
});

it('announces one shared outage, clearing only after both sources recover', async () => {
  const messages = vi.fn();
  const unsubscribe = watchHostTimeout(messages);
  const snapshot = new HostPollFailures();
  try {
    request.mockRejectedValueOnce(timeout).mockRejectedValueOnce(timeout);
    await show();
    expect(messages).not.toHaveBeenCalled();
    await advance(1000);
    expect(messages.mock.calls).toEqual([[timeout.message]]);
    snapshot.shouldReport(timeout);
    expect(snapshot.shouldReport(timeout)).toBe(false);
    await advance(2000);
    expect(messages).toHaveBeenCalledTimes(1);
    snapshot.recovered();
    expect(messages.mock.calls).toEqual([[timeout.message], ['']]);
    request.mockRejectedValueOnce(timeout).mockRejectedValueOnce(timeout);
    await advance(2000);
    expect(messages.mock.calls).toEqual([[timeout.message], [''], [timeout.message]]);
  } finally {
    snapshot.recovered();
    unsubscribe();
  }
});

it('cancels the pending retry on teardown', async () => {
  request.mockRejectedValueOnce(timeout);
  await show();
  await act(async () => root.render(null));
  await advance(10000);
  expect(request).toHaveBeenCalledTimes(1);
});

it('keeps non-timeout errors actionable without retrying', async () => {
  request.mockRejectedValueOnce(new Error('Unknown project'));
  await show();
  await advance(10000);
  expect(host.querySelector('[role="alert"]')?.textContent).toBe('Unknown project');
  expect(request).toHaveBeenCalledTimes(1);
});
