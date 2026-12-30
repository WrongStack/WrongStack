import type { ExploreCompanion } from '@wrongstack/coordination';
import { describe, expect, it, vi } from 'vitest';
import { makeProviderClassifier } from '../src/dispatch-classifier.js';
import { createExploreCompanionRegistry } from '../src/host-explore-companion-registry.js';

describe('fleet registry dispose and classifier content-block regressions', () => {
  it('does not create new companions in ensure() after disposeAll()', () => {
    const create = vi.fn(() => ({ stop: vi.fn() }) as unknown as ExploreCompanion);
    const reg = createExploreCompanionRegistry({ create });
    reg.ensure('s1');
    expect(create).toHaveBeenCalledTimes(1);

    reg.disposeAll();
    reg.ensure('late');
    expect(create).toHaveBeenCalledTimes(1);
    expect(reg.ids()).toEqual([]);
  });

  it('extracts text blocks when provider returns a thinking block before text', async () => {
    const cls = makeProviderClassifier(
      {
        async complete() {
          return {
            content: [
              { type: 'thinking', text: 'pondering' } as unknown as { type: 'text'; text: string },
              { type: 'text', text: '{"role":"coder","reason":"fit"}' },
            ],
            model: 'm',
          };
        },
      },
      'm',
    );
    const decision = await cls('fix bug', [
      { role: 'coder', name: 'Coder', summary: 'writes code' },
    ]);
    expect(decision?.role).toBe('coder');
  });
});
