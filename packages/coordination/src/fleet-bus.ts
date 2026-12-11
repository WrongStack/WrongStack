import type { EventBus } from '@wrongstack/contracts/kernel/events';

/**
 * Single fleet-wide event with subagent attribution. Whatever a child
 * agent emits on its own EventBus gets re-published here, prefixed with
 * `subagentId` so a single subscriber can multiplex across the fleet.
 *
 * The director uses `FleetBus.filter('tool.executed', …)` to see every
 * tool call across the fleet; the TUI uses
 * `FleetBus.subscribe(id, handler)` to render a per-subagent panel.
 */
export interface FleetEvent {
  subagentId: string;
  taskId?: string | undefined;
  ts: number;
  type: string;
  payload: unknown;
}

export type FleetHandler = (event: FleetEvent) => void;

/**
 * Fan-in for per-subagent EventBuses. Each subagent's bus is plugged in
 * via `attach()`; the FleetBus re-emits every event with subagent
 * attribution. Detachment is automatic via the returned disposer — call
 * it when a subagent terminates so we don't leak listeners.
 *
 * The bus exposes two subscription modes: by `subagentId` (everything
 * from one child) and by `type` (one event-type across the fleet). They
 * compose — if you need a per-subagent + per-type slice, subscribe by
 * type and filter on `event.subagentId` in your handler.
 */
export class FleetBus {
  private readonly byId = new Map<string, Set<FleetHandler>>();
  private readonly byType = new Map<string, Set<FleetHandler>>();
  private readonly any = new Set<FleetHandler>();

  /**
   * Hook a subagent's EventBus into the fleet. Uses `onAny()` (an alias for
   * `onPattern('*')`) to forward all events with subagent attribution, so
   * new kernel event types are automatically forwarded without any manual
   * registration. `subagent.*` events are excluded because they originate
   * from MultiAgentHost on the parent bus, not the subagent's own bus.
   *
   * Returns a disposer that detaches every subscription; call on
   * subagent teardown so the listeners don't outlive the run.
   */
  attach(subagentId: string, bus: EventBus, taskId?: string): () => void {
    // Subscribe to every event on the subagent's EventBus and re-emit with
    // attribution via the onAny() alias for onPattern('*'). The payload is
    // typed as `unknown` in the FleetEvent — use the type guard in the
    // handler to narrow it.
    //
    // Skip subagent lifecycle events (subagent.*) — those are emitted by
    // MultiAgentHost on the parent EventBus, not on the subagent's own bus.
    // Forwarding them would create duplicate fleet events for the same logical
    // occurrence. Use the parent EventBus path (events.on('subagent.*')) for
    // lifecycle events instead.
    const off = bus.onAny((type, payload) => {
      if (type.startsWith('subagent.')) return;
      this.emit({ subagentId, taskId, ts: Date.now(), type, payload });
    });

    return () => {
      off();
    };
  }

  /** Subscribe to every event from one subagent. */
  subscribe(subagentId: string, handler: FleetHandler): () => void {
    let set = this.byId.get(subagentId);
    if (!set) {
      set = new Set();
      this.byId.set(subagentId, set);
    }
    set.add(handler);
    return () => {
      set.delete(handler);
      if (set.size === 0 && this.byId.get(subagentId) === set) this.byId.delete(subagentId);
    };
  }

  /** Subscribe to one event type across all subagents. */
  filter(type: string, handler: FleetHandler): () => void {
    let set = this.byType.get(type);
    if (!set) {
      set = new Set();
      this.byType.set(type, set);
    }
    set.add(handler);
    return () => {
      set.delete(handler);
      if (set.size === 0 && this.byType.get(type) === set) this.byType.delete(type);
    };
  }

  /** Subscribe to literally everything. The fleet roll-up uses this. */
  onAny(handler: FleetHandler): () => void {
    this.any.add(handler);
    return () => {
      this.any.delete(handler);
    };
  }

