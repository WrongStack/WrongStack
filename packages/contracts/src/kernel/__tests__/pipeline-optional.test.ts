import { expect, it } from 'vitest';
import { type Middleware, Pipeline } from '../pipeline.js';

const audit: Middleware<number> = { name: 'audit', handler: async (v, next) => next(v * 2) };
const current: Middleware<number> = { name: 'current', handler: async (v, next) => next(v + 1) };
const optional = { optional: true };

it.each(['insertBefore', 'insertAfter', 'replace'] as const)(
  '%s ignores an absent optional target even when the middleware is already registered',
  async (operation) => {
    const pipeline = new Pipeline<number>().use(current);
    pipeline[operation]('current', audit, optional);
    const names = pipeline.list();
    const result = await pipeline.run(3);

    expect(pipeline[operation]('legacy', audit, optional)).toBe(pipeline);
    expect(pipeline.list()).toEqual(names);
    expect(await pipeline.run(3)).toBe(result);
  },
);

it.each(['insertBefore', 'insertAfter', 'replace'] as const)(
  '%s still rejects real duplicates and missing required targets',
  (operation) => {
    const pipeline = new Pipeline<number>().use(current).use(audit);
    expect(() => pipeline[operation]('current', audit, optional)).toThrow(
      expect.objectContaining({ code: 'REGISTRY_DUPLICATE' }),
    );
    expect(() => pipeline[operation]('legacy', { ...audit, name: 'fresh' })).toThrow(
      expect.objectContaining({ code: 'REGISTRY_NOT_FOUND' }),
    );
    expect(pipeline.list()).toEqual(['current', 'audit']);
  },
);

it('allows optional replacement under the target name', async () => {
  const pipeline = new Pipeline<number>().use(current);
  pipeline.replace('current', { ...audit, name: 'current' }, optional);
  expect(await pipeline.run(3)).toBe(6);
});
