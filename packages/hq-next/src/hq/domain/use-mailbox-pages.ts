import type { HqMailboxSummary } from '@wrongstack/hq';
import { useEffect, useRef, useState } from 'react';
import { fetchJson } from '../data/api.js';
import { useHqStore } from '../data/store/index.js';
import { authorityKey, isMailboxSnapshot, type MailboxPage } from './mailbox-grouping.js';

// Only fetch projects with missing pages. The aggregate snapshot changes on
// unrelated heartbeats too; its object identity is not a refresh signal.
export function useMailboxPages(summaries: readonly HqMailboxSummary[]) {
  const connected = useHqStore((state) => state.connected);
  const [pages, setPages] = useState<MailboxPage[]>([]);
  const [failed, setFailed] = useState(false);
  const cache = useRef(new Map<string, MailboxPage>());
  const signature = JSON.stringify(
    summaries
      .filter((m) => m.revision !== undefined)
      .map((m) => [m.projectId, authorityKey(m.projectId, m), m.revision])
      .sort(),
  );
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const targets: [string, string, number][] = JSON.parse(signature);
    const active = new Map(targets.map(([, key, revision]) => [key, revision]));
    const current = cache.current;
    // Preserve the last confirmed page while the socket reconnects.
    if (connected) for (const key of current.keys()) if (!active.has(key)) current.delete(key);
    function accept(projectId: string, payload: unknown) {
      if (!isMailboxSnapshot(payload) || payload.revision === undefined) return false;
      const key = authorityKey(projectId, payload);
      const floor = active.get(key);
      if (
        floor === undefined ||
        payload.revision < floor ||
        payload.revision <= (current.get(key)?.payload.revision ?? -1)
      )
        return false;
      current.set(key, { projectId, payload });
      return true;
    }
    function incomplete() {
      return targets.some(
        ([, key, revision]) => (current.get(key)?.payload.revision ?? -1) < revision,
      );
    }
    // Keep the latest page past ring eviction. A live page can arrive before
    // its debounced summary or while HTTP is still reading an older revision.
    function applyLive(events: ReturnType<typeof useHqStore.getState>['events']) {
      let changed = false;
      for (const { type, projectId, payload } of events) {
        if (type === 'mailbox.snapshot' && accept(projectId, payload)) changed = true;
      }
      if (changed) {
        setPages([...current.values()]);
        setFailed(incomplete());
      }
    }
    applyLive(useHqStore.getState().events);
    const unsubscribe = useHqStore.subscribe((next, prev) => {
      if (next.events !== prev.events) applyLive(next.events);
    });
    const pending = new Set(
      targets
        .filter(([, key, revision]) => (current.get(key)?.payload.revision ?? -1) < revision)
        .map(([id]) => id),
    );
    setFailed(false);
    setPages([...current.values()]);
    async function refresh() {
      for (const projectId of pending) {
        if (signal.aborted) return;
        try {
          const detail = await fetchJson<{ mailboxes?: unknown }>(
            `/api/projects/${encodeURIComponent(projectId)}`,
            { signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]) },
          );
          if (signal.aborted) return;
          if (!Array.isArray(detail?.mailboxes)) throw new Error('Missing mailbox details');
          for (const payload of detail.mailboxes) accept(projectId, payload);
          setPages([...current.values()]);
        } catch {
          if (signal.aborted) return;
        }
      }
      if (!signal.aborted) setFailed(incomplete());
    }
    void refresh();
    return () => {
      unsubscribe();
      controller.abort();
    };
  }, [signature, connected]);
  return { pages, failed };
}
