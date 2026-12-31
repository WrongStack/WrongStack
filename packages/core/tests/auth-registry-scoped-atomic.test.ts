import { describe, expect, it } from 'vitest';
import { ProviderAuthRegistry } from '../src/registry/provider-auth-registry.js';

describe('ProviderAuthRegistry.registerScoped rollback atomicity (F771)', () => {
  it('keeps the active registration intact when restoring a previous alias conflicts', () => {
    const mk = (id: string, aliases?: string[]) =>
      ({
        id,
        providerId: id,
        label: id,
        interactionTypes: ['browser'],
        displayName: id,
        aliases,
        getStatus: async () => ({ configured: false }),
      }) as never;

    const reg = new ProviderAuthRegistry();
    reg.register(mk('a', ['x']));
    const undo = reg.registerScoped(mk('a', []));
    reg.register(mk('b', ['x']));

    expect(() => undo()).toThrow();
    expect(reg.has('a')).toBe(true);
    expect(reg.get('x')?.id).toBe('b');
  });
});
