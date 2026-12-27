/** Shapes of the code map graph, shared by the model and its analysis. */
type GraphNodeKind = 'package' | 'file' | 'symbol';
export type GraphRefType = 'call' | 'import' | 'type_ref' | 'inherit' | 'implement';

export interface GraphNodeData {
  id: string;
  label: string;
  kind: GraphNodeKind;
  package?: string | undefined;
  file?: string | undefined;
  symbolId?: number | undefined;
  symbolKind?: string | undefined;
  symbolCount?: number | undefined;
  fileCount?: number | undefined;
  lang?: string | undefined;
  line?: number | undefined;
  signature?: string | undefined;
  scope?: string | undefined;
  external?: boolean | undefined;
  /**
   * Global PageRank centrality, re-normalised to a 1.0 maximum within the
   * drill-down level being rendered. Absent until the rank pass has run.
   */
  rank?: number | undefined;
  /** Plain-language description from the concept layer, when enriched. */
  concept?: string | undefined;
  /** 1-based inclusive source span the concept summary was drawn from. */
  crux?: { start: number; end: number } | undefined;
  /** Subsystem this node belongs to, when one was derived. */
  subsystem?: string | undefined;
  /** `files.mtime_ms`, for recency shading. */
  lastModifiedMs?: number | undefined;
  /** Number of active SAGE memories anchored to this node. */
  memoryCount?: number | undefined;
  /** Active SAGE institutional memories anchored to this node. */
  memories?: Array<{ id: string; kind: string; text: string }> | undefined;
  /** True when WrongTrace marks this file as fragile / high-churn. */
  isFragile?: boolean | undefined;
  /** Number of recent edit/revert thrashing cycles reported by WrongTrace. */
  thrashingCount?: number | undefined;
  /** WrongTrace file health score (0..100). */
  healthScore?: number | undefined;
  /** Active WrongTrace file lock owner when locked by an agent. */
  lockOwner?: string | undefined;
}

export interface GraphEdgeData {
  source: string;
  target: string;
  weight: number;
  refType: GraphRefType;
}

export interface CodeMapGraphResponse {
  nodes: GraphNodeData[];
  edges: GraphEdgeData[];
}
