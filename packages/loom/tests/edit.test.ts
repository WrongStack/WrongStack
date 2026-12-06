import { describe, expect, it } from 'vitest';
import {
  freshNodeId,
  ItemEditDoc,
  LoomEditError,
  NODE_TYPES,
  nodeDefaults,
  nodeFields,
  PipelineEditDoc,
} from '../src/edit/index.js';
import { BUNDLED_LIBRARY } from '../src/library/bundled.js';
import { normalizePipeline, parseDocument } from '../src/schema/parse.js';
import { hasErrors, validatePipeline } from '../src/schema/validate.js';

function issuesOf(text: string) {
  const { pipeline, issues } = normalizePipeline(parseDocument(text, 'test'));
  return pipeline ? [...issues, ...validatePipeline(pipeline)] : issues;
}

const BUNDLED = BUNDLED_LIBRARY['pipelines/implement-review.loom.yaml'] as string;

const SAMPLE = `loom: 1
id: sample
# The steps, in order.
nodes:
  first: { type: check, run: "echo first" }
  ask:
    type: approval
    message: "Ship {{ first.output.tail }}?"   # asked after the check
    options: [go, stop]
edges:
  - first -> ask
  - { from: ask, to: end.success, when: "ask.output.choice == 'go' && first.ok" }
  - { from: ask, to: end.failure, when: else }
`;

