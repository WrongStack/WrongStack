export function shouldSkipSessionDirectoryEntry(name: string): boolean {
  return (
    // Store bookkeeping sits beside the date shards and is never a session:
    // `_cas` (checkpoint blobs/manifests), `_trash` (deletion staging),
    // `_index.jsonl`, `_mailbox.jsonl`. `session-doctor.ts` states the rule
    // ("stores, not shards") and `store-rebuild.ts` skips `_cas`/`_trash`
    // explicitly, but the store's own collectors did not — so a staged copy
    // that `executeDeleteSession` left behind under
    // `_trash/<leaseId>/<index>-<basename>.jsonl` was listed as a session id,
    // and a CAS artifact was too.
    name.startsWith('_') ||
    (name.startsWith('.') && name !== '.wrongstack') ||
    name === 'shared' ||
    name === 'subagents' ||
    name === 'attachments'
  );
}

/**
 * Re-exported under the store's own name; the rule itself lives with
 * `sessionScopedPath`, which is what writes the sidecars this excludes.
 */
export { isSessionTranscriptFileName as isSessionJsonlFileName } from '../../utils/session-scoped-path.js';
