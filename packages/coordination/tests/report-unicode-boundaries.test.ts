import { expect, it } from 'vitest';
import { AutonomousBrain } from '../src/autonomous-brain.js';

it('decideSpawn preserves UTF-16 at the 80-unit boundary (F4272)', async () => {
  const render = async (x: string) =>
    (
      (await AutonomousBrain.prototype.decideSpawn.call(
        Object.assign(Object.create(AutonomousBrain.prototype), { decideAuto: (r: unknown) => r }),
        {} as never,
        x,
        [],
        { running: 0, idle: 0, total: 0, costSoFar: 0 },
      )) as unknown as { options: { consequence: string }[] }
    ).options[0]!.consequence;
  const prefix = 'a'.repeat(79);
  const result = await render(prefix + '🚀' + 'z'.repeat(32));
  expect(result).toContain(prefix);
  expect(result).not.toMatch(/[\uD800-\uDFFF]/u);
  expect(result).not.toContain('�');
});
it('decideEscalation preserves UTF-16 at the 100-unit boundary (F4273)', async () => {
  const render = async (x: string) =>
    (
      (await AutonomousBrain.prototype.decideEscalation.call(
        Object.assign(Object.create(AutonomousBrain.prototype), {
          failurePatterns: new Map(),
          maxRetries: 2,
          decideAuto: (r: unknown) => r,
        }),
        {} as never,
        'a',
        x,
        1,
      )) as unknown as { question: string }
    ).question;
  const prefix = 'a'.repeat(99);
  const result = await render(prefix + '🚀' + 'z'.repeat(32));
  expect(result).toContain(prefix);
  expect(result).not.toMatch(/[\uD800-\uDFFF]/u);
  expect(result).not.toContain('�');
});