describe('PipelineEditDoc', () => {
  it('prints an unedited pipeline back byte for byte', () => {
    for (const text of [BUNDLED, SAMPLE, `${SAMPLE.replace(/\n/g, '\r\n')}`]) {
      const doc = PipelineEditDoc.parse(text);
      doc.model();
      doc.edges();
      expect(doc.changed).toBe(false);
      expect(doc.toString()).toBe(text);
    }
  });

  it('reads the graph, splitting chains into one edge each', () => {
    const doc = PipelineEditDoc.parse(
      'loom: 1\nid: c\nnodes:\n  a: { type: switch }\n  b: { type: switch }\n  c: { type: switch }\nedges:\n  - a -> b -> c\n  - { from: c, to: end.success }\n',
    );
    expect(doc.edges().map((e) => `${e.index}:${e.from}>${e.to}`)).toEqual([
      '0:a>b',
      '1:b>c',
      '2:c>end.success',
    ]);
    doc.setEdge(1, { when: 'a.ok' });
    const text = doc.toString();
    expect(text).toContain('- a -> b\n');
    expect(text).toContain('{ from: b, to: c, when: a.ok }');
    expect(hasErrors(issuesOf(text))).toBe(false);
  });

  it('builds a valid pipeline from nothing', () => {
    const doc = PipelineEditDoc.create('fresh', 'Fresh one');
    const ask = freshNodeId(doc, 'approval');
    doc.addNode(ask, nodeDefaults('approval'));
    doc.removeEdge(0);
    doc.addEdge({ from: 'start', to: ask });
    doc.addEdge({ from: ask, to: 'end.success', when: `${ask}.output.choice == 'approve'` });
    doc.addEdge({ from: ask, to: 'end.failure', when: 'else' });
    doc.setMeta('description', 'Built in the editor');
    doc.setInput('task', { type: 'string', required: true });
    doc.setNodeField('start', 'run', 'echo {{ inputs.task }}');
    const text = doc.toString();
    expect(issuesOf(text).filter((i) => i.severity === 'error')).toEqual([]);
    const model = PipelineEditDoc.parse(text).model();
    expect(model.title).toBe('Fresh one');
    expect(Object.keys(model.nodes)).toEqual(['start', 'approval']);
    expect(model.inputs['task']).toEqual({ type: 'string', required: true });
  });

  it('every node type starts valid', () => {
    for (const type of NODE_TYPES) {
      if (type === 'pipeline' || type === 'map') continue; // need a pipeline to point at
      const doc = PipelineEditDoc.create('types');
      doc.addNode('n', nodeDefaults(type));
      doc.removeEdge(0);
      doc.addEdge({ from: 'start', to: 'n' });
      doc.addEdge({ from: 'n', to: 'end.success' });
      const errors = issuesOf(doc.toString()).filter((i) => i.severity === 'error');
      expect(errors, type).toEqual([]);
      expect(nodeFields(type).some((f) => f.key === 'title')).toBe(true);
    }
  });

  it('changes one field and leaves the rest of the text alone', () => {
    const doc = PipelineEditDoc.parse(SAMPLE);
    doc.setNodeField('first', 'run', 'echo changed');
    const before = SAMPLE.split('\n');
    const after = doc.toString().split('\n');
    expect(after).toHaveLength(before.length);
    const changed = after.filter((line, i) => line !== before[i]);
    expect(changed).toEqual(['  first: { type: check, run: echo changed }']);
    expect(doc.toString()).toContain('# asked after the check');
  });

  it('removes a field and an emptied parent', () => {
    const doc = PipelineEditDoc.parse(SAMPLE);
    doc.setNodeField('ask', 'budget.maxCostUsd', 2);
    expect(doc.model().nodes['ask']?.['budget']).toEqual({ maxCostUsd: 2 });
    doc.setNodeField('ask', 'budget.maxCostUsd', undefined);
    expect(doc.model().nodes['ask']).not.toHaveProperty('budget');
  });

  it('renames a node with its edges, guards and template references', () => {
    const doc = PipelineEditDoc.parse(SAMPLE);
    doc.renameNode('first', 'build');
    const text = doc.toString();
    expect(text).toContain('build: { type: check');
    expect(text).toContain('- build -> ask');
    expect(text).toContain("ask.output.choice == 'go' && build.ok");
    expect(text).toContain('Ship {{ build.output.tail }}?');
    expect(text.replace('echo first', '')).not.toMatch(/\bfirst\b/);
    expect(hasErrors(issuesOf(text))).toBe(false);
    expect(() => doc.renameNode('build', 'ask')).toThrow(LoomEditError);
  });

  it('leaves prose and other names that share the prefix alone on rename', () => {
    const doc = PipelineEditDoc.parse(
      'loom: 1\nid: r\nnodes:\n  review:\n    type: notify\n    text: "the review. {{ vars.review.x }} {{ review.ok }}"\nedges:\n  - review -> end.success\n',
    );
    doc.renameNode('review', 'judge');
    expect(doc.model().nodes['judge']?.['text']).toBe(
      'the review. {{ vars.review.x }} {{ judge.ok }}',
    );
  });

  it('removes a node with its edges and the loop targets that named it', () => {
    const doc = PipelineEditDoc.parse(BUNDLED);
    const before = doc.edges().length;
    doc.removeNode('collect');
    const edges = doc.edges();
    expect(edges.some((e) => e.from === 'collect' || e.to === 'collect')).toBe(false);
    expect(edges.length).toBeLessThan(before);
    expect(doc.toString()).not.toMatch(/\bcollect:/);
  });

  it('keeps loop settings on a guarded edge and reorders edges', () => {
    const doc = PipelineEditDoc.parse(SAMPLE);
    doc.addEdge({
      from: 'ask',
      to: 'first',
      when: "ask.output.choice == 'stop'",
      loop: { max: 2 },
    });
    const loopIndex = doc.edges().length - 1;
    doc.moveEdge(loopIndex, 1);
    expect(doc.edges().map((e) => e.to)).toEqual(['ask', 'first', 'end.success', 'end.failure']);
    doc.setEdge(1, { loop: { max: 3, onExhausted: 'end.failure' } });
    expect(doc.edges()[1]?.loop).toEqual({ max: 3, onExhausted: 'end.failure' });
    doc.setEdge(1, { loop: undefined, when: undefined });
    expect(doc.toString()).toContain('- ask -> first');
  });

  it('renames an input and its references', () => {
    const doc = PipelineEditDoc.parse(BUNDLED);
    doc.renameInput('checks', 'commands');
    const text = doc.toString();
    expect(text).toContain('{{ inputs.commands }}');
    expect(text).not.toContain('inputs.checks');
    expect(hasErrors(issuesOf(text))).toBe(false);
  });

  it('refuses text that is not YAML', () => {
    expect(() => PipelineEditDoc.parse('nodes: [unclosed')).toThrow(LoomEditError);
    expect(() => PipelineEditDoc.parse('- just\n- a list\n')).toThrow(LoomEditError);
  });
});

describe('ItemEditDoc', () => {
  it('edits a profile and keeps unedited text as is', () => {
    const text = BUNDLED_LIBRARY['profiles/reviewer.profile.yaml'] as string;
    const doc = ItemEditDoc.parse(text);
    expect(doc.toString()).toBe(text);
    doc.set('model', 'some-model');
    doc.set('tools', ['read', 'grep']);
    doc.set('budget.maxCostUsd', 1);
    expect(doc.values()).toMatchObject({
      id: 'reviewer',
      model: 'some-model',
      tools: ['read', 'grep'],
      budget: { maxCostUsd: 1 },
    });
    doc.set('budget.maxCostUsd', undefined);
    doc.set('tools', []);
    expect(doc.values()).not.toHaveProperty('budget');
    expect(doc.values()).not.toHaveProperty('tools');
  });
});