  emit(event: FleetEvent): void {
    // Snapshot each Set before iteration so a handler that calls its own
    // disposer (which calls set.delete(handler)) mid-emit doesn't trigger
    // engine-dependent behavior — ECMA leaves Set mutation during iteration
    // under-specified. This is the same pattern EventBus.emit() uses.
    // Each fan-out is best-effort — a misbehaving handler must not
    // bring down the bus or other handlers. Errors are swallowed
    // (matching the rest of the project's listener-error policy).
    const byId = this.byId.get(event.subagentId);
    if (byId && byId.size > 0) {
      const snapshot = [...byId];
      for (const h of snapshot) {
        try {
          h(event);
        } catch {
          /* ignore */
        }
      }
    }
    const byType = this.byType.get(event.type);
    if (byType && byType.size > 0) {
      const snapshot = [...byType];
      for (const h of snapshot) {
        try {
          h(event);
        } catch {
          /* ignore */
        }
      }
    }
    if (this.any.size > 0) {
      const snapshot = [...this.any];
      for (const h of snapshot) {
        try {
          h(event);
        } catch {
          /* ignore */
        }
      }
    }
  }

  clear(): void {
    this.byId.clear();
    this.byType.clear();
    this.any.clear();
  }
}

/**
 * Roll-up of token usage + cost across an entire director run. The
 * director's `fleet` tool returns this so the model can reason
 * about budget in its next turn ("the researcher already burned $0.40,
 * lean on summaries for the next task").
 */
export interface FleetUsage {
  /**
   * Cumulative spend for the WHOLE run, retired subagents included.
   *
   * This used to be decremented when a subagent was retired, which made the
   * figure mean "currently-live subagents" while every reader — the director's
   * budget reasoning, `fleet.json`, `director-state.json` — treated it as the
   * run total. A long orchestration that retires workers as it goes therefore
   * under-reported its own spend, and the number could only ever fall.
   * Retirement now moves a subagent's contribution into {@link retired}
   * instead of erasing it.
   */
  total: {
    input: number;
    output: number;
    cacheRead: number;
    cacheWrite: number;
    cost: number;
  };
  /** Live subagents only — retirement drops the entry to bound memory. */
  perSubagent: Record<string, SubagentUsageSnapshot>;
  /**
   * The share of {@link total} contributed by subagents no longer in
   * `perSubagent`. `total` minus `retired` is the live-only figure the old
   * decrementing behavior produced, so any consumer that genuinely wants
   * "currently live" can still compute it.
   */
  retired: {
    subagents: number;
    input: number;
    output: number;
    cacheRead: number;
    cacheWrite: number;
    cost: number;
  };
}

export interface SubagentUsageSnapshot {
  subagentId: string;
  provider?: string | undefined;
  model?: string | undefined;
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  cost: number;
  /** False after any consumed token bucket lacked a valid rate or reported cost. */
  costKnown?: boolean | undefined;
  toolCalls: number;
  iterations: number;
  startedAt: number;
  lastEventAt: number;
}

