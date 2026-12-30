/**
 * @vitest-environment jsdom
 */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useCopyText } from '../src/lib/use-copy-text.js';

let api: ReturnType<typeof useCopyText>;
function Harness({ identity }: { identity: string }) {
  api = useCopyText(identity);
  return null;
}

let root: Root;
let container: HTMLDivElement;
const writeText = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  writeText.mockReset();
  writeText.mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.useRealTimers();
});

async function render(identity = 'session-a') {
  await act(async () => root.render(<Harness identity={identity} />));
}

describe('useCopyText', () => {
  it('reports a successful clipboard write and resets after 4s', async () => {
    await render();
    expect(api.status).toBe('idle');
    await act(async () => api.copy('hello'));
    expect(writeText).toHaveBeenCalledWith('hello');
    expect(api.status).toBe('copied');
    await act(async () => vi.advanceTimersByTimeAsync(4000));
    expect(api.status).toBe('idle');
  });

  it('falls back when the clipboard rejects and honors a true fallback', async () => {
    writeText.mockRejectedValueOnce(new Error('denied'));
    const fallback = vi.fn(() => true);
    await render();
    await act(async () => api.copy('hello', fallback));
    expect(fallback).toHaveBeenCalledOnce();
    expect(api.status).toBe('copied');
  });

  it('reports error when the fallback returns false, then resets', async () => {
    writeText.mockRejectedValueOnce(new Error('denied'));
    await render();
    await act(async () => api.copy('hello', () => false));
    expect(api.status).toBe('error');
    await act(async () => vi.advanceTimersByTimeAsync(4000));
    expect(api.status).toBe('idle');
  });

  it('reports error when the fallback itself throws', async () => {
    writeText.mockRejectedValueOnce(new Error('denied'));
    await render();
    await act(async () =>
      api.copy('hello', () => {
        throw new Error('fallback failed');
      }),
    );
    expect(api.status).toBe('error');
  });

  it('reports error when the clipboard rejects and no fallback is offered', async () => {
    writeText.mockRejectedValueOnce(new Error('denied'));
    await render();
    await act(async () => api.copy('hello'));
    expect(api.status).toBe('error');
  });

  it('drops a stale copy when the identity changes mid-flight', async () => {
    let resolveWrite: (() => void) | undefined;
    writeText.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          resolveWrite = resolve;
        }),
    );
    await render('session-a');
    let pending: Promise<void> | undefined;
    act(() => {
      pending = api.copy('hello');
    });
    await act(async () => root.render(<Harness identity="session-b" />));
    expect(api.status).toBe('idle');
    await act(async () => {
      resolveWrite?.();
      await pending;
    });
    expect(api.status).toBe('idle');
  });

  it('resets a copied status when the identity changes', async () => {
    await render('session-a');
    await act(async () => api.copy('hello'));
    expect(api.status).toBe('copied');
    await act(async () => root.render(<Harness identity="session-b" />));
    expect(api.status).toBe('idle');
  });
});
