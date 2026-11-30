import type {
  ArchitectureDecision,
  ArchitectureDecisionCompliance,
  ArchitectureDecisionContent,
} from '@wrongstack/core/storage';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { AdrClient, AdrInboxSummary, AdrPage, AdrSummary } from './adr-model';
import { normalizeAdrProposal } from './adr-model';

/** How often the registry asks whether anything changed while the page is visible. */
const SUMMARY_POLL_MS = 15_000;
/** Pages read for one listing (50 each): filtering and the lineage need the whole register. */
const MAX_PAGES = 40;
/** Transfers above this are refused before reading them; the engine enforces its own limits. */
export const ADR_IMPORT_MAX_BYTES = 128 * 1024;

export type AdrReviewAction = 'accept' | 'reject' | 'deprecate';

/**
 * The project's decision register for one surface: the listing (every page), the open record,
 * the pending count, and each operation the engine offers. Every reply is checked against the
 * request that asked for it, so a slow answer for another project or an older selection never
 * lands on what is shown now.
 */
export function useAdrRegistry(client: AdrClient, scopeKey: string) {
  const [records, setRecords] = useState<AdrSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<ArchitectureDecision | null>(null);
  const [summary, setSummary] = useState<AdrInboxSummary | null>(null);
  const [checkReport, setCheckReport] = useState<ArchitectureDecisionCompliance | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const epoch = useRef(0);
  const listSequence = useRef(0);
  const detailSequence = useRef(0);
  // The latest client answers every request, but a new client object (a host re-rendering) is
  // not a new project: only `scopeKey` starts over, so the open decision and a draft survive.
  const clientRef = useRef(client);
  clientRef.current = client;
  const run = useCallback((args: string) => clientRef.current.run(args), []);

  const refresh = useCallback(
    async (automatic = false) => {
      const generation = epoch.current;
      const sequence = ++listSequence.current;
      const current = () => generation === epoch.current && sequence === listSequence.current;
      try {
        const rows: AdrSummary[] = [];
        let offset: number | null = 0;
        let count = 0;
        for (let page = 0; offset !== null && page < MAX_PAGES; page++) {
          const reply = JSON.parse(await run(`list-json ${offset}`)) as AdrPage;
          if (!current()) return;
          rows.push(...reply.records);
          count = reply.total;
          offset = reply.nextOffset;
        }
        setRecords(rows);
        setTotal(count);
        if (!automatic) setError('');
      } catch (err) {
        if (current()) setError(String(err));
      } finally {
        if (current()) setLoading(false);
      }
    },
    [run],
  );

  const pollSummary = useCallback(async () => {
    const generation = epoch.current;
    try {
      const reply = JSON.parse(await run('summary-json')) as AdrInboxSummary;
      if (generation === epoch.current) setSummary(reply);
    } catch {
      // The listing reports engine errors; the badge just keeps its last value.
    }
  }, [run]);

  // A new project (or transport) starts from nothing: no answer for the old one may land.
  useEffect(() => {
    epoch.current++;
    setRecords([]);
    setTotal(0);
    setSelected(null);
    setSummary(null);
    setCheckReport(null);
    setNotice('');
    setError('');
    setBusy(false);
    setLoading(true);
    void refresh();
    void pollSummary();
    return () => {
      epoch.current++;
    };
  }, [scopeKey, refresh, pollSummary]);

  // Ask again when the window comes back and every so often while it is visible.
  useEffect(() => {
    const tick = () => {
      if (typeof document === 'undefined' || document.visibilityState !== 'hidden')
        void pollSummary();
    };
    window.addEventListener('focus', tick);
    const timer = setInterval(tick, SUMMARY_POLL_MS);
    return () => {
      window.removeEventListener('focus', tick);
      clearInterval(timer);
    };
  }, [pollSummary]);

  // A changed register (an agent's new proposal, a review elsewhere) refreshes the listing; the
  // open record and any draft stay, and a review of changed content is then marked stale.
  const version = summary?.version;
  useEffect(() => {
    if (version) void refresh(true);
  }, [version, refresh]);

  const show = useCallback(
    async (id: string) => {
      const generation = epoch.current;
      const sequence = ++detailSequence.current;
      setSelected(null);
      setCheckReport(null);
      setError('');
      setNotice('');
      try {
        const record = JSON.parse(await run(`show-json ${id}`)) as ArchitectureDecision;
        if (generation === epoch.current && sequence === detailSequence.current)
          setSelected(record);
      } catch (err) {
        if (generation === epoch.current && sequence === detailSequence.current)
          setError(String(err));
      }
    },
    [run],
  );

  const close = useCallback(() => {
    detailSequence.current++;
    setSelected(null);
    setCheckReport(null);
  }, []);

  /** Runs one mutation; resolves true when it succeeded and the register was read again. */
  const mutate = useCallback(
    async (args: string, success: string) => {
      const generation = epoch.current;
      setBusy(true);
      setError('');
      try {
        await run(args);
        if (generation !== epoch.current) return false;
        setNotice(success);
        void pollSummary();
        await refresh();
        return true;
      } catch (err) {
        if (generation === epoch.current) setError(String(err));
        return false;
      } finally {
        if (generation === epoch.current) setBusy(false);
      }
    },
    [run, refresh, pollSummary],
  );

  const review = useCallback(
    async (action: AdrReviewAction, reason: string, saved: string) => {
      if (!selected) return false;
      const ok = await mutate(
        `review ${JSON.stringify({ projectId: selected.projectId, id: selected.id, revision: selected.revision, contentHash: selected.contentHash, action, reason: reason.trim() })}`,
        saved,
      );
      if (ok) close();
      return ok;
    },
    [selected, mutate, close],
  );

  const save = useCallback(
    async (
      draft: ArchitectureDecisionContent,
      editing: ArchitectureDecision | null,
      saved: string,
    ) => {
      const proposal = normalizeAdrProposal(draft);
      const ok = await mutate(
        editing
          ? `revise ${JSON.stringify({ id: editing.id, revision: editing.revision, contentHash: editing.contentHash, proposal })}`
          : `propose ${JSON.stringify(proposal)}`,
        saved,
      );
      if (ok) close();
      return ok;
    },
    [mutate, close],
  );

  const runChecks = useCallback(async () => {
    if (!selected) return;
    const generation = epoch.current;
    const detail = detailSequence.current;
    setBusy(true);
    setCheckReport(null);
    setError('');
    try {
      const report = JSON.parse(
        await run(`check-json ${selected.id}`),
      ) as ArchitectureDecisionCompliance;
      if (generation === epoch.current && detail === detailSequence.current) setCheckReport(report);
    } catch (err) {
      if (generation === epoch.current) setError(String(err));
    } finally {
      if (generation === epoch.current) setBusy(false);
    }
  }, [selected, run]);

  /** The record's Markdown (`export`) or portable JSON (`export-json`) text. */
  const exportText = useCallback(
    async (format: 'markdown' | 'json') => {
      if (!selected) return null;
      const generation = epoch.current;
      try {
        const text = await run(`${format === 'json' ? 'export-json' : 'export'} ${selected.id}`);
        return generation === epoch.current ? text : null;
      } catch (err) {
        if (generation === epoch.current) setError(String(err));
        return null;
      }
    },
    [selected, run],
  );

  /** A transferred file as an editable draft: validated by the engine, never saved here. */
  const previewImport = useCallback(
    async (file: File, tooLarge: string) => {
      const generation = epoch.current;
      detailSequence.current++;
      setBusy(true);
      setError('');
      try {
        if (file.size > ADR_IMPORT_MAX_BYTES) throw new Error(tooLarge);
        const bytes = await file.arrayBuffer();
        if (generation !== epoch.current) return null;
        if (bytes.byteLength > ADR_IMPORT_MAX_BYTES) throw new Error(tooLarge);
        const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
        const proposal = JSON.parse(
          await run(`preview-import ${text}`),
        ) as ArchitectureDecisionContent;
        if (generation !== epoch.current) return null;
        setSelected(null);
        setCheckReport(null);
        return proposal;
      } catch (err) {
        if (generation === epoch.current) setError(String(err));
        return null;
      } finally {
        if (generation === epoch.current) setBusy(false);
      }
    },
    [run],
  );

  return {
    records,
    total,
    loading,
    selected,
    summary,
    checkReport,
    busy,
    error,
    notice,
    setNotice,
    setError,
    refresh: () => {
      setLoading(true);
      return refresh();
    },
    show,
    close,
    review,
    save,
    runChecks,
    exportText,
    previewImport,
  };
}

export type AdrRegistry = ReturnType<typeof useAdrRegistry>;
