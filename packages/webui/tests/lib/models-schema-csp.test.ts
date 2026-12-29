import { expect, it, vi } from 'vitest';

it('builds and runs model validators without probing for dynamic code under browser CSP', async () => {
  expect(typeof document).toBe('object');
  vi.resetModules();
  const blocked = vi.fn(() => {
    throw new EvalError('Blocked by script-src');
  });
  vi.stubGlobal('Function', new Proxy(Function, { apply: blocked, construct: blocked }));
  vi.stubGlobal('eval', blocked);
  try {
    const { modelsDevModelSchema } = await import('@wrongstack/core/models');
    expect(modelsDevModelSchema.safeParse({ id: 'm', name: 'M' }).success).toBe(true);
    expect(modelsDevModelSchema.safeParse({ id: 42 }).success).toBe(false);
    // Even a caught probe would cause a browser CSP violation.
    expect(blocked).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllGlobals();
  }
});
