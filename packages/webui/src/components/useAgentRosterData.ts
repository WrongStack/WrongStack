import { useCallback, useEffect, useRef, useState } from 'react';

import { sendRosterMessage } from '@/lib/roster-ws';
import { getWSClient } from '@/lib/ws-client';
import {
  type CustomRosterStats,
  ROSTER_UPDATE_DEBOUNCE_MS,
  type RosterAgentEntry,
} from './agent-roster-data.js';

export function useAgentRosterData(): {
  customStats: CustomRosterStats[];
  catalog: RosterAgentEntry[];
  rosterLoading: boolean;
  rosterError: string | null;
  loadRoster: () => Promise<void>;
} {
  const [customStats, setCustomStats] = useState<CustomRosterStats[]>([]);
  const [catalog, setCatalog] = useState<RosterAgentEntry[]>([]);
  const [rosterLoading, setRosterLoading] = useState(false);
  const [rosterError, setRosterError] = useState<string | null>(null);

  const pending = useRef<AbortController | null>(null);
  const loadRoster = useCallback(async () => {
    pending.current?.abort();
    const request = new AbortController();
    pending.current = request;
    setRosterLoading(true);
    setRosterError(null);
    try {
      const data = (await sendRosterMessage('agent-roster.list', {}, request.signal)) as {
        roles: string[];
        stats: CustomRosterStats[];
        catalog?: RosterAgentEntry[];
      };
      if (request.signal.aborted) return;
      if (!Array.isArray(data.catalog)) throw new Error('Roster catalog unavailable');
      setCatalog(data.catalog);
      setCustomStats(Array.isArray(data.stats) ? data.stats : []);
    } catch (err) {
      if (request.signal.aborted) return;
      setRosterError(err instanceof Error ? err.message : 'Failed to load roster');
    } finally {
      if (pending.current === request) {
        pending.current = null;
        setRosterLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadRoster();
    return () => {
      pending.current?.abort();
      pending.current = null;
    };
  }, [loadRoster]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const unsub = getWSClient().on('agent-roster.updated', () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        loadRoster();
      }, ROSTER_UPDATE_DEBOUNCE_MS);
    });
    return () => {
      if (timer) clearTimeout(timer);
      unsub();
    };
  }, [loadRoster]);

  return { customStats, catalog, rosterLoading, rosterError, loadRoster };
}
