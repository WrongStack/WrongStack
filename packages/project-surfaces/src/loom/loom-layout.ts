import type { LoomGraph } from '@wrongstack/webui-protocol';

export interface LaidOutNode {
  id: string;
  x: number;
  y: number;
}

// Wide enough for a guard label between two 170px nodes.
const COLUMN = 320;
const ROW = 120;
const TERMINALS = new Set(['end.success', 'end.failure']);

/**
 * Columns by distance from the entry along forward edges (a loop's back edge
 * does not push its target right), rows by order within a column. Terminals
 * get a column after the last node. Deterministic: the same graph always lays
 * out the same way.
 */
export function layoutLoomGraph(graph: LoomGraph): {
  nodes: LaidOutNode[];
  terminals: LaidOutNode[];
} {
  const ids = graph.nodes.map((n) => n.id);
  const forward = new Map<string, string[]>();
  for (const edge of graph.edges) {
    if (edge.loopMax !== undefined || TERMINALS.has(edge.to)) continue;
    forward.set(edge.from, [...(forward.get(edge.from) ?? []), edge.to]);
  }
  const level = new Map<string, number>();
  const entry = graph.entry || ids[0];
  if (entry) level.set(entry, 0);
  const queue = entry ? [entry] : [];
  // Longest path over the acyclic forward edges, bounded so a stray cycle cannot spin.
  for (let steps = 0; queue.length > 0 && steps < ids.length * ids.length + 10; steps += 1) {
    const id = queue.shift() as string;
    const next = (level.get(id) ?? 0) + 1;
    for (const to of forward.get(id) ?? []) {
      if ((level.get(to) ?? -1) < next && next <= ids.length) {
        level.set(to, next);
        queue.push(to);
      }
    }
  }
  const rows = new Map<number, number>();
  const placed = new Map<string, LaidOutNode>();
  for (const id of ids) {
    const column = level.get(id);
    if (column === undefined) continue;
    const row = rows.get(column) ?? 0;
    rows.set(column, row + 1);
    placed.set(id, { id, x: column * COLUMN, y: row * ROW });
  }
  // Unreachable nodes get a row of their own below everything else (and below
  // both terminals): set among the reachable ones, a route passing behind one
  // would read as if it went through it.
  const spareRow = Math.max(2, ...rows.values());
  let spare = 0;
  for (const id of ids) {
    if (!placed.has(id)) placed.set(id, { id, x: spare++ * COLUMN, y: spareRow * ROW });
  }
  const nodes = ids.map((id) => placed.get(id) as LaidOutNode);
  const usedTerminals = [...new Set(graph.edges.map((e) => e.to).filter((t) => TERMINALS.has(t)))];
  const lastColumn = Math.max(0, ...level.values(), spare - 1) + 1;
  const terminals = usedTerminals.map((id, i) => ({ id, x: lastColumn * COLUMN, y: i * ROW }));
  return { nodes, terminals };
}

/** Long guards are cut on the canvas; the full text is in the inspector. */
export function shortLabel(text: string): string {
  return text.length > 36 ? `${text.slice(0, 35)}…` : text;
}