function finiteUsage(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function isValidRate(rate: number | undefined): rate is number {
  return typeof rate === 'number' && Number.isFinite(rate) && rate >= 0;
}

function bucketCost(tokens: number, rate: number | undefined): number {
  return isValidRate(rate) ? (tokens / 1_000_000) * rate : 0;
}

/**
 * Aggregates provider.response + tool.executed events from the FleetBus
 * into a live `FleetUsage` snapshot. Costs are computed by the caller
 * via a `priceLookup(subagentId)` so we don't bake provider-pricing
 * coupling into core; the CLI/tests supply a function that resolves
 * each subagent's per-token rates from the models registry.
 */
export class FleetUsageAggregator {
  private readonly perSubagent = new Map<string, SubagentUsageSnapshot>();
  private readonly total = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 };
  private readonly retired = {
    subagents: 0,
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    cost: 0,
  };
  private readonly unsub = [] as (() => void)[];

  constructor(
    bus: FleetBus,
    private readonly priceLookup?: (
      subagentId: string,
      provider?: string | undefined,
      model?: string | undefined,
    ) =>
      | {
          input?: number | undefined;
          output?: number | undefined;
          cacheRead?: number | undefined;
          cacheWrite?: number | undefined;
        }
      | undefined,
    private readonly metaLookup?: (
      subagentId: string,
    ) => { provider?: string | undefined; model?: string | undefined } | undefined,
  ) {
    this.unsub.push(bus.filter('provider.response', (e) => this.onProviderResponse(e)));
    this.unsub.push(bus.filter('tool.executed', (e) => this.onToolExecuted(e)));
    this.unsub.push(bus.filter('iteration.started', (e) => this.onIterationStarted(e)));
  }

  /**
   * Drop a terminated subagent's per-agent entry, folding its spend into
   * {@link FleetUsage.retired} so the run total stays whole.
   *
   * The per-agent map is what needed bounding — one entry per spawn, for
   * entities that will never emit again. Deducting from `total` as well (the
   * original behavior) also un-spent real tokens: a run that retires each
   * worker on completion reported a total that shrank as it made progress, and
   * the director budgets against that number.
   */
  removeSubagent(subagentId: string): void {
    const snap = this.perSubagent.get(subagentId);
    if (!snap) return;
    this.perSubagent.delete(subagentId);
    this.retired.subagents += 1;
    this.retired.input += snap.input;
    this.retired.output += snap.output;
    this.retired.cacheRead += snap.cacheRead;
    this.retired.cacheWrite += snap.cacheWrite;
    this.retired.cost += snap.cost;
  }

  /** Disposes all fleet-bus subscriptions. Call when the aggregator is no longer needed. */
  dispose(): void {
    for (const off of this.unsub) off();
    this.unsub.length = 0;
  }

  /** Live snapshot — safe to call from a tool's execute() body. */
  snapshot(): FleetUsage {
    return {
      total: { ...this.total },
      perSubagent: Object.fromEntries(
        Array.from(this.perSubagent.entries()).map(([k, v]) => [k, { ...v }]),
      ),
      retired: { ...this.retired },
    };
  }

  private ensure(subagentId: string): SubagentUsageSnapshot {
    let snap = this.perSubagent.get(subagentId);
    if (!snap) {
      const meta = this.metaLookup?.(subagentId);
      snap = {
        subagentId,
        provider: meta?.provider,
        model: meta?.model,
        input: 0,
        output: 0,
        cacheRead: 0,
        cacheWrite: 0,
        cost: 0,
        toolCalls: 0,
        iterations: 0,
        startedAt: Date.now(),
        lastEventAt: Date.now(),
      };
      this.perSubagent.set(subagentId, snap);
    }
    return snap;
  }

  private onProviderResponse(e: FleetEvent): void {
    const snap = this.ensure(e.subagentId);
    const p = e.payload as {
      usage?: {
        input?: number | undefined;
        output?: number | undefined;
        cacheRead?: number | undefined;
        cacheWrite?: number | undefined;
      };
      /** Cost the worker reported itself (an external ACP agent); skips the price table. */
      costUsd?: number | undefined;
    };
    const usage = p?.usage;
    if (!usage) return;
    const input = finiteUsage(usage.input);
    const output = finiteUsage(usage.output);
    const cacheRead = finiteUsage(usage.cacheRead);
    const cacheWrite = finiteUsage(usage.cacheWrite);
    snap.input += input;
    snap.output += output;
    snap.cacheRead += cacheRead;
    snap.cacheWrite += cacheWrite;
    this.total.input += input;
    this.total.output += output;
    this.total.cacheRead += cacheRead;
    this.total.cacheWrite += cacheWrite;
    const reported = p.costUsd;
    const price =
      typeof reported === 'number'
        ? undefined
        : this.priceLookup?.(e.subagentId, snap.provider, snap.model);
    const reportedKnown =
      typeof reported === 'number' && Number.isFinite(reported) && reported >= 0;
    const priced = (tokens: number, rate: number | undefined) => tokens === 0 || isValidRate(rate);
    if (
      !reportedKnown &&
      !(
        priced(input, price?.input) &&
        priced(output, price?.output) &&
        priced(cacheRead, price?.cacheRead) &&
        priced(cacheWrite, price?.cacheWrite)
      )
    )
      snap.costKnown = false;
    if (typeof reported === 'number' && Number.isFinite(reported) && reported > 0) {
      snap.cost += reported;
      this.total.cost += reported;
    } else if (price) {
      const delta =
        bucketCost(input, price.input) +
        bucketCost(output, price.output) +
        bucketCost(cacheRead, price.cacheRead) +
        bucketCost(cacheWrite, price.cacheWrite);
      snap.cost += delta;
      this.total.cost += delta;
    }
    snap.lastEventAt = e.ts;
  }

  private onToolExecuted(e: FleetEvent): void {
    const snap = this.ensure(e.subagentId);
    snap.toolCalls += 1;
    snap.lastEventAt = e.ts;
  }

  private onIterationStarted(e: FleetEvent): void {
    const snap = this.ensure(e.subagentId);
    snap.iterations += 1;
    snap.lastEventAt = e.ts;
  }
}
