import { describe, expect, it } from 'vitest';
import { normalizePipeline, parseDocument } from '../src/schema/parse.js';
import { formatIssues, validatePipeline } from '../src/schema/validate.js';

function issuesOf(body: string): string {
  const { pipeline, issues } = normalizePipeline(parseDocument(`loom: 1\nid: s2\n${body}`, 's2'));
  if (!pipeline) return formatIssues(issues);
  return formatIssues([...issues, ...validatePipeline(pipeline)]);
}

describe('stage 2 node rules', () => {
  it('accepts well-formed nodes of every new type', () => {
    expect(
      issuesOf(`nodes:
  a: { type: approval, message: "Go?", options: [go, stop], timeoutMs: 1000, onTimeout: stop }
  p: { type: pipeline, ref: child, with: { n: 1 } }
  m: { type: map, items: "{{ [1, 2] }}", pipeline: child, concurrency: 2, with: { n: "{{ item }}", i: "{{ index }}" } }
  w: { type: wait, ms: 10 }
  n: { type: notify, text: "done {{ m.ok }}" }
  h: { type: http, url: "https://x.test/", allowHosts: [x.test] }
output:
  ok: "{{ h.ok }}"
edges:
  - a -> p -> m -> w -> n -> h
`),
    ).toBe('');
  });

  it('reports the rules each new type enforces', () => {
    const text = issuesOf(`nodes:
  a: { type: approval, options: [go, go] }
  b: { type: approval, message: x, options: [go], onTimeout: stop }
  c: { type: approval, message: x, onTimeout: approve }
  m: { type: map, items: "{{ 1 }}", pipeline: child, concurrency: 99 }
  w: { type: wait }
  h: { type: http, url: "https://x.test/", allowHosts: [] }
  k: { type: kanban, op: explode }
  k2: { type: kanban, op: note }
  s: { type: script }
  n: { type: notify }
  p: { type: pipeline }
output:
  bad: "{{ nope }}"
`);
    for (const fragment of [
      'nodes.a.message',
      'nodes.a.options',
      'nodes.b.onTimeout',
      'warn  nodes.c.onTimeout: onTimeout has no effect without timeoutMs',
      'nodes.m.concurrency',
      'nodes.w: wait nodes need ms or untilFile',
      'nodes.h.allowHosts',
      'nodes.k.op',
      'nodes.k2.text',
      'nodes.s.code',
      'nodes.n.text',
      'nodes.p.ref',
      "output.bad: Unknown name 'nope'",
    ]) {
      expect(text).toContain(fragment);
    }
    expect(issuesOf('output: 3\nnodes:\n  a: { type: wait, ms: 1 }\n')).toContain(
      'output must be a map',
    );
  });
});
