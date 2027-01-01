import { describe, expect, it } from 'vitest';
import { SpecParser } from '../src/spec-parser.js';
import { SPEC_TEMPLATES, templateToMarkdown } from '../src/spec-templates.js';
import { TaskGenerator } from '../src/task-generator.js';

describe('Wave 4 SDD regressions (F979, F980, F981)', () => {
  it('F979: templateToMarkdown emits H2 headings parsed by SpecParser', () => {
    const feature = SPEC_TEMPLATES.find((t) => t.id === 'feature')!;
    const md = templateToMarkdown(feature, 'Demo');
    const parsed = new SpecParser().parse(md);
    expect(parsed.sections.length).toBeGreaterThanOrEqual(3);
    expect(md).toContain('## Requirements');
  });

  it('F980: multi-line HTML comment closing on a commented heading does not exit Requirements', () => {
    const md = [
      '# Spec',
      '## Requirements',
      '- REQ-1: First requirement',
      '<!--',
      '## Notes -->',
      '- REQ-2: Second requirement',
    ].join('\n');
    const parsed = new SpecParser().parse(md);
    expect(parsed.requirements).toHaveLength(2);
  });

  it('F981: ensureRequirementCoverage links blockedBy edges from newly added tasks to existing covered tasks', () => {
    let seq = 0;
    const nodes = new Map<string, Record<string, unknown>>();
    const edges: Array<{ from: string; to: string; type: string }> = [];
    const tracker = {
      addNode(input: Record<string, unknown>) {
        const id = `t-${++seq}`;
        const node = { id, ...input };
        nodes.set(id, node);
        return node;
      },
      addDependency(from: string, to: string) {
        edges.push({ from, to, type: 'depends_on' });
        return true;
      },
      getGraph() {
        return { specId: 's1', nodes, edges };
      },
    };
    const existing = tracker.addNode({
      title: 'Already covered REQ-1',
      description: 'Existing task',
      specRequirementId: 'REQ-1',
    });
    const gen = new TaskGenerator({ taskTracker: tracker as never });
    const spec = {
      id: 's1',
      title: 'Spec',
      version: '0.1.0',
      sections: [],
      requirements: [
        {
          id: 'REQ-1',
          description: 'First req',
          type: 'functional',
          priority: 'high',
          blockedBy: ['REQ-2'],
        },
        { id: 'REQ-2', description: 'Second req', type: 'functional', priority: 'high' },
      ],
    };
    const added = gen.ensureRequirementCoverage(spec as never, tracker.getGraph() as never);
    const req2Task = added.find((t) => t.specRequirementId === 'REQ-2');
    expect(edges).toContainEqual({ from: req2Task?.id, to: existing.id, type: 'depends_on' });
  });
});
