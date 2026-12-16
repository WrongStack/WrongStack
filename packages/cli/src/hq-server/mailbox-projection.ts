import type { HqMailboxSnapshotPayload } from '@wrongstack/hq';
import type { ConnectedClient } from './types.js';

interface Report {
  projectId: string;
  machineId: string;
  snapshot: HqMailboxSnapshotPayload;
  observedMs: number;
  lastActivityAt: string;
}

/** Revision wins over delivery order and clock skew. Compare time only for
 * equal watermarks (presence refreshes) or two legacy publishers. */
export function olderReport(
  candidate: HqMailboxSnapshotPayload,
  current: HqMailboxSnapshotPayload,
  candidateTime = Date.parse(candidate.observedAt ?? ''),
  currentTime = Date.parse(current.observedAt ?? ''),
): boolean {
  if (candidate.revision !== current.revision)
    return (candidate.revision ?? -1) < (current.revision ?? -1);
  return candidateTime < currentTime;
}

/** A newer report can have fewer messages after deletion. Never sum publishers. */
export function latestMailboxReports(clients: Iterable<ConnectedClient>): Report[] {
  const reports = new Map<string, Report>();
  for (const client of clients) {
    const machineId = client.machineId || client.project.machineId || '';
    for (const snapshot of client.mailboxes.values()) {
      const key = JSON.stringify([
        client.projectId,
        machineId || client.clientId,
        snapshot.mailboxId,
      ]);
      const time = Date.parse(snapshot.observedAt ?? '');
      const observedMs = Number.isFinite(time) ? time : Date.parse(client.connectedAt);
      const previous = reports.get(key);
      if (previous && olderReport(snapshot, previous.snapshot, observedMs, previous.observedMs))
        continue;
      let latest = '';
      for (const m of snapshot.messages) {
        if (m.timestamp > latest) latest = m.timestamp;
        if (m.completedAt && m.completedAt > latest) latest = m.completedAt;
      }
      reports.set(key, {
        projectId: client.projectId,
        machineId,
        snapshot,
        observedMs,
        lastActivityAt: latest || client.connectedAt,
      });
    }
  }
  return [...reports.values()];
}
