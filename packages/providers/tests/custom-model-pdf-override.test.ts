import type { ModelsRegistry } from '@wrongstack/contracts/types';
import { describe, expect, it } from 'vitest';
import { capabilitiesFor } from '../src/capabilities.js';

const registry = {
  getModel: async () => undefined,
  getProvider: async () => undefined,
} as unknown as ModelsRegistry;

describe('custom model pdf capability', () => {
  it.each([true, false])('honours capabilities.pdf: %s', async (pdf) => {
    const caps = await capabilitiesFor(registry, 'mine', 'm1', { m1: { capabilities: { pdf } } });
    expect(caps.pdf).toBe(pdf);
  });

  it('stays off when nobody says so', async () => {
    const caps = await capabilitiesFor(registry, 'mine', 'm1', {
      m1: { capabilities: { tools: true } },
    });
    expect(caps.pdf).toBe(false);
  });
});
