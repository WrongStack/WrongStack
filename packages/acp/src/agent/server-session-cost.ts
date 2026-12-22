/**
 * What each ACP session has cost so far, for `usage_update.cost`.
 *
 * ACP asks for the running total of the session, so a total that is known to
 * be incomplete is left out instead of sent too low: one call without a known
 * price, or earlier turns from before this process (`session/load`, a fork).
 */
import type { EventBus, EventMap } from '@wrongstack/contracts/kernel';
import type { UsageCost } from '../types/acp-v1.js';

interface SessionCost {
  amount: number;
  complete: boolean;
  buses: WeakSet<object>;
  offs: Array<() => void>;
}

export interface SessionCosts {
  /**
   * Count everything `bus` accounts, subagents included: each session's agent
   * has its own bus. `hasHistory` marks earlier turns that nobody counted.
   */
  attach(sessionId: string, bus: Pick<EventBus, 'on'>, hasHistory: boolean): void;
  read(sessionId: string): UsageCost | undefined;
  forget(sessionId: string): void;
}

export function createSessionCosts(): SessionCosts {
  const sessions = new Map<string, SessionCost>();
  return {
    attach(sessionId, bus, hasHistory) {
      let cost = sessions.get(sessionId);
      if (!cost) {
        cost = { amount: 0, complete: !hasHistory, buses: new WeakSet(), offs: [] };
        sessions.set(sessionId, cost);
      }
      if (cost.buses.has(bus)) return;
      cost.buses.add(bus);
      const total = cost;
      const count = (e: Pick<EventMap['token.accounted'], 'deltaUsage' | 'deltaCost'>): void => {
        const used = e.deltaUsage;
        if (e.deltaCost) total.amount += e.deltaCost.total;
        else if (!used || used.input || used.output || used.cacheRead || used.cacheWrite)
          total.complete = false;
      };
      // Background agents spend between turns too, so these outlive the turn.
      cost.offs.push(bus.on('token.accounted', count), bus.on('subagent.token_accounted', count));
    },
    read(sessionId) {
      const cost = sessions.get(sessionId);
      if (!cost?.complete || !(cost.amount > 0) || !Number.isFinite(cost.amount)) return undefined;
      return { amount: Math.round(cost.amount * 1e6) / 1e6, currency: 'USD' };
    },
    forget(sessionId) {
      for (const off of sessions.get(sessionId)?.offs ?? []) off();
      sessions.delete(sessionId);
    },
  };
}
