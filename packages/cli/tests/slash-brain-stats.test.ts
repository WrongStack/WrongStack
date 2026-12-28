import { expect, it } from 'vitest';
import { formatBrainStats } from '../src/slash-commands/brain-status.js';

const warning = { at: 1, kind: 'council_warn', question: 'panel', outcome: 'duplicate model' };
const intervention = { at: 2, kind: 'intervention', question: 'monitor', outcome: 'observed' };
const answer = { at: 3, kind: 'answered', question: 'allow?', outcome: 'yes', tier: 'llm' };

it.each([[warning], [intervention], [warning, intervention]])(
  'does not count non-decision activity in the fallback total',
  (...entries) => {
    const stats = formatBrainStats({ getBrainLog: () => entries });
    expect(stats).toContain('No decisions recorded');
    expect(stats).toContain('last 0 logged decision(s)');
  },
);

it('separates panel warnings and interventions from real decisions without losing untiered decisions', () => {
  const denied = { at: 4, kind: 'denied', question: 'allow?', outcome: 'no' };
  const stats = formatBrainStats({
    getBrainLog: () => [warning, answer, intervention, denied],
  });
  expect(stats).toContain('last 2 logged decision(s)');
  expect(stats).toContain('unattributed');
  expect(stats).toContain('Council panel integrity (1)');
  expect(stats).toContain('duplicate model');
});
