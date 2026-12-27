import type { VisualGraph } from './graph-model';

/** Walk actual directed references, retaining shortest-hop distance and cycles safely. */
export function atlasImpact(
  graph: VisualGraph,
  root: string,
  depth: number,
  direction: 'incoming' | 'outgoing',
) {
  const ids = new Set(graph.nodes.map((n) => n.id));
  const distances = new Map<string, number>();
  if (!ids.has(root)) return distances;
  distances.set(root, 0);
  const adjacent = new Map<string, string[]>();
  for (const e of graph.edges) {
    if (!ids.has(e.source) || !ids.has(e.target)) continue;
    const from = direction === 'incoming' ? e.target : e.source;
    const to = direction === 'incoming' ? e.source : e.target;
    const neighbors = adjacent.get(from);
    if (neighbors) neighbors.push(to);
    else adjacent.set(from, [to]);
  }
  const queue = [root];
  for (let i = 0; i < queue.length; i++) {
    const current = queue[i]!;
    const hop = distances.get(current)!;
    if (hop >= depth) continue;
    for (const next of adjacent.get(current) ?? [])
      if (!distances.has(next)) {
        distances.set(next, hop + 1);
        queue.push(next);
      }
  }
  return distances;
}

export function atlasSubsystems(graph: VisualGraph) {
  type Group = {
    name: string;
    nodes: VisualGraph['nodes'];
    internal: number;
    incoming: number;
    outgoing: number;
  };
  const groups = new Map<string, Group>();
  const owner = new Map<string, Group>();
  for (const node of graph.nodes) {
    let group = groups.get(node.group);
    if (!group) {
      group = { name: node.group, nodes: [], internal: 0, incoming: 0, outgoing: 0 };
      groups.set(node.group, group);
    }
    group.nodes.push(node);
    owner.set(node.id, group);
  }
  for (const edge of graph.edges) {
    const from = owner.get(edge.source);
    const to = owner.get(edge.target);
    if (!from || !to) continue;
    if (from === to) from.internal++;
    else {
      from.outgoing++;
      to.incoming++;
    }
  }
  for (const group of groups.values()) {
    group.nodes.sort(
      (a, b) =>
        Number(b.data['rank'] ?? 0) - Number(a.data['rank'] ?? 0) || a.label.localeCompare(b.label),
    );
  }
  return [...groups.values()].sort(
    (a, b) => b.nodes.length - a.nodes.length || a.name.localeCompare(b.name),
  );
}
