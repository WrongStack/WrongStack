import { syncRecords, type RecordRequest, type RecordResult } from '@wrongstack/persistence';
import { sageRecordAdapter } from './record-adapter.js';
import type { SqliteMemoryMutationsHost } from './sqlite-memory-mutations.js';

/**
 * ADR-61e8d248: one record-level sync cycle for the SAGE owner.
 * Runs strictly inside the owner's mutation transaction (see
 * `SqliteSageStore.syncRecords`); the capture, incoming application and any
 * owner write-through roll back together on failure.
 */
export function syncSageRecords(
  host: SqliteMemoryMutationsHost,
  request: RecordRequest,
): RecordResult {
  return syncRecords(
    host.db,
    host.projectRoot,
    request,
    sageRecordAdapter({
      db: host.db,
      upsert: (memory) => host.upsertMemory(memory),
      anchors: (memory) => host.syncAnchorEdges(memory),
      deleteEdges: (node) => host.cascadeDeleteEdges(node),
    }),
  );
}
