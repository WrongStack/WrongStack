// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useNow } from '../src/use-now';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** Mount a label that reads the shared clock, and report the value it rendered. */
function mount(cadence: number | null) {
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const Probe = () => createElement('span', { 'data-now': String(useNow(cadence)) });
  act(() => root.render(createElement(Probe)));
  return {
    read: () => Number(host.querySelector('span')?.getAttribute('data-now')),
    unmount: () => {
      act(() => root.unmount());
      host.remove();
    },
  };
}

/** Show or hide the window the way the runtime does, then let the listeners run. */
function setHidden(hidden: boolean) {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
}

describe('shared relative-time clock', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
    document.body.replaceChildren();
  });

  it('re-reads the time on its cadence and stops while the window is hidden', () => {
    const probe = mount(1000);
    const first = probe.read();
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(probe.read()).toBeGreaterThan(first);

    setHidden(true);
    const whileHidden = probe.read();
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(probe.read()).toBe(whileHidden);

    setHidden(false);
    expect(probe.read()).toBeGreaterThan(whileHidden);
    probe.unmount();
  });

  it('serves every label on a cadence from one interval', () => {
    const spy = vi.spyOn(globalThis, 'setInterval');
    const one = mount(1000);
    const armed = spy.mock.calls.length;
    const two = mount(1000);
    expect(spy.mock.calls.length).toBe(armed);

    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(two.read()).toBe(one.read());
    one.unmount();
    two.unmount();
    spy.mockRestore();
  });

  it('keeps no clock at all while the cadence is null', () => {
    const spy = vi.spyOn(globalThis, 'setInterval');
    const probe = mount(null);
    expect(spy).not.toHaveBeenCalled();
    const unchanged = probe.read();
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(probe.read()).toBe(unchanged);
    probe.unmount();
    spy.mockRestore();
  });
});
