import { describe, expect, it } from 'vitest';
import { ProviderAuthRegistry } from '../src/registry/provider-auth-registry.js';

describe('ProviderAuthRegistry.registerScoped teardown on conflict (F771)', () => {
  it('removes the torn-down strategy even when the previous one cannot be restored', () => {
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
    // Its plugin is gone: the handler must not keep receiving sign-ins.
    expect(reg.has('a')).toBe(false);
    expect(reg.get('x')?.id).toBe('b');
  });
});
