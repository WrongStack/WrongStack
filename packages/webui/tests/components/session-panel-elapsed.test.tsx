import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ElapsedValue } from '../../src/components/SidePanel/SessionPanel';

afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

describe('SessionPanel elapsed reading', () => {
  it('ticks once a second while the session is running', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:10.000Z'));
    render(<ElapsedValue startedAt={Date.now() - 5000} />);
    expect(screen.getByText('5s')).toBeTruthy();

    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.getByText('6s')).toBeTruthy();
  });

  it('shows a placeholder without a start time', () => {
    render(<ElapsedValue startedAt={null} />);
    expect(screen.getByText('--')).toBeTruthy();
  });
});
