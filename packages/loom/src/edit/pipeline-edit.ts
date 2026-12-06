import {
  type Document,
  isMap,
  isPair,
  isScalar,
  isSeq,
  parseDocument,
  Scalar,
  visit,
  YAMLMap,
  YAMLSeq,
  type Node as YamlNode,
} from 'yaml';
import type { InputDef, LoopDef } from '../types.js';
import { printEdited } from './print.js';

/**
 * Edits to a pipeline's YAML text that keep everything the edit does not
 * touch (comments, order, quoting). Browser-safe: it depends on `yaml` only.
 *
 * The text stays the source of truth. A document that was not edited prints
 * back as the exact text it was read from, so opening a pipeline in the editor
 * never changes its content hash (trust and arm approvals are pinned to it).
 */

/** One edge as the graph shows it; `index` counts edges after `a -> b -> c` chains are split. */
export interface EditEdge {
  index: number;
  from: string;
  to: string;
  when?: string | undefined;
  loop?: LoopDef | undefined;
}

export interface EditModel {
  id: string;
  title?: string | undefined;
  description?: string | undefined;
  tags: string[];
  entry?: string | undefined;
  inputs: Record<string, InputDef>;
  vars: Record<string, unknown>;
  /** Node definitions as written (not normalized). */
  nodes: Record<string, Record<string, unknown>>;
  edges: EditEdge[];
}

export type MetaKey = 'id' | 'title' | 'description' | 'tags' | 'entry';

const TEMPLATE = /\{\{[\s\S]*?\}\}/g;

