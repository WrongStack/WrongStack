// Encrypted private Git exchange. SAGE/Kanban record ops are applied through
// each owner's syncRecords transaction; ADR/Atlas snapshots land in an inert
// review inbox with no incoming store writes.
import { randomBytes } from 'node:crypto';
import * as fs from 'node:fs';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { atomicWrite, withFileLock } from '../../packages/persistence/dist/index.js';
import { collect, ExchangeError, localProject, requireSafe, screen } from './exchange-data.mjs';
import { bindingFor, envelope } from './exchange-envelope.mjs';
import {
  collectOutgoingRecords,
  deliverIncomingRecords,
  isRecordDomain,
  screenRecordOps,
} from './exchange-records.mjs';
import { github, maxPacket, oid, packetName } from './exchange-github.mjs';
import { digest, inspect } from './project-snapshot.mjs';

const hash = (data) => digest(JSON.stringify(data));
const snapshotDomains = (b) => b.policy.domains.filter((d) => !isRecordDomain(d));
const recordDomainsOf = (b) => b.policy.domains.filter((d) => isRecordDomain(d));
const counts = (data) =>
  Object.fromEntries(Object.entries(data).map(([domain, records]) => [domain, records.length]));
const treeHash = (rev) => hash([...rev.files].sort(([a], [b]) => (a < b ? -1 : 1)));
function incoming(parent, next) {
  requireSafe(
    next.parents.length === 1 &&
      next.parents[0] === parent.sha &&
      next.files.size === parent.files.size + 1,
    'Expected a single append',
  );
  for (const [name, sha] of parent.files)
    requireSafe(next.files.get(name) === sha, 'Modified Git history');
  const name = [...next.files.keys()].find((n) => !parent.files.has(n));
  requireSafe(packetName(name), 'Invalid exchange object');
  return name;
}

// Read backwards to the last locally pinned tip, then verify every edge
// forwards. A saved cursor always implies a durable inbox file, never vice versa.
async function pull(remote, store, signal) {
  const { binding: b, box, state, dir, save } = store;
  const head = await remote.head();
  const trail = [];
  let current = await remote.revision(head);
  while (current.sha !== state.tip) {
    signal.throwIfAborted();
    requireSafe(
      current.sha !== b.policy.base && current.parents.length === 1 && oid(current.parents[0]),
      'Rewind or non-linear exchange history',
    );
    requireSafe(trail.length < 256, 'Exchange history exceeds catch-up limit');
    trail.push(current.sha);
    current = await remote.revision(current.parents[0]);
  }
  if (!state.tree) {
    requireSafe(
      current.sha === b.policy.base && current.files.size === 1 && current.files.has('README.md'),
      'Expected a pinned README-only base',
    );
  } else requireSafe(treeHash(current) === state.tree, 'Trusted tree changed');
  requireSafe(
    state.pinned || current.sha === b.trustedHead || trail.includes(b.trustedHead),
    'Missing trusted head',
  );
  if (current.sha === b.trustedHead) state.pinned = true;
  for (const sha of trail.reverse()) {
    if (sha === b.trustedHead) state.pinned = true;
    signal.throwIfAborted();
    const next = await remote.revision(sha);
    const name = incoming(current, next);
    const bytes = await remote.read(next.files.get(name));
    const packet = box.unpack(current.sha, name, bytes);
    const { replicaId, seq } = packet;
    const hasData = packet.data !== undefined;
    const hasRecords = packet.records !== undefined;
    requireSafe(hasData || hasRecords, 'Invalid domain or replica sequence');
    const data = hasData ? packet.data : {};
    const records = hasRecords ? packet.records : {};
    const selected = hasData ? Object.keys(data) : [];
    const recordKeys = hasRecords ? Object.keys(records) : [];
    requireSafe(
      seq === (state.sequences[replicaId] ?? 0) + 1 &&
        (selected.length > 0 || recordKeys.length > 0) &&
        selected.every(
          (d) => b.policy.domains.includes(d) && !isRecordDomain(d) && Array.isArray(data[d]),
        ) &&
        recordKeys.every(
          (d) =>
            b.policy.domains.includes(d) &&
            isRecordDomain(d) &&
            Array.isArray(records[d]) &&
            records[d].length > 0 &&
            records[d].length <= 100 &&
            records[d].every((op) => op && typeof op === 'object' && !Array.isArray(op)),
        ),
      'Invalid domain or replica sequence',
    );
    if (hasData) screen(data, selected);
    if (hasRecords) screenRecordOps(records, recordKeys);
    if (replicaId === b.replicaId) {
      // A local packet not present in the durable outbox indicates a cloned
      // device or a lost/rolled-back cursor. Never adopt its sequence silently.
      requireSafe(
        state.outbox?.name === name && hash(packet) === state.outbox.hash,
        'Unrecognized local publication; re-enroll device',
      );
      if (hasRecords) await deliverIncomingRecords(store.root, b, records);
      for (const domain of selected) state.sent[domain] = hash(data[domain]);
      state.outbox = null;
    } else {
      if (hasData && selected.length) {
        const existing = inspect(dir, name);
        if (existing)
          requireSafe(digest(fs.readFileSync(existing)) === digest(bytes), 'Inbox collision');
        else await atomicWrite(path.join(dir, name), bytes, { mode: 0o600 });
        state.pending[name] = { parent: current.sha, hash: digest(bytes), counts: counts(data) };
      }
      // Record ops are applied inside each owner's write transaction; the
      // cursor below advances only after they were durably applied or parked.
      if (hasRecords) await deliverIncomingRecords(store.root, b, records);
    }
    state.sequences[replicaId] = seq;
    state.tip = sha;
    state.tree = treeHash(next);
    await save();
    current = next;
  }
  if (!state.tree) {
    state.tree = treeHash(current);
    await save();
  }
  return current;
}

