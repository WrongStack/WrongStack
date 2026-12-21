// Record-op bridge for the private Git exchange (ADR-61e8d248).
// The exchange process never opens owner journals directly: every call goes
// through the owner store's syncRecords op so capture, merge and application
// share the owner's write transaction.
import { ExchangeError, screen } from './exchange-data.mjs';

export const recordDomains = new Set(['sage', 'kanban']);
export const isRecordDomain = (domain) => recordDomains.has(domain);

function asExchangeError(error) {
  if (error instanceof ExchangeError) return error;
  const message = error instanceof Error ? error.message : '';
  return new ExchangeError(message || 'Record synchronization failed');
}

async function openOwner(root, domain) {
  if (domain === 'sage') {
    const { SqliteSageStore } = await import('../../packages/sage/dist/index.js');
    const store = new SqliteSageStore({ projectRoot: root });
    return {
      sync: (request) => store.syncRecords(request),
      close: async () => {
        await store.drainMutations().catch(() => {});
        store.close();
      },
    };
  }
  if (domain === 'kanban') {
    const { SqliteKanbanStorage } = await import('../../packages/kanban/dist/index.js');
    const storage = await SqliteKanbanStorage.open(root);
    return {
      sync: (request) => storage.syncRecords(request),
      close: async () => {
        storage.close();
      },
    };
  }
  throw new ExchangeError(`Unsupported record domain: ${domain}`);
}

function requestFor(binding, root, incoming) {
  return {
    scope: binding.channel,
    projectId: binding.policy.projectId,
    replicaId: binding.replicaId,
    root,
    incoming,
    initialize: true,
  };
}

export async function syncRecordDomain(root, binding, domain, incoming) {
  const owner = await openOwner(root, domain);
  try {
    return await owner.sync(requestFor(binding, root, incoming));
  } catch (error) {
    throw asExchangeError(error);
  } finally {
    await owner.close();
  }
}

// Collect pending outgoing ops for each allowed record domain. Opening the
// owner also initializes the journal + capture triggers on first run.
export async function collectOutgoingRecords(root, binding, domains) {
  const records = {};
  for (const domain of domains) {
    const result = await syncRecordDomain(root, binding, domain, []);
    if (result.outgoing.length) records[domain] = result.outgoing;
  }
  return records;
}

export async function deliverIncomingRecords(root, binding, records) {
  for (const [domain, ops] of Object.entries(records)) {
    await syncRecordDomain(root, binding, domain, ops);
  }
}

export function screenRecordOps(records, keys) {
  const payloads = [];
  for (const key of keys) {
    for (const op of records[key]) {
      if (op.payload !== null && op.payload !== undefined) payloads.push(op.payload);
    }
  }
  screen({ payloads }, ['payloads']);
}
