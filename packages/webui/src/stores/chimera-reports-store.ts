/**
 * chimera-reports-store.ts — Per-session registry of Chimera review reports.
 *
 * ONE LIST PER TAB. A Chimera report names the session it reviewed, so it
 * belongs to that session's tab and to no other — the same positive-routing
 * rule the chat lanes follow. This store is the identity/bookkeeping layer:
 * the transcript card is the visible surface, while this store dedupes by
 * reportId so a live `chimera.report_available` event and a `chimera.reports`
 * hydration response never produce two cards for one report, and it remembers
 * which reports the user already actioned.
 *
 * Why a store at all (and not just lane messages): a report can arrive while
 * its session's lane does not exist yet or all four lane slots are taken;
 * the registry keeps it addressable so the next tab activation can
 * re-materialize the card from the server's persisted list.
 */

import { create } from 'zustand';

/** One surfacable Chimera review report for a session tab. */
export interface ChimeraReportNotice {
  /** Review run id — the dedupe key within a session. */
  reportId: string;
  sessionId: string;
  /** Human-readable summary from the live event (generic text when hydrated). */
  message: string;
  findingCount: number;
  fileCount: number;
  hasActionableFindings: boolean;
  /** ms epoch — arrival time (event) or review completion time (hydration). */
  receivedAt: number;
  /** When this tab's one-click prompt was sent to the leader; null until then. */
  actionedAt: number | null;
  /** Where the notice came from: the live event or a server list hydration. */
  source: 'event' | 'hydrate';
}

interface ChimeraReportsState {
  bySession: Record<string, ChimeraReportNotice[]>;
  /** True when a first live delivery may surface, even if history arrived first. */
  recordReport: (notice: ChimeraReportNotice) => boolean;
  markActioned: (sessionId: string, reportId: string, at: number) => void;
  /** Merge server-hydrated reports; unknown reportIds only, never clobbers actionedAt. */
  hydrateReports: (sessionId: string, notices: ChimeraReportNotice[]) => void;
  forgetSession: (sessionId: string) => void;
}

export const useChimeraReportsStore = create<ChimeraReportsState>()((set, get) => ({
  bySession: {},

  recordReport: (notice) => {
    if (!notice.reportId) return false;
    const bySession = get().bySession;
    const existing = Object.hasOwn(bySession, notice.sessionId)
      ? bySession[notice.sessionId]
      : undefined;
    const previous = existing?.find((r) => r.reportId === notice.reportId);
    if (previous) {
      // A list reply can win the race with live delivery. History never
      // creates a transcript card, so let the first event upgrade it once.
      if (previous.source !== 'hydrate' || notice.source !== 'event') return false;
      const upgraded = { ...notice, actionedAt: previous.actionedAt ?? notice.actionedAt };
      set({
        bySession: {
          ...bySession,
          [notice.sessionId]: (existing ?? []).map((r) => (r === previous ? upgraded : r)),
        },
      });
      return upgraded.actionedAt === null;
    }
    set((s) => {
      const prev = Object.hasOwn(s.bySession, notice.sessionId)
        ? (s.bySession[notice.sessionId] ?? [])
        : [];
      return {
        bySession: {
          ...s.bySession,
          [notice.sessionId]: [...prev, notice],
        },
      };
    });
    return true;
  },

  markActioned: (sessionId, reportId, at) => {
    set((s) => {
      const list = Object.hasOwn(s.bySession, sessionId) ? s.bySession[sessionId] : undefined;
      if (!list?.some((r) => r.reportId === reportId)) return s;
      return {
        bySession: {
          ...s.bySession,
          [sessionId]: list.map((r) =>
            r.reportId === reportId ? { ...r, actionedAt: r.actionedAt ?? at } : r,
          ),
        },
      };
    });
  },

  hydrateReports: (sessionId, notices) => {
    if (notices.length === 0) return;
    set((s) => {
      const existing = Object.hasOwn(s.bySession, sessionId) ? (s.bySession[sessionId] ?? []) : [];
      const known = new Set(existing.map((r) => r.reportId));
      const fresh = notices.filter((n) => {
        if (!n.reportId || n.sessionId !== sessionId || known.has(n.reportId)) return false;
        known.add(n.reportId);
        return true;
      });
      if (fresh.length === 0) return s;
      return {
        bySession: {
          ...s.bySession,
          [sessionId]: [...existing, ...fresh],
        },
      };
    });
  },

  forgetSession: (sessionId) => {
    set((s) => {
      if (!Object.hasOwn(s.bySession, sessionId)) return s;
      const next = { ...s.bySession };
      delete next[sessionId];
      return { bySession: next };
    });
  },
}));