function openStore(local, binding, box, root) {
  const dir = path.join(local, 'state', 'sync');
  const file = path.join(dir, 'exchange.bin');
  const existing = inspect(dir, 'exchange.bin');
  if (existing) requireSafe(fs.statSync(file).size <= 4 * 1024 * 1024, 'Invalid exchange cursor');
  const state = existing
    ? box.load(fs.readFileSync(file))
    : {
        version: 1,
        replicaId: binding.replicaId,
        tip: binding.policy.base,
        sequences: {},
        sent: {},
        pending: {},
        outbox: null,
      };
  const save = async () => {
    const bytes = box.save(state);
    requireSafe(bytes.length <= 4 * 1024 * 1024, 'Exchange cursor limit reached');
    await atomicWrite(file, bytes, { mode: 0o600 });
  };
  return { binding, box, state, dir, save, root };
}
function changes(data, state) {
  // Missing stores and empty projections do not authorize remote deletion.
  return Object.fromEntries(
    Object.entries(data).filter(
      ([domain, rows]) => rows.length && hash(rows) !== state.sent[domain],
    ),
  );
}
async function deliver(ctx, store, signal) {
  const { binding: b, box, state, save } = store;
  const remote = github(b, signal);
  const initial = state.sequences[b.replicaId] ?? 0;
  const snapshots = snapshotDomains(b);
  const recordDomains = recordDomainsOf(b);
  for (let turn = 0; turn < 3; turn++) {
    const base = await pull(remote, store, signal);
    if ((state.sequences[b.replicaId] ?? 0) > initial) return 'confirmed';
    const local = localProject(ctx, b.policy.projectId);
    const data = snapshots.length ? changes(collect(ctx.root, local, snapshots), state) : {};
    const records = recordDomains.length
      ? await collectOutgoingRecords(ctx.root, b, recordDomains)
      : {};
    const hasData = Object.keys(data).length > 0;
    const recordKeys = Object.keys(records);
    if (!hasData && !recordKeys.length) {
      // A failed attempt can become obsolete while offline. After checking the
      // remote, retire the intent instead of advertising a permanent backlog.
      if (state.outbox) {
        state.outbox = null;
        await save();
      }
      return 'unchanged';
    }
    if (recordKeys.length) screenRecordOps(records, recordKeys);
    const packet = { version: 1, replicaId: b.replicaId, seq: initial + 1 };
    if (hasData) packet.data = data;
    if (recordKeys.length) packet.records = records;
    // Queue only the intent. Re-read allowlisted data before retrying instead
    // of uploading an obsolete copy after a memory has become private.
    if (!state.outbox || state.outbox.hash !== hash(packet)) {
      state.outbox = { name: `${randomBytes(16).toString('hex')}.bin`, hash: hash(packet) };
      await save();
    }
    const bytes = box.pack(base.sha, state.outbox.name, packet);
    requireSafe(bytes.length <= maxPacket, 'Compressed exchange packet too large');
    signal.throwIfAborted();
    if (await remote.append(base, state.outbox.name, bytes)) {
      await pull(remote, store, signal);
      requireSafe(!state.outbox, 'Publication not yet confirmed');
      return 'published';
    }
    await delay(200 * (turn + 1), undefined, { signal });
  }
  throw new ExchangeError('Concurrent publications; retry later');
}