describe('printing edits keeps meaning', () => {
  const roundTrips = (doc: PipelineEditDoc) =>
    expect(PipelineEditDoc.parse(doc.toString()).model()).toEqual(doc.model());

  it('keeps whitespace that is the edit in a multi-line value', () => {
    const doc = PipelineEditDoc.parse(SAMPLE);
    doc.setNodeField('first', 'run', 'one\ntwo');
    roundTrips(doc);
    const again = PipelineEditDoc.parse(doc.toString());
    again.setNodeField('first', 'run', 'one\ntwo ');
    expect(PipelineEditDoc.parse(again.toString()).model().nodes['first']?.['run']).toBe(
      'one\ntwo ',
    );
    const third = PipelineEditDoc.parse(again.toString());
    third.setNodeField('first', 'run', 'one\n  two');
    expect(PipelineEditDoc.parse(third.toString()).model().nodes['first']?.['run']).toBe(
      'one\n  two',
    );
  });

  it('adds to an unindented edge list', () => {
    const text =
      'loom: 1\nid: u\nnodes:\n  a: { type: switch }\n  b: { type: switch }\nedges:\n- a -> b\n- b -> end.success\n';
    const doc = PipelineEditDoc.parse(text);
    doc.addEdge({ from: 'a', to: 'end.failure', when: 'else' });
    roundTrips(doc);
    expect(doc.edges().map((e) => `${e.from}>${e.to}`)).toEqual([
      'a>b',
      'b>end.success',
      'a>end.failure',
    ]);
  });

  it('adds a key in a four-space source', () => {
    const text =
      'loom: 1\nid: f\nnodes:\n    a:\n        type: check\n        run: echo a\nedges:\n    - a -> end.success\n';
    const doc = PipelineEditDoc.parse(text);
    doc.setNodeField('a', 'timeoutMs', 5000);
    doc.setNodeField('a', 'title', 'Check a');
    roundTrips(doc);
    expect(PipelineEditDoc.parse(doc.toString()).model().nodes['a']).toEqual({
      type: 'check',
      run: 'echo a',
      timeoutMs: 5000,
      title: 'Check a',
    });
  });

  it('round-trips after every kind of edit', () => {
    const doc = PipelineEditDoc.parse(BUNDLED);
    doc.setNodeField('review', 'title', 'Review it');
    roundTrips(doc);
    doc.renameNode('collect', 'gather');
    roundTrips(doc);
    doc.setEdge(0, { when: 'implement.ok' });
    roundTrips(doc);
    doc.addNode('extra', nodeDefaults('notify'));
    doc.addEdge({ from: 'extra', to: 'end.success' });
    roundTrips(doc);
    doc.removeNode('extra');
    roundTrips(doc);
    doc.setInput('flag', { type: 'boolean', default: false });
    roundTrips(doc);
  });
});

describe('renameNode keeps data values (F3026)', () => {
  it('renames edge, entry and loop references but not from/to/when data elsewhere', () => {
    const doc = PipelineEditDoc.parse(`loom: 1
id: p
entry: deploy
nodes:
  deploy: { type: check, run: "echo deploy" }
  mail:
    type: set
    vars:
      subject: "{{ deploy.output.exitCode }}"
      to: deploy
      from: deploy
      steps: [deploy -> later]
edges:
  - from: deploy
    to: mail
    loop: { max: 2, onExhausted: deploy }
  - mail -> deploy -> end.success
`);
    doc.renameNode('deploy', 'ship');
    const m = doc.model();
    const vars = m.nodes['mail']?.['vars'] as Record<string, unknown>;
    expect(m.entry).toBe('ship');
    expect(m.edges.map((e) => `${e.from}>${e.to}`)).toEqual([
      'ship>mail',
      'mail>ship',
      'ship>end.success',
    ]);
    expect(m.edges[0]?.loop?.onExhausted).toBe('ship');
    expect(vars['subject']).toBe('{{ ship.output.exitCode }}');
    expect(vars['to']).toBe('deploy');
    expect(vars['from']).toBe('deploy');
    expect(vars['steps']).toEqual(['deploy -> later']);
  });
});
