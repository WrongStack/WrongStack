import { describe, expect, it } from 'vitest';
import { applyProjectAgentConfig } from '../src/project-agent-roster.js';
import { routeDirectiveToSkill } from '../src/project-agent-skill-routing.js';

describe('Wave 13A agent-catalog regressions (F1195-F1196)', () => {
  it('F1195: applyProjectAgentConfig clamps NaN budget values to system-agent floor', () => {
    const res = applyProjectAgentConfig(
      { name: 'director', timeoutMs: 300_000 } as never,
      { budget: { timeoutMs: Number.NaN } } as never,
      { protectSystemRole: true },
    );
    expect(res.timeoutMs).toBe(300_000);
  });

  it('F1196: routeDirectiveToSkill ignores Object.prototype keys like toString', () => {
    expect(() =>
      routeDirectiveToSkill('Always validate inputs before saving', ['toString']),
    ).not.toThrow();
  });
});