async function run(ctx, b, mode, arg, signal) {
  const local = localProject(ctx, b.policy.projectId);
  const box = envelope(b);
  const dir = path.join(local, 'state', 'sync');
  const snapshots = snapshotDomains(b);
  const recordDomains = recordDomainsOf(b);
  async function previewChanged(state) {
    const changed = snapshots.length
      ? counts(changes(collect(ctx.root, local, snapshots), state))
      : {};
    const records = recordDomains.length
      ? await collectOutgoingRecords(ctx.root, b, recordDomains)
      : {};
    for (const [domain, ops] of Object.entries(records)) changed[domain] = ops.length;
    return changed;
  }
  if (!inspect(local, 'state/sync')) {
    if (mode === 'preview')
      return { mode, changed: await previewChanged({ sent: {} }), pending: {} };
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
  async function locked() {
    signal.throwIfAborted();
    const store = openStore(local, b, box, ctx.root);
    const { state } = store;
    if (mode === 'preview')
      return { mode, changed: await previewChanged(state), pending: state.pending };
    if (mode === 'inbox')
      return { pending: state.pending, queued: Boolean(state.outbox), head: state.tip };
    if (mode === 'review' || mode === 'ack') {
      requireSafe(packetName(arg) && Object.hasOwn(state.pending, arg), 'Unknown pending packet');
      const entry = state.pending[arg];
      const file = inspect(dir, arg);
      requireSafe(file && fs.statSync(file).size <= maxPacket, 'Missing inbox packet');
      const bytes = fs.readFileSync(file);
      requireSafe(digest(bytes) === entry.hash, 'Inbox packet changed');
      const packet = box.unpack(entry.parent, arg, bytes);
      if (mode === 'review') {
        // Explicit plaintext export only; no data on stdout or in the checkout.
        const name = `review-${arg}.json`;
        fs.writeFileSync(path.join(path.dirname(b.file), name), JSON.stringify(packet, null, 2), {
          flag: 'wx',
          mode: 0o600,
        });
        return { review: name };
      }
      delete state.pending[arg];
      await store.save();
      return { acknowledged: arg };
    }
    const status = await deliver(ctx, store, signal);
    return { status, pending: Object.keys(state.pending).length, head: state.tip };
  }
  return mode === 'preview'
    ? locked()
    : withFileLock(path.join(dir, 'exchange.bin'), locked, { timeoutMs: 2000, staleMs: 900000 });
}

export async function exchangeCommand(ctx, mode, arg, sleep = delay) {
  const stop = new AbortController();
  const cancel = () => stop.abort();
  process.on('SIGINT', cancel);
  process.on('SIGTERM', cancel);
  try {
    requireSafe(
      ['review', 'ack'].includes(mode)
        ? packetName(arg)
        : ['authorize', 'preview', 'once', 'watch', 'inbox'].includes(mode) && arg === undefined,
      'Use exchange authorize | preview | once | watch | inbox | review PACKET | ack PACKET',
    );
    if (mode === 'authorize') return bindingFor(ctx.root, true);
    const initial = bindingFor(ctx.root);
    const scheduled = mode === 'watch';
    const interval = initial.intervalMinutes;
    if (scheduled)
      requireSafe(
        Number.isSafeInteger(interval) && interval >= 5 && interval <= 1440,
        'Explicit intervalMinutes (5–1440) required for watch',
      );
    let failures = 0;
    do {
      const b = bindingFor(ctx.root);
      requireSafe(hash(b) === hash(initial), 'Local binding changed; restart exchange');
      const signal = AbortSignal.any([stop.signal, AbortSignal.timeout(300000)]);
      try {
        const summary = await run(ctx, b, mode, arg, signal);
        if (!scheduled) return summary;
        process.stdout.write(`${JSON.stringify(summary)}\n`);
        failures = 0;
      } catch (error) {
        if (!scheduled || !error.retryable || ++failures > 3) throw error;
        process.stderr.write('Temporary exchange failure; retry pending\n');
      }
      const wait = failures ? 5000 * 2 ** failures + Math.random() * 2000 : interval * 60000;
      await sleep(wait, undefined, { signal: stop.signal });
    } while (!stop.signal.aborted);
  } catch (error) {
    if (stop.signal.aborted) return { status: 'stopped' };
    if (error instanceof ExchangeError) throw error;
    throw new ExchangeError('Exchange stopped; check binding, local stores, lock and keys');
  } finally {
    process.off('SIGINT', cancel);
    process.off('SIGTERM', cancel);
  }
}