function plain(value: unknown): unknown {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Replaces `old.` references (not `x.old.`) in an expression. */
function renameRefs(expr: string, from: string, to: string): string {
  const re = new RegExp(`(^|[^A-Za-z0-9_.-])${escapeRegExp(from)}(?=\\.)`, 'g');
  return expr.replace(re, (_m, pre: string) => `${pre}${to}`);
}

function splitChain(text: string): string[] | null {
  if (!text.includes('->')) return null;
  const parts = text.split('->').map((p) => p.trim());
  return parts.length >= 2 && parts.every(Boolean) ? parts : null;
}

export class LoomEditError extends Error {}

/** The edges one `edges:` item holds (a chain holds several; a broken item none). */
function itemEdges(item: unknown): Omit<EditEdge, 'index'>[] {
  if (isScalar(item) && typeof item.value === 'string') {
    const parts = splitChain(item.value) ?? [];
    const out: Omit<EditEdge, 'index'>[] = [];
    for (let i = 0; i < parts.length - 1; i += 1) {
      out.push({ from: parts[i] as string, to: parts[i + 1] as string });
    }
    return out;
  }
  if (!isMap(item)) return [];
  const js = item.toJSON() as Record<string, unknown>;
  if (typeof js['from'] !== 'string' || typeof js['to'] !== 'string') return [];
  return [
    {
      from: js['from'],
      to: js['to'],
      ...(typeof js['when'] === 'string' ? { when: js['when'] } : {}),
      ...(isRecord(js['loop']) ? { loop: js['loop'] as unknown as LoopDef } : {}),
    },
  ];
}

export class PipelineEditDoc {
  private readonly doc: Document;
  private dirty = false;

  private constructor(
    private readonly original: string,
    doc: Document,
  ) {
    this.doc = doc;
  }

  /** Parse a pipeline. YAML syntax errors throw; schema problems are left to validation. */
  static parse(text: string): PipelineEditDoc {
    const doc = parseDocument(text) as unknown as Document;
    if (doc.errors.length) throw new LoomEditError(doc.errors.map((e) => e.message).join('\n'));
    if (doc.contents !== null && !isMap(doc.contents)) {
      throw new LoomEditError('A pipeline is a YAML map');
    }
    if (doc.contents === null) doc.contents = new YAMLMap();
    return new PipelineEditDoc(text, doc);
  }

  /** A new, valid pipeline with one node. */
  static create(id: string, title?: string): PipelineEditDoc {
    const lines = ['loom: 1', `id: ${id}`];
    if (title) lines.push(`title: ${JSON.stringify(title)}`);
    lines.push(
      'nodes:',
      '  start:',
      '    type: check',
      '    run: echo start',
      'edges:',
      '  - start -> end.success',
      '',
    );
    return PipelineEditDoc.parse(lines.join('\n'));
  }

  get changed(): boolean {
    return this.dirty;
  }

  toString(): string {
    if (!this.dirty) return this.original;
    return printEdited(this.original, this.doc);
  }

  model(): EditModel {
    const js = (this.doc.toJS({ maxAliasCount: 50 }) ?? {}) as Record<string, unknown>;
    const nodes: Record<string, Record<string, unknown>> = {};
    if (isRecord(js['nodes'])) {
      for (const [id, def] of Object.entries(js['nodes'])) {
        nodes[id] = isRecord(def) ? def : {};
      }
    }
    const inputs: Record<string, InputDef> = {};
    if (isRecord(js['inputs'])) {
      for (const [name, def] of Object.entries(js['inputs'])) {
        if (isRecord(def)) inputs[name] = def as unknown as InputDef;
      }
    }
    const tags = Array.isArray(js['tags'])
      ? js['tags'].filter((t): t is string => typeof t === 'string')
      : [];
    return {
      id: typeof js['id'] === 'string' ? js['id'] : '',
      ...(typeof js['title'] === 'string' ? { title: js['title'] } : {}),
      ...(typeof js['description'] === 'string' ? { description: js['description'] } : {}),
      ...(typeof js['entry'] === 'string' ? { entry: js['entry'] } : {}),
      tags,
      inputs,
      vars: isRecord(js['vars']) ? js['vars'] : {},
      nodes,
      edges: this.edges(),
    };
  }

  // ── meta ────────────────────────────────────────────────────────────────

  setMeta(key: MetaKey, value: string | string[] | undefined): void {
    if (value === undefined || value === '' || (Array.isArray(value) && value.length === 0)) {
      this.doc.delete(key);
    } else {
      this.doc.set(key, this.doc.createNode(value, { flow: Array.isArray(value) }));
    }
    this.dirty = true;
  }

  // ── nodes ───────────────────────────────────────────────────────────────

  private nodesMap(create: boolean): YAMLMap | null {
    const nodes = this.doc.get('nodes', true);
    if (isMap(nodes)) return nodes;
    if (!create) return null;
    const map = new YAMLMap();
    this.doc.set('nodes', map);
    return map;
  }

  hasNode(id: string): boolean {
    return this.nodesMap(false)?.has(id) ?? false;
  }

  addNode(id: string, fields: Record<string, unknown>): void {
    const nodes = this.nodesMap(true) as YAMLMap;
    if (nodes.has(id)) throw new LoomEditError(`There is already a node '${id}'`);
    nodes.set(id, this.doc.createNode(fields));
    this.dirty = true;
  }

  /** Set (or with `undefined`, remove) a field of a node; `path` may be dotted (`budget.maxCostUsd`). */
  setNodeField(id: string, path: string, value: unknown): void {
    if (!this.hasNode(id)) throw new LoomEditError(`No node '${id}'`);
    const keys = ['nodes', id, ...path.split('.')];
    if (value === undefined) {
      this.doc.deleteIn(keys);
      // Drop parents the removal left empty (budget: {}).
      for (let n = keys.length - 1; n > 2; n -= 1) {
        const parent = this.doc.getIn(keys.slice(0, n), true);
        if (isMap(parent) && parent.items.length === 0) this.doc.deleteIn(keys.slice(0, n));
        else break;
      }
    } else {
      const flow = isRecord(value) || Array.isArray(value);
      const node = this.doc.getIn(['nodes', id], true);
      // A node written in flow style keeps it; nested values follow their parent.
      const parentFlow = isMap(node) && node.flow === true;
      this.doc.setIn(keys, this.doc.createNode(value, { flow: flow && parentFlow }));
    }
    this.dirty = true;
  }

  removeNode(id: string): void {
    const nodes = this.nodesMap(false);
    if (!nodes?.has(id)) throw new LoomEditError(`No node '${id}'`);
    nodes.delete(id);
    this.rewriteEdges(
      this.edges().filter((e) => e.from !== id && e.to !== id),
      (e) => e,
    );
    // Loop targets that named the node fall back to their default (end.failure).
    const seq = this.edgeSeq();
    for (const item of seq?.items ?? []) {
      if (!isMap(item)) continue;
      const loop = item.get('loop', true);
      if (!isMap(loop)) continue;
      for (const key of ['onExhausted', 'onStall']) {
        if (loop.get(key) === id) loop.delete(key);
      }
    }
    if (this.doc.get('entry') === id) this.doc.delete('entry');
    this.dirty = true;
  }

  /**
   * Rename a node and every reference to it: edges, `entry`, loop targets,
   * approval `onTimeout` is a choice (untouched), and `<id>.` inside `{{ }}`
   * templates and edge guards.
   */
  renameNode(from: string, to: string): void {
    const nodes = this.nodesMap(false);
    if (!nodes?.has(from)) throw new LoomEditError(`No node '${from}'`);
    if (from === to) return;
    if (nodes.has(to)) throw new LoomEditError(`There is already a node '${to}'`);
    for (const pair of nodes.items) {
      if (isScalar(pair.key) && pair.key.value === from) pair.key.value = to;
    }
    // Node ids are referenced by `entry`, edge items and their loop targets only;
    // the same keys or `a -> b` text elsewhere (node vars, `with`) are data.
    const renameIn = (map: unknown, keys: readonly string[]): void => {
      if (!isMap(map)) return;
      for (const key of keys) {
        const value = map.get(key, true);
        if (isScalar(value) && value.value === from) value.value = to;
      }
    };
    renameIn(this.doc.contents, ['entry']);
    for (const item of this.edgeSeq()?.items ?? []) {
      if (isScalar(item) && typeof item.value === 'string') {
        const parts = splitChain(item.value);
        if (parts) item.value = parts.map((p) => (p === from ? to : p)).join(' -> ');
      } else if (isMap(item)) {
        renameIn(item, ['from', 'to']);
        renameIn(item.get('loop', true), ['onExhausted', 'onStall']);
        // Edge guards are the only `when` that is an expression over node ids.
        const when = item.get('when', true);
        if (isScalar(when) && typeof when.value === 'string') {
          when.value = renameRefs(when.value, from, to);
        }
      }
    }
    visit(this.doc, {
      Pair: (_key, pair) => {
        if (!isScalar(pair.key) || !isScalar(pair.value)) return;
        const value = pair.value.value;
        // Any key, `when` included: only `{{ }}` templates are references here
        // (edge guards were renamed as expressions above).
        if (typeof value !== 'string') return;
        if (value.includes('{{')) {
          pair.value.value = value.replace(TEMPLATE, (t) => renameRefs(t, from, to));
        }
      },
      Seq: (_key, seq) => {
        for (const item of seq.items) {
          if (!isScalar(item) || typeof item.value !== 'string') continue;
          if (item.value.includes('{{')) {
            item.value = item.value.replace(TEMPLATE, (t) => renameRefs(t, from, to));
          }
        }
      },
    });
    this.dirty = true;
  }

  // ── edges ───────────────────────────────────────────────────────────────

  private edgeSeq(): YAMLSeq | null {
    const seq = this.doc.get('edges', true);
    return isSeq(seq) ? seq : null;
  }

  edges(): EditEdge[] {
    const out: EditEdge[] = [];
    for (const item of this.edgeSeq()?.items ?? []) {
      for (const edge of itemEdges(item)) out.push({ ...edge, index: out.length });
    }
    return out;
  }

  /** The item that holds edge `index`, once chains are split (one edge per item). */
  private locate(index: number): { seq: YAMLSeq; at: number; edge: EditEdge } {
    this.splitChains();
    const seq = this.edgeSeq();
    let count = 0;
    for (let at = 0; seq && at < seq.items.length; at += 1) {
      const [edge] = itemEdges(seq.items[at]);
      if (!edge) continue;
      if (count === index) return { seq, at, edge: { ...edge, index } };
      count += 1;
    }
    throw new LoomEditError(`No edge ${index}`);
  }

  /** Split `a -> b -> c` into one item per edge so edge indexes match items. */
  private splitChains(): void {
    const seq = this.edgeSeq();
    if (!seq) return;
    const items: unknown[] = [];
    let split = false;
    for (const item of seq.items) {
      const parts =
        isScalar(item) && typeof item.value === 'string' ? splitChain(item.value) : null;
      if (parts && parts.length > 2) {
        split = true;
        for (let i = 0; i < parts.length - 1; i += 1) {
          items.push(new Scalar(`${parts[i]} -> ${parts[i + 1]}`));
        }
      } else {
        items.push(item);
      }
    }
    if (split) seq.items = items;
  }

  private edgeNode(edge: Omit<EditEdge, 'index'>): YamlNode {
    if (!edge.when && !edge.loop) return new Scalar(`${edge.from} -> ${edge.to}`);
    const value: Record<string, unknown> = { from: edge.from, to: edge.to };
    if (edge.when) value['when'] = edge.when;
    if (edge.loop) value['loop'] = plain(edge.loop);
    return this.doc.createNode(value, { flow: true }) as YamlNode;
  }

  /** Keep only `keep` (by index), each mapped through `map`, preserving untouched items. */
  private rewriteEdges(keep: EditEdge[], map: (e: EditEdge) => EditEdge): void {
    this.splitChains();
    const seq = this.edgeSeq();
    if (!seq) return;
    const byIndex = new Map(keep.map((e) => [e.index, e]));
    const items: unknown[] = [];
    let count = 0;
    for (const item of seq.items) {
      const [edge] = itemEdges(item);
      if (!edge) {
        items.push(item);
        continue;
      }
      const kept = byIndex.get(count);
      count += 1;
      if (!kept) continue;
      const next = map(kept);
      items.push(next === kept ? item : this.edgeNode(next));
    }
    seq.items = items;
  }

  addEdge(edge: Omit<EditEdge, 'index'>): number {
    let seq = this.edgeSeq();
    if (!seq) {
      seq = new YAMLSeq();
      this.doc.set('edges', seq);
    }
    this.splitChains();
    seq.items.push(this.edgeNode(edge));
    this.dirty = true;
    return this.edges().length - 1;
  }

  /** Change an edge; a key set to `undefined` is removed. */
  setEdge(index: number, patch: Partial<Omit<EditEdge, 'index'>>): void {
    const { seq, at, edge } = this.locate(index);
    const item = seq.items[at];
    const next: EditEdge = { ...edge };
    for (const [key, value] of Object.entries(patch) as [keyof EditEdge, unknown][]) {
      if (value === undefined || value === '') delete next[key];
      else (next as unknown as Record<string, unknown>)[key] = value;
    }
    if (isMap(item) && (next.when || next.loop)) {
      // Keep the item (and its comments); write only what changed.
      for (const key of ['from', 'to', 'when'] as const) {
        if (next[key] === undefined) item.delete(key);
        else if (item.get(key) !== next[key]) item.set(key, next[key]);
      }
      if (!next.loop) item.delete('loop');
      else if (JSON.stringify(item.toJSON().loop) !== JSON.stringify(next.loop)) {
        item.set('loop', this.doc.createNode(plain(next.loop), { flow: true }));
      }
    } else {
      seq.items[at] = this.edgeNode(next);
    }
    this.dirty = true;
  }

  removeEdge(index: number): void {
    const { seq, at } = this.locate(index);
    seq.items.splice(at, 1);
    this.dirty = true;
  }

  /** Move an edge up or down; guards are evaluated in order, so order matters. */
  moveEdge(index: number, to: number): void {
    const count = this.edges().length;
    if (to < 0 || to >= count || to === index) return;
    const from = this.locate(index);
    const target = this.locate(to);
    const [item] = from.seq.items.splice(from.at, 1);
    from.seq.items.splice(target.at, 0, item);
    this.dirty = true;
  }

  // ── inputs and vars ─────────────────────────────────────────────────────

  setInput(name: string, def: InputDef | undefined): void {
    if (def === undefined) {
      this.doc.deleteIn(['inputs', name]);
      const inputs = this.doc.get('inputs', true);
      if (isMap(inputs) && inputs.items.length === 0) this.doc.delete('inputs');
    } else {
      const clean = Object.fromEntries(Object.entries(def).filter(([, v]) => v !== undefined));
      if (!isMap(this.doc.get('inputs', true))) this.doc.set('inputs', new YAMLMap());
      this.doc.setIn(['inputs', name], this.doc.createNode(clean, { flow: true }));
    }
    this.dirty = true;
  }

  renameInput(from: string, to: string): void {
    const inputs = this.doc.get('inputs', true);
    if (!isMap(inputs) || !inputs.has(from)) throw new LoomEditError(`No input '${from}'`);
    if (inputs.has(to)) throw new LoomEditError(`There is already an input '${to}'`);
    for (const pair of inputs.items) {
      if (isPair(pair) && isScalar(pair.key) && pair.key.value === from) pair.key.value = to;
    }
    const re = new RegExp(`(^|[^A-Za-z0-9_-])inputs\\.${escapeRegExp(from)}(?![A-Za-z0-9_-])`, 'g');
    visit(this.doc, {
      Scalar: (_key, node) => {
        if (typeof node.value === 'string' && node.value.includes(`inputs.${from}`)) {
          node.value = node.value.replace(re, (_m, pre: string) => `${pre}inputs.${to}`);
        }
      },
    });
    this.dirty = true;
  }

  setVar(name: string, value: unknown): void {
    if (value === undefined) {
      this.doc.deleteIn(['vars', name]);
      const vars = this.doc.get('vars', true);
      if (isMap(vars) && vars.items.length === 0) this.doc.delete('vars');
    } else {
      if (!isMap(this.doc.get('vars', true))) this.doc.set('vars', new YAMLMap());
      this.doc.setIn(['vars', name], this.doc.createNode(plain(value), { flow: true }));
    }
    this.dirty = true;
  }
}

/** A node id not used yet, from a base such as the node type. */
export function freshNodeId(doc: PipelineEditDoc, base: string): string {
  const stem = base.replace(/[^A-Za-z0-9_-]/g, '_').replace(/^[^A-Za-z_]/, '_$&') || 'node';
  if (!doc.hasNode(stem)) return stem;
  for (let n = 2; ; n += 1) {
    const id = `${stem}${n}`;
    if (!doc.hasNode(id)) return id;
  }
}
