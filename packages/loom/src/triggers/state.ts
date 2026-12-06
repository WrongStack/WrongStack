import { readTextOrNull, writeFileAtomic } from '../fs-util.js';
import type { KanbanClaim } from '../ports.js';

/**
 * Durable trigger bookkeeping in `<projectState>/loom/triggers.json`: when each
 * cron trigger last fired, webhook delivery ids already seen, and the Kanban
 * claims whose runs are not settled yet. One `serve` process writes it (it holds
 * the scheduler lease), so writes need no extra lock.
 */

export interface QueueClaim {
  /** `tier:id#triggerIndex` */
  trigger: string;
  runId: string;
  claim: KanbanClaim;
  leaseTtlMs: number;
}

export interface TriggerState {
  version: 1;
  lastFire: Record<string, number>;
  /** Trigger key → recent delivery ids (newest last, capped). */
  deliveries: Record<string, string[]>;
  claims: QueueClaim[];
  /** Trigger key → run ids it started that may still be active. */
  active: Record<string, string[]>;
}

const DELIVERY_CAP = 500;

export function emptyTriggerState(): TriggerState {
  return { version: 1, lastFire: {}, deliveries: {}, claims: [], active: {} };
}

export class TriggerStateStore {
  private cache: TriggerState | null = null;

  constructor(private readonly file: string) {}

  async load(): Promise<TriggerState> {
    if (this.cache) return this.cache;
    const text = await readTextOrNull(this.file);
    let state = emptyTriggerState();
    if (text) {
      try {
        state = { ...emptyTriggerState(), ...(JSON.parse(text) as Partial<TriggerState>) };
      } catch {
        // A torn write from a crash: start from empty bookkeeping (claims recover via lease expiry).
      }
    }
    this.cache = state;
    return state;
  }

  async save(): Promise<void> {
    if (this.cache) await writeFileAtomic(this.file, `${JSON.stringify(this.cache, null, 2)}\n`);
  }

  async hasDelivery(trigger: string, id: string): Promise<boolean> {
    return ((await this.load()).deliveries[trigger] ?? []).includes(id);
  }

  async recordDelivery(trigger: string, id: string): Promise<void> {
    const state = await this.load();
    const list = state.deliveries[trigger] ?? [];
    if (list.includes(id)) return;
    list.push(id);
    state.deliveries[trigger] = list.slice(-DELIVERY_CAP);
    await this.save();
  }
}
