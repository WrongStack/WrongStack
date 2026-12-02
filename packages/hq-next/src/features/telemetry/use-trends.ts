'use client';

/**
 * The cost time series from `/api/trends/cost`, polled every 30 seconds — well
 * inside the server's 5-minute buckets. A machine or project scope asks the
 * server for that breakdown instead of the fleet totals; a label scope sums
 * its machines from the per-machine breakdown of the fleet series.
 */
import { fetchJson } from '@hq/data/api';
import { useHqStore } from '@hq/data/store/index';
import type { HqTimeseriesSample } from '@wrongstack/hq';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { machineKeysWithLabel } from '@/lib/scope';
import { useFleetScope } from '@/lib/use-scope';
import { samplesForMachines } from './model';

const POLL_MS = 30_000;
const EMPTY_SAMPLES: readonly HqTimeseriesSample[] = [];

interface TrendsResult {
  query: string;
  samples: readonly HqTimeseriesSample[];
  error: string | null;
  fetchedAt: number;
}

export interface Trends {
  samples: readonly HqTimeseriesSample[];
  loading: boolean;
  error: string | null;
  /** When the latest successful series was fetched; anchors its time windows. */
  fetchedAt: number;
  refresh: () => void;
}

export function useTrends(): Trends {
  const [result, setResult] = useState<TrendsResult | null>(null);
  const [openedAt] = useState(() => Date.now());
  const sequence = useRef(0);
  const scope = useFleetScope();
  const query =
    scope.kind === 'machine'
      ? `?machineKey=${encodeURIComponent(scope.id)}`
      : scope.kind === 'project'
        ? `?projectId=${encodeURIComponent(scope.id)}`
        : '';

  const load = useCallback(async (): Promise<void> => {
    const request = ++sequence.current;
    try {
      const data = await fetchJson<{ samples: HqTimeseriesSample[] }>(`/api/trends/cost${query}`);
      if (request !== sequence.current) return;
      setResult({
        query,
        samples: Array.isArray(data.samples) ? data.samples : EMPTY_SAMPLES,
        error: null,
        fetchedAt: Date.now(),
      });
    } catch (cause) {
      if (request !== sequence.current) return;
      const error = cause instanceof Error ? cause.message : String(cause);
      const attemptedAt = Date.now();
      setResult((previous) =>
        previous?.query === query
          ? { ...previous, error }
          : { query, samples: EMPTY_SAMPLES, error, fetchedAt: attemptedAt },
      );
    }
  }, [query]);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), POLL_MS);
    return () => {
      sequence.current += 1;
      window.clearInterval(timer);
    };
  }, [load]);

  const snapshot = useHqStore((state) => state.snapshot);
  const current = result?.query === query ? result : null;
  const samples = current?.samples ?? EMPTY_SAMPLES;
  const labelKeys = useMemo(
    () => (scope.kind === 'label' ? machineKeysWithLabel(snapshot, scope.id) : null),
    [scope.kind, scope.id, snapshot],
  );
  const scoped = useMemo(
    () => (labelKeys === null ? samples : samplesForMachines(samples, labelKeys)),
    [samples, labelKeys],
  );

  return {
    samples: scoped,
    loading: current === null,
    error: current?.error ?? null,
    fetchedAt: current?.fetchedAt ?? openedAt,
    refresh: () => void load(),
  };
}
