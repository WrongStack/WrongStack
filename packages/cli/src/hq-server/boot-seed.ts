/**
 * Re-seed a starting HQ server from its data directory: the event ring, alert
 * and command history, the cost series and the machine roster. Every read is
 * best-effort — a missing or unreadable store starts empty.
 *
 * @module hq-server/boot-seed
 */
import type {
  HqAlert,
  HqAlertEngine,
  HqCommandAuditEntry,
  HqCommandAuditLog,
  HqEventEnvelope,
  HqPersistence,
} from '@wrongstack/hq';

export function seedHqServerFromDisk(deps: {
  persistence: HqPersistence;
  eventLog: HqEventEnvelope[];
  maxEventLog: number;
  alertEngine: HqAlertEngine;
  auditLog: HqCommandAuditLog;
}): void {
  const { persistence, eventLog, alertEngine, auditLog } = deps;
  void persistence.eventLog.hydrate().catch(() => undefined);
  void persistence.timeseries.load().catch(() => undefined);
  persistence.eventLog
    .recent(deps.maxEventLog)
    .then((prior) => {
      // Clients may publish while the read runs: stored events go before theirs,
      // and one of theirs may already be in the store.
      const live = new Set(eventLog.map((event) => event.id));
      eventLog.unshift(...prior.filter((event) => !live.has(event.id)).reverse());
      eventLog.splice(0, Math.max(0, eventLog.length - deps.maxEventLog));
    })
    .catch(() => {});
  persistence.alertLog
    .readAll()
    .then((prior) => alertEngine.seed(prior as readonly HqAlert[]))
    .catch(() => {});
  persistence.commandLog
    .readAll()
    .then((prior) => auditLog.seed(prior as readonly HqCommandAuditEntry[]))
    .catch(() => {});
  // Machines seen before this run: they show as offline until they return.
  void persistence.machines.load().catch(() => undefined);
  void persistence.sessionHistory.load().catch(() => undefined);
  void persistence.healthHistory.load().catch(() => undefined);
}
