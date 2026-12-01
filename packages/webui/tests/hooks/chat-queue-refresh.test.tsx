import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useF5Resilience } from '../../src/hooks/useF5Resilience';
import { chatLane, disposeLane, useChatLanes } from '../../src/stores/chat-lanes';

const CHAT_STORAGE_KEY = 'wrongstack-chat-lanes';
const FIRST_SESSION = 'session-with-queued-prompts';
const SECOND_SESSION = 'session-with-its-own-queue';

function hidePage(): void {
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  document.dispatchEvent(new Event('visibilitychange'));
  expect(localStorage.getItem(CHAT_STORAGE_KEY)).toBeNull();

  visibility.mockReturnValue('hidden');
  document.dispatchEvent(new Event('visibilitychange'));
}

function leavePage(): void {
  window.dispatchEvent(new Event('pagehide'));
}

function disposeTestLanes(): void {
  disposeLane(FIRST_SESSION);
  disposeLane(SECOND_SESSION);
}

describe('WebUI chat queue refresh', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    useChatLanes.persist.clearStorage();
  });

  afterEach(() => {
    cleanup();
    disposeTestLanes();
    useChatLanes.persist.clearStorage();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it.each([
    { lifecycleEvent: 'pagehide', checkpoint: leavePage },
    { lifecycleEvent: 'visibilitychange to hidden', checkpoint: hidePage },
  ])(
    'restores only unsent prompts in their original sessions after $lifecycleEvent',
    async ({ checkpoint }) => {
      const { unmount } = renderHook(() => useF5Resilience());
      const first = chatLane(FIRST_SESSION);
      const second = chatLane(SECOND_SESSION);

      first.enqueue('Already sent as an aside', 'btw', undefined, true);
      first.enqueue('Follow up on the first change');
      second.enqueue('Continue the review in the other tab');
      first.enqueue('Summarize the first change');

      // The dispatched item is still in memory during the echo grace period.
      expect(first.queue.map(({ text }) => text)).toEqual([
        'Already sent as an aside',
        'Follow up on the first change',
        'Summarize the first change',
      ]);
      expect(localStorage.getItem(CHAT_STORAGE_KEY)).toBeNull();

      checkpoint();
      const saved = localStorage.getItem(CHAT_STORAGE_KEY);
      if (saved === null) throw new Error('The browser event did not checkpoint the chat queue');

      // Simulate reload using only the captured browser snapshot, not pending store writes.
      unmount();
      disposeTestLanes();
      useChatLanes.persist.clearStorage();
      localStorage.setItem(CHAT_STORAGE_KEY, saved);
      await useChatLanes.persist.rehydrate();

      const restoredFirst = chatLane(FIRST_SESSION);
      const restoredSecond = chatLane(SECOND_SESSION);
      expect(restoredFirst.queue).toMatchObject([
        { text: 'Follow up on the first change', mode: 'queue' },
        { text: 'Summarize the first change', mode: 'queue' },
      ]);
      expect(restoredSecond.queue).toMatchObject([
        { text: 'Continue the review in the other tab', mode: 'queue' },
      ]);
    },
  );
});
