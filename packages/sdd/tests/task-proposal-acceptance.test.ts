import type { Specification } from '@wrongstack/contracts/types';
import { DefaultTaskStore, TaskTracker } from '@wrongstack/core/tasking';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { splitGraphNode } from '../src/graph-split.js';
import { applyTaskProposal } from '../src/task-proposal.js';

const spec = {
  id: 'spec-1',
  title: 'Export',
  requirements: [
    {
      id: 'req-1',
      description: 'Export records',
      type: 'functional',
      priority: 'high',
      acceptanceCriteria: ['The file has a header row', '$ npm test'],
    },
  ],
} as unknown as Specification;

async function propose(tasks: Record<string, unknown>[]) {
  const tracker = new TaskTracker({ store: new DefaultTaskStore() });
  const graph = await tracker.createGraph(spec.id, spec.title);
  applyTaskProposal(spec, tracker, graph, tasks);
  return tracker.getAllNodes();
}

afterEach(() => vi.unstubAllEnvs());

describe('a proposed task that covers a requirement', () => {
  it('carries the requirement criteria and its marked command', async () => {
    const [node, ...rest] = await propose([
      { title: 'Write the exporter', description: 'Do it', specRequirementId: 'req-1' },
    ]);
    expect(rest).toEqual([]);
    expect(node?.description).toContain('**Acceptance Criteria:**\n- The file has a header row');
    expect(node?.metadata).toMatchObject({
      verificationCommand: 'npm test',
      verificationCommandSource: 'acceptance',
    });
  });

  it('keeps the criteria the model wrote itself', async () => {
    const description = 'Do it\n\n**Acceptance Criteria:**\n- Mine';
    const [node] = await propose([{ title: 'A', description, specRequirementId: 'req-1' }]);
    expect(node?.description).toBe(description);
  });

  it('does not hold each part of a shared requirement to all of its criteria', async () => {
    const nodes = await propose([
      { title: 'A', description: 'first half', specRequirementId: 'req-1' },
      { title: 'B', description: 'second half', specRequirementId: 'req-1', dependsOn: ['A'] },
    ]);
    expect(nodes.map((n) => n.description)).toEqual(['first half', 'second half']);
    expect(nodes.every((n) => n.metadata?.verificationCommand === undefined)).toBe(true);
  });

  it('attaches no command when the switch is 0', async () => {
    vi.stubEnv('WRONGSTACK_SDD_VERIFY_FROM_ACCEPTANCE', '0');
    const [node] = await propose([{ title: 'A', description: 'x', specRequirementId: 'req-1' }]);
    expect(node?.description).toContain('**Acceptance Criteria:**');
    expect(node?.metadata?.verificationCommand).toBeUndefined();
  });
});

describe('a second proposal', () => {
  async function plan(tasks: Record<string, unknown>[]) {
    const tracker = new TaskTracker({ store: new DefaultTaskStore() });
    const graph = await tracker.createGraph(spec.id, spec.title);
    const apply = (next: Record<string, unknown>[]) =>
      applyTaskProposal(spec, tracker, graph, next);
    apply(tasks);
    const titles = () => tracker.getAllNodes().map((node) => `${node.title}:${node.status}`);
    const named = (title: string) => tracker.getAllNodes().find((node) => node.title === title)!;
    return { tracker, graph, apply, titles, named };
  }
  const covering = (title: string, more: object = {}) => ({
    title,
    description: 'd',
    specRequirementId: 'req-1',
    ...more,
  });

  it('replaces the tasks nobody started', async () => {
    const { apply, titles, graph, named } = await plan([
      covering('A'),
      { title: 'B', dependsOn: ['A'] },
    ]);
    apply([covering('A', { description: 'new' }), { title: 'C', dependsOn: ['A'] }]);
    expect(titles()).toEqual(['A:pending', 'C:pending']);
    expect(named('A').description).toContain('new\n\n**Acceptance Criteria:**');
    expect(graph.edges.map((edge) => [edge.from, edge.to])).toEqual([
      [named('A').id, named('C').id],
    ]);
    expect(graph.rootNodes.every((id) => graph.nodes.has(id))).toBe(true);
  });

  it('keeps started and finished work, and links new tasks to it', async () => {
    const { tracker, apply, titles, named } = await plan([covering('A'), { title: 'B' }]);
    const finished = named('A').id;
    tracker.updateNodeStatus(finished, 'completed');
    apply([covering('A'), { title: 'C', dependsOn: ['t1'] }]);
    expect(titles()).toEqual(['A:completed', 'C:pending']);
    expect(tracker.getBlockers(named('C').id)).toEqual([finished]);
  });

  it('replaces a split task with its parts, but not when a part was started', async () => {
    const split = async () => {
      const made = await plan([covering('A'), { title: 'B' }]);
      const parts = splitGraphNode(made.tracker, made.named('B').id, [
        { title: 'B1', description: 'x' },
        { title: 'B2', description: 'x' },
      ]);
      return { ...made, parts };
    };
    const open = await split();
    open.apply([covering('N')]);
    expect(open.titles()).toEqual(['N:pending']);
    const busy = await split();
    busy.tracker.updateNodeStatus(busy.parts[0]!, 'completed');
    busy.apply([covering('N')]);
    expect(busy.titles()).toEqual(['B:completed', 'B1:completed', 'N:pending']);
  });

  it('still covers a requirement the new list forgot', async () => {
    const { apply, graph } = await plan([covering('A')]);
    apply([{ title: 'C' }]);
    expect(
      [...graph.nodes.values()].filter((node) => node.specRequirementId === 'req-1'),
    ).toHaveLength(1);
  });
});
