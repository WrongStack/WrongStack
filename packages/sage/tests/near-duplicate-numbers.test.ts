import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SqliteSageStore } from '../src/sqlite-store.js';
import { isNearDuplicateMemory } from '../src/store-helpers.js';

const near = (left: string, right: string): boolean =>
  isNearDuplicateMemory(
    { text: left, kind: 'fact', anchors: [] },
    { text: right, kind: 'fact', anchors: [] },
  );

// F3211: numbers of one or two digits were not compared at all and longer ones
// counted as one word of many, so a corrected value merged into the old memory:
// the old text stayed and remember reported success.
describe('memories that differ in a number', () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'sage-numbers-'));
  });
  afterEach(async () => {
    await rm(root, { recursive: true, force: true, maxRetries: 5 });
  });

  it('keeps a corrected value instead of dropping it', async () => {
    const store = new SqliteSageStore({ projectRoot: root });
    try {
      const text = (n: number) => `Provider requests are retried at most ${n} times before failing`;
      const first = await store.rememberSage({ text: text(3), kind: 'fact', scope: 'project' });
      const second = await store.rememberSage({ text: text(5), kind: 'fact', scope: 'project' });
      expect(second.text).toBe(text(5));
      expect(second.id).not.toBe(first.id);
      const again = await store.rememberSage({
        text: `${text(5)} the request`,
        kind: 'fact',
        scope: 'project',
      });
      expect(again.id).toBe(second.id);
    } finally {
      await store.close();
    }
  });

  it.each([
    ['listens on port 5432 behind', 'listens on port 6543 behind'],
    ['needs Node v22.1 installed for', 'needs Node v22.4 installed for'],
  ])('%s is not %s', (left, right) => {
    const frame = (part: string) => `The staging database server ${part} the internal proxy host`;
    expect(near(frame(left), frame(right))).toBe(false);
  });

  it.each([
    ['times out after 30,000 ms', 'times out after 30000 ms.'],
    ['times out after 30 seconds', 'times out'],
  ])('%s is still a paraphrase of %s', (left, right) => {
    const frame = (part: string) => `The project index server connection request ${part}`;
    expect(near(frame(left), frame(right))).toBe(true);
  });
});
