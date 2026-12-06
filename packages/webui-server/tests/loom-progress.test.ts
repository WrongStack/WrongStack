import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { LoomEvent } from '@wrongstack/loom';
import { afterEach, describe, expect, it } from 'vitest';
import { LoomProgressTailer } from '../src/server/loom-progress.js';

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function dir(): string {
  const root = mkdtempSync(path.join(os.tmpdir(), 'loom-progress-'));
  roots.push(root);
  return root;
}

function line(value: Record<string, unknown>): string {
  return `${JSON.stringify(value)}\n`;
}

const textLine = (text: string): string =>
  line({ type: 'assistant', message: { content: [{ type: 'text', text }] } });

function spawned(file: string, seq: number): LoomEvent {
  return {
    type: 'node.spawned',
    seq,
    at: '2026-12-06T12:00:00.000Z',
    node: 'build',
    attempt: 1,
    pid: 1234,
    outputFile: file,
  };
}

function tailer(): {
  tailer: LoomProgressTailer;
  frames: { type: string; payload: unknown }[];
} {
  const frames: { type: string; payload: unknown }[] = [];
  return { tailer: new LoomProgressTailer((frame) => frames.push(frame)), frames };
}

describe('LoomProgressTailer', () => {
  it('summarizes the running node snapshot from its stream-json file', async () => {
    const run = dir();
    const file = path.join(run, 'out.jsonl');
    writeFileSync(file, textLine('building') + line({ type: 'result', status: 'done' }));
    const { tailer: subject } = tailer();
    const lines = await subject.snapshot(
      'lr_1',
      run,
      { outputFile: file, node: 'build', attempt: 1 },
      7,
    );
    expect(lines.map((each) => each.kind)).toEqual(['text', 'result']);
    expect(lines[0]).toMatchObject({ text: 'building', node: 'build', attempt: 1, order: 7 });
  });

  it('refuses a node output outside the run directory', async () => {
    const run = dir();
    const outside = dir();
    const file = path.join(outside, 'out.jsonl');
    writeFileSync(file, textLine('secret'));
    const { tailer: subject, frames } = tailer();
    const lines = await subject.snapshot(
      'lr_1',
      run,
      { outputFile: file, node: 'build', attempt: 1 },
      0,
    );
    expect(lines).toEqual([]);
    expect(frames).toEqual([]);
  });

  it('streams complete lines, holds a partial line, and stamps the journal order', async () => {
    const run = dir();
    const file = path.join(run, 'out.jsonl');
    writeFileSync(file, '');
    const { tailer: subject, frames } = tailer();
    await subject.observe('lr_1', run, spawned(file, 11));
    appendFileSync(file, textLine('first').slice(0, 20));
    await subject.tail('lr_1');
    expect(frames).toHaveLength(0);
    appendFileSync(file, textLine('first').slice(20));
    await subject.tail('lr_1');
    const frame = frames.at(-1) as { type: string; payload: { lines: unknown[] } };
    expect(frame.type).toBe('loom.run.progress');
    expect(frame.payload.lines).toHaveLength(1);
    expect(frame.payload.lines[0]).toMatchObject({ text: 'first', order: 11 });
  });

  it('drains a finished node before forgetting its cursor', async () => {
    const run = dir();
    const file = path.join(run, 'out.jsonl');
    writeFileSync(file, textLine('one') + textLine('two'));
    const { tailer: subject, frames } = tailer();
    await subject.observe('lr_1', run, spawned(file, 3));
    await subject.observe('lr_1', run, {
      type: 'node.finished',
      seq: 4,
      at: '2026-12-06T12:00:01.000Z',
      node: 'build',
      result: {
        ok: true,
        output: {},
        attempt: 1,
        startedAt: '2026-12-06T12:00:00.000Z',
        finishedAt: '2026-12-06T12:00:01.000Z',
      },
    });
    await subject.tail('lr_1');
    expect(frames.flatMap((frame) => (frame.payload as { lines: unknown[] }).lines)).toHaveLength(
      2,
    );
    expect(subject.has('lr_1')).toBe(false);
  });
});
