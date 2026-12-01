import { useEffect, useState } from 'react';

/**
 * A clock shared by every relative-time label in the app.
 *
 * Ten components each ran their own `setInterval` to redraw an age or a countdown — six at
 * one second, one at four ticks a second — so an idle window kept waking the main thread with
 * nothing to show for it. Here one interval serves every label on a cadence, it stops while
 * the window is hidden, and a window that comes back re-reads the time at once instead of
 * showing an age that is minutes stale until the next tick.
 */
type Ticker = {
  cadence: number;
  subscribers: Set<() => void>;
  timer: ReturnType<typeof setInterval> | undefined;
};

const tickers = new Map<number, Ticker>();
let watchingVisibility = false;

/** Whether the window can be seen; a hidden one needs no clock. */
export function windowVisible(): boolean {
  return typeof document === 'undefined' || !document.hidden;
}

function notify(ticker: Ticker): void {
  for (const changed of ticker.subscribers) changed();
}

function arm(ticker: Ticker): void {
  if (ticker.timer !== undefined || ticker.subscribers.size === 0 || !windowVisible()) return;
  ticker.timer = setInterval(() => notify(ticker), ticker.cadence);
}

function disarm(ticker: Ticker): void {
  if (ticker.timer === undefined) return;
  clearInterval(ticker.timer);
  ticker.timer = undefined;
}

function watchVisibility(): void {
  if (watchingVisibility || typeof document === 'undefined') return;
  watchingVisibility = true;
  document.addEventListener('visibilitychange', () => {
    for (const ticker of tickers.values()) {
      if (!windowVisible()) {
        disarm(ticker);
        continue;
      }
      arm(ticker);
      notify(ticker);
    }
  });
}

function subscribe(cadence: number, changed: () => void): () => void {
  const existing = tickers.get(cadence);
  const ticker: Ticker = existing ?? { cadence, subscribers: new Set(), timer: undefined };
  if (!existing) tickers.set(cadence, ticker);
  ticker.subscribers.add(changed);
  watchVisibility();
  arm(ticker);
  return () => {
    ticker.subscribers.delete(changed);
    if (ticker.subscribers.size === 0) disarm(ticker);
  };
}

/**
 * The current time in epoch milliseconds, re-read every `cadence`, or never when `cadence`
 * is null — a label with nothing to count keeps no clock at all.
 */
export function useNow(cadence: number | null = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (cadence === null) return;
    setNow(Date.now());
    return subscribe(cadence, () => setNow(Date.now()));
  }, [cadence]);
  return now;
}
