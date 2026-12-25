import type { Specification } from '@wrongstack/contracts/types';
import { DefaultTaskStore, TaskTracker } from '@wrongstack/core/tasking';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { appendTaskProposal } from '../src/task-proposal.js';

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
  appendTaskProposal(spec, tracker, graph, tasks);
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
