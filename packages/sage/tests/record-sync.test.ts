import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { RecordRequest } from '@wrongstack/persistence';
import { SqliteSageStore } from '../src/sqlite-store.js';

const projectId = 'proj_01JAAAAAAAAAAAAAAAAAAAAAAA';
let root: string;
let pathA: string;
let pathB: string;
let a: SqliteSageStore;
let b: SqliteSageStore;

const device = (
  replicaId: string,
  deviceRoot: string,
): Omit<RecordRequest, 'incoming' | 'initialize' | 'resolution'> => ({
  scope: 'a'.repeat(64),
  projectId,
  replicaId,
  root: deviceRoot,
});

const own = () => device('a'.repeat(32), pathA);
const peer = () => device('b'.repeat(32), pathB);

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'sage-records-'));
  pathA = path.join(root, 'a');
  pathB = path.join(root, 'b');
  a = new SqliteSageStore({ projectRoot: pathA });
  b = new SqliteSageStore({ projectRoot: pathB });
});

afterEach(async () => {
  await Promise.all([a.drainMutations(), b.drainMutations()]);
  a.close();
  b.close();
  await fs.rm(root, { recursive: true, force: true });
});

/** Enroll both devices and replicate one project memory from A to B. */
async function replicate(): Promise<string> {
  // Enrollment must precede the first edit, or the capture triggers do not
  // exist yet and the initial row is never journaled.
  await a.syncRecords({ ...own(), incoming: [], initialize: true });
  const memory = await a.rememberSage({ text: 'shared fact', scope: 'project' });
  const first = await a.syncRecords({ ...own(), incoming: [] });
  await b.syncRecords({ ...peer(), incoming: first.outgoing, initialize: true });
  return memory.id;
}

const portableOf = (text: string) => ({
  scope: 'project' as const,
  kind: 'fact',
  text,
  tags: [] as string[],
  anchors: [] as unknown[],
  updatedAt: new Date().toISOString(),
});

describe('SAGE record sync (ADR-61e8d248 acceptance)', () => {
  it('enrolls, replicates a new memory and redelivers idempotently', async () => {
    const enrolled = await a.syncRecords({ ...own(), incoming: [], initialize: true });
    expect(enrolled.outgoing).toEqual([]);
    expect(enrolled.resolutions).toEqual([]);
    const memory = await a.rememberSage({ text: 'shared fact', scope: 'project' });
    const first = await a.syncRecords({ ...own(), incoming: [] });
    expect(first.outgoing.map((op) => op.entityId)).toEqual([memory.id]);
    await b.syncRecords({ ...peer(), incoming: first.outgoing, initialize: true });
    expect((await b.list()).map((entry) => entry.text)).toContain('shared fact');
    // Redelivery of the same packet must not duplicate or requeue anything.
    const again = await b.syncRecords({ ...peer(), incoming: first.outgoing });
    expect(again.waiting).toBe(0);
    expect((await b.list()).filter((entry) => entry.text === 'shared fact')).toHaveLength(1);
  });

  it('merges concurrent tag additions on both devices without conflict', async () => {
    const id = await replicate();
    await a.updateSage(id, { tags: ['alpha'] });
    await b.updateSage(id, { tags: ['beta'] });
    const outA = await a.syncRecords({ ...own(), incoming: [] });
    const resB = await b.syncRecords({ ...peer(), incoming: outA.outgoing });
    expect(resB.conflicts).toBe(0);
    expect(resB.reviews).toBe(0);
    const entryB = (await b.list()).find((entry) => entry.text === 'shared fact');
    expect([...(entryB?.tags ?? [])].sort()).toEqual(['alpha', 'beta']);
    const resA = await a.syncRecords({ ...own(), incoming: resB.outgoing });
    expect(resA.conflicts).toBe(0);
    const entryA = (await a.list()).find((entry) => entry.text === 'shared fact');
    expect([...(entryA?.tags ?? [])].sort()).toEqual(['alpha', 'beta']);
  });

  it('parks single-side text changes for review and applies them on resolution', async () => {
    const id = await replicate();
    await a.updateSage(id, { text: 'revised on a' });
    const outA = await a.syncRecords({ ...own(), incoming: [] });
    const resB = await b.syncRecords({ ...peer(), incoming: outA.outgoing });
    expect(resB.reviews).toBe(1);
    expect(resB.resolutions.map((entry) => entry.entityId)).toEqual([id]);
    // Untrusted incoming text must not become the applied value on its own.
    expect((await b.list()).find((entry) => entry.text === 'shared fact')).toBeDefined();
    expect((await b.list()).find((entry) => entry.text === 'revised on a')).toBeUndefined();
    const settled = await b.syncRecords({
      ...peer(),
      incoming: [],
      resolution: { entityId: id, heads: resB.resolutions[0]!.heads, value: portableOf('revised on a') },
    });
    expect(settled.reviews).toBe(0);
    expect((await b.list()).find((entry) => entry.text === 'revised on a')).toBeDefined();
    const resA = await a.syncRecords({ ...own(), incoming: settled.outgoing });
    expect(resA.reviews).toBe(0);
    expect((await a.list()).find((entry) => entry.text === 'revised on a')).toBeDefined();
  });

  it('reports the same conflict set on both devices and converges after resolution', async () => {
    const id = await replicate();
    await a.updateSage(id, { text: 'from-a' });
    await b.updateSage(id, { text: 'from-b' });
    const outA = await a.syncRecords({ ...own(), incoming: [] });
    const resB = await b.syncRecords({ ...peer(), incoming: outA.outgoing });
    expect(resB.conflicts).toBe(1);
    expect(resB.resolutions.map((entry) => entry.entityId)).toEqual([id]);
    const resA = await a.syncRecords({ ...own(), incoming: resB.outgoing });
    expect(resA.conflicts).toBe(1);
    // ADR acceptance: the same conflict set forms on both devices.
    expect([...resA.resolutions[0]!.heads].sort()).toEqual([...resB.resolutions[0]!.heads].sort());
    const settled = await a.syncRecords({
      ...own(),
      incoming: [],
      resolution: { entityId: id, heads: resA.resolutions[0]!.heads, value: portableOf('from-a') },
    });
    expect(settled.conflicts).toBe(0);
    const resB2 = await b.syncRecords({ ...peer(), incoming: settled.outgoing });
    expect(resB2.conflicts).toBe(0);
    expect((await b.list()).find((entry) => entry.text === 'from-a')).toBeDefined();
    expect((await b.list()).find((entry) => entry.text === 'from-b')).toBeUndefined();
    expect((await a.list()).find((entry) => entry.text === 'from-a')).toBeDefined();
  });

  it('rejects a request whose root does not match the owning store', async () => {
    await expect(
      a.syncRecords({ ...device('a'.repeat(32), 'D:\\other-root'), incoming: [], initialize: true }),
    ).rejects.toThrow(/Invalid record sync request/);
  });
});
