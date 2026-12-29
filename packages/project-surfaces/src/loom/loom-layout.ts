import type { LoomGraph } from '@wrongstack/webui-protocol';

export interface LaidOutNode {
  id: string;
  /** Horizontal center; consumers with narrower cards use the same alignment. */
  x: number;
  y: number;
  reachable: boolean;
}

export const LOOM_STEP_WIDTH = 208;
export const LOOM_TERMINAL_WIDTH = 132;
const LANE = 288;
const ROW = 136;
export const LOOM_TERMINALS = ['end.success', 'end.failure'] as const;

/** Longest forward rank in one region. Break invalid draft cycles in discovery order. */
function rowsFor(ids: string[], forward: Map<string, string[]>): string[][] {
  const incoming = new Map(ids.map((id) => [id, 0]));
  const ranks = new Map(ids.map((id) => [id, 0]));
  for (const id of ids) {
    for (const to of forward.get(id) ?? []) {
      const count = incoming.get(to);
      if (count !== undefined) incoming.set(to, count + 1);
    }
  }
  const queue = ids.filter((id) => incoming.get(id) === 0);
  const visited = new Set<string>();
  let next = 0;
  let fallback = 0;
  while (visited.size < ids.length) {
    let id = queue[next];
    if (id === undefined) {
      do {
        id = ids[fallback++];
      } while (id !== undefined && visited.has(id));
      if (id === undefined) break;
    } else {
      next += 1;
    }
    if (visited.has(id)) continue;
    visited.add(id);
    for (const to of forward.get(id) ?? []) {
      const count = incoming.get(to);
      if (count === undefined || visited.has(to)) continue;
      ranks.set(to, Math.max(ranks.get(to) ?? 0, (ranks.get(id) ?? 0) + 1));
      incoming.set(to, count - 1);
      if (count === 1) queue.push(to);
    }
  }
  const rows: string[][] = [];
  for (const id of ids) {
    const rank = ranks.get(id) ?? 0;
    const row = rows[rank];
    if (row) row.push(id);
    else rows[rank] = [id];
  }
  return rows;
}

/**
 * Lay out forward paths from top to bottom. Same-rank branches get centered lanes
 * in discovery (route) order. Bounded loopbacks do not affect rank. Keep steps
 * that are disconnected from the entry below the forward graph and its outcomes.
 */
export function layoutLoomGraph(
  graph: LoomGraph,
  includeUnusedTerminals = false,
): {
  nodes: LaidOutNode[];
  terminals: LaidOutNode[];
} {
  const ids = new Set(graph.nodes.map((node) => node.id));
  const forward = new Map<string, string[]>();
  const usedTerminals = new Set<string>();
  for (const { from, to, loopMax } of graph.edges) {
    if (!ids.has(from)) continue;
    if (LOOM_TERMINALS.some((id) => id === to)) usedTerminals.add(to);
    if (loopMax !== undefined || !ids.has(to)) continue;
    const targets = forward.get(from) ?? [];
    targets.push(to);
    forward.set(from, targets);
  }
  const entry = ids.has(graph.entry) ? graph.entry : graph.nodes[0]?.id;
  const reachable = new Set(entry === undefined ? [] : [entry]);
  for (const id of reachable) {
    for (const to of forward.get(id) ?? []) reachable.add(to);
  }
  const connectedRows = rowsFor([...reachable], forward);
  const looseRows = rowsFor(
    [...ids].filter((id) => !reachable.has(id)),
    forward,
  );
  const outcomes = LOOM_TERMINALS.filter((id) => includeUnusedTerminals || usedTerminals.has(id));
  const row = (ids: readonly string[], y: number, reachable: boolean) =>
    ids.map((id, i) => ({ id, x: (i - (ids.length - 1) / 2) * LANE, y, reachable }));
  return {
    nodes: [
      ...connectedRows.flatMap((ids, i) => row(ids, i * ROW, true)),
      ...looseRows.flatMap((ids, i) => row(ids, (connectedRows.length + 1 + i) * ROW, false)),
    ],
    terminals: row(outcomes, connectedRows.length * ROW, true),
  };
}

/** Keep labels compact on the canvas; the step/route inspector shows the full text. */
export function shortLabel(text: string): string {
  if (text.length <= 36) return text;
  const last = text.charCodeAt(34);
  return `${text.slice(0, last >= 0xd800 && last <= 0xdbff ? 34 : 35)}…`;
}
