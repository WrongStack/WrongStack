import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readTranscriptTail } from '../src/session-recap/transcript-tail.js';

describe('readTranscriptTail', () => {
  it('skips non-event JSON values while keeping neighboring records in order', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ws-tr-t-'));
    try {
      const file = join(dir, 'session.jsonl');
      const first = { content: 'first-example' };
      const last = { content: 'last-example' };
      for (const invalid of ['null', '[]', '42', 'false', '"text"', '{broken']) {
        writeFileSync(file, `${JSON.stringify(first)}\n${invalid}\n${JSON.stringify(last)}\n`);
        expect(await readTranscriptTail(file, 3)).toEqual([first, last]);
        expect(await readTranscriptTail(file, 2)).toEqual([first, last]);
        expect(await readTranscriptTail(file, 1)).toEqual([last]);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('keeps the latest complete event before a partial write across chunks', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ws-tr-t-'));
    try {
      const file = join(dir, 'session.jsonl');
      for (const suffix of ['', '{"type":', `${'null\n'.repeat(14000)}{"type":`]) {
        writeFileSync(file, `{"type":"assistant"}\n${suffix}`);
        expect(await readTranscriptTail(file, 1)).toEqual([{ type: 'assistant' }]);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('returns empty array when n is NaN or Infinity', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ws-tr-t-'));
    const file = join(dir, 'session.jsonl');
    writeFileSync(file, '{"type":"user","content":"a"}\n{"type":"assistant","content":"b"}\n');
    try {
      expect(await readTranscriptTail(file, Number.NaN)).toEqual([]);
      expect(await readTranscriptTail(file, Number.POSITIVE_INFINITY)).toEqual([]);
      expect(await readTranscriptTail(file, 1)).toHaveLength(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
