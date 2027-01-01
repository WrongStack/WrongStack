import { describe, expect, it } from 'vitest';
import { makePlanningDecomposer } from '../src/decompose-task.js';
import { parseSpecificationJSON } from '../src/spec-builder-parsing.js';
import { applyTaskProposal } from '../src/task-proposal.js';

describe('Wave 12C sdd regressions (F1180-F1182)', () => {
  it('F1180: makePlanningDecomposer extracts JSON array even when prose contains bracketed citations', async () => {
    const decompose = makePlanningDecomposer({
      run: async () =>
        'See [1]: [{"title":"A","description":"Do A"},{"title":"B","description":"Do B"}]',
    });
    const out = await decompose({ title: 'Big', description: 'Desc', reasons: [] });
    expect(out).toHaveLength(2);
    expect(out[0]?.title).toBe('A');
  });

  it('F1181: applyTaskProposal falls back to 2 for negative or non-finite estimateHours', () => {
    const nodes: Array<{ estimateHours: number }> = [];
    const fakeTracker = {
      addNode: (n: { estimateHours: number }) => {
        nodes.push(n);
        return { ...n, id: `n-${nodes.length}` };
      },
    };
    const fakeGraph = {
      specId: 'spec-1',
      nodes: new Map(),
      edges: [],
      addNode: () => {},
      addEdge: () => {},
      linkTaskToSpec: () => {},
    };
    applyTaskProposal(
      { id: 'spec-1', requirements: [] } as never,
      fakeTracker as never,
      fakeGraph as never,
      [
        { title: 'T1', description: 'D1', estimateHours: -5 },
        { title: 'T2', description: 'D2', estimateHours: Number.POSITIVE_INFINITY },
      ] as never,
    );
    expect(nodes[0]?.estimateHours).toBe(2);
    expect(nodes[1]?.estimateHours).toBe(2);
  });

  it('F1182: parseSpecificationJSON falls back to 1 for negative or fractional section levels', () => {
    const spec = parseSpecificationJSON(
      JSON.stringify({
        title: 'S',
        overview: 'O',
        sections: [
          { type: 'overview', title: 'T1', content: 'C', level: -3 },
          { type: 'overview', title: 'T2', content: 'C', level: 1.5 },
        ],
      }),
      'Fallback',
      'sess-1',
    );
    expect(spec.sections[0]?.level).toBe(1);
    expect(spec.sections[1]?.level).toBe(1);
  });
});
