import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  enrichConcepts,
  MAX_SOURCE_CHARS,
  MAX_SUMMARY_CHARS,
  type SummarizeFileInput,
  type SummarizerPort,
} from '../src/codebase-index/concept-enrichment.js';
import { IndexStore } from '../src/codebase-index/writer.js';

/**
 * Enrichment cuts model-bound and stored text at a fixed index
 * (`MAX_SOURCE_CHARS` / `MAX_SUMMARY_CHARS`). A raw `slice` splits a surrogate
 * pair when an astral character straddles that index: the model then reads an
 * unpaired surrogate, and the store keeps U+FFFD where the model wrote an emoji.
 * Truncation must never introduce a character the model never emitted.
 */
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

/** U+1F600 — two UTF-16 code units (️). */
const EMOJI = '\u{1F600}';

const DEFECT_NAME = 'a-defect.ts';
const CONTROL_NAME = 'b-control.ts';
const EXACT_NAME = 'c-exact.ts';

/** Pair starts AT the cut index, so `slice(0, limit)` keeps only its high half. */
const straddling = (limit: number): string => `${'x'.repeat(limit - 1)}${EMOJI}${'y'.repeat(16)}`;
/** Pair ends exactly AT the cut index — truncated, but the kept text is intact. */
const intact = (limit: number): string => `${'x'.repeat(limit - 2)}${EMOJI}${'y'.repeat(16)}`;
/** Exactly `limit` long, ending on a complete pair — must pass through untouched. */
const atLimit = (limit: number): string => `${'x'.repeat(limit - 2)}${EMOJI}`;

const divergenceReport = (model: string, stored: string): string => {
  let index = 0;
  while (index < stored.length && model[index] === stored[index]) index += 1;
  return `stored text diverges from the model output at index ${index}: stored U+${stored
    .charCodeAt(index)
    .toString(16)
    .toUpperCase()} where the model wrote U+${model
    .charCodeAt(index)
    .toString(16)
    .toUpperCase()}`;
};

describe('concept enrichment truncation is surrogate-safe', () => {
  let root: string;
  let indexDir: string;
  let store: IndexStore;
  let captured: SummarizeFileInput[];
  const sources = new Map<string, string>();

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'ws-concept-truncation-'));
    indexDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ws-concept-truncation-idx-'));
    store = new IndexStore(root, { indexDir });
    captured = [];
    sources.clear();

    for (const [name, source] of [
      [DEFECT_NAME, straddling(MAX_SOURCE_CHARS)],
      [CONTROL_NAME, intact(MAX_SOURCE_CHARS)],
      [EXACT_NAME, atLimit(MAX_SOURCE_CHARS)],
    ] as const) {
      const file = path.join(root, name);
      sources.set(name, source);
      await fs.writeFile(file, source, 'utf8');
      store.upsertFile({
        file,
        lang: 'ts',
        mtimeMs: 1,
        symbolCount: 0,
        lastIndexed: 1,
        contentHash: name,
      });
    }

    const summaryFor = (name: string): string =>
      name === DEFECT_NAME
        ? straddling(MAX_SUMMARY_CHARS)
        : name === CONTROL_NAME
          ? intact(MAX_SUMMARY_CHARS)
          : atLimit(MAX_SUMMARY_CHARS);

    const port: SummarizerPort = {
      describeFile: async (input) => {
        captured.push(input);
        return { summary: summaryFor(input.file), model: 'test-model' };
      },
      describeSubsystem: async (input) => ({
        summary: summaryFor(input.name),
        model: 'test-model',
      }),
    };

    const result = await enrichConcepts(store, port, (file) => path.basename(file), {
      maxFiles: 3,
      concurrency: 1,
      subsystems: true,
      force: true,
    });
    expect(result.errors).toEqual([]);
    expect(result.summarised).toBe(3);
    expect(result.subsystems).toBe(3);
  });

  afterEach(async () => {
    store.close();
    await fs.rm(root, { recursive: true, force: true });
    await fs.rm(indexDir, { recursive: true, force: true });
  });

  const inputFor = (name: string): SummarizeFileInput => {
    const input = captured.find((entry) => entry.file === name);
    expect(input, `${name} was never sent to the summariser`).toBeDefined();
    return input as SummarizeFileInput;
  };
  const storedSummary = (name: string): string =>
    store.getAllFileConcepts().find((entry) => entry.file === path.join(root, name))?.summary ?? '';
  const storedSubsystemSummary = (name: string): string =>
    store.getSubsystems().find((entry) => entry.name === name)?.summary ?? '';

  it('keeps a pair that ends exactly at the cut, spending the whole budget', () => {
    const input = inputFor(CONTROL_NAME);
    expect(input.truncated).toBe(true);
    expect(input.source.length).toBe(MAX_SOURCE_CHARS);
    expect(LONE_SURROGATE.test(input.source)).toBe(false);
    expect(storedSummary(CONTROL_NAME).length).toBe(MAX_SUMMARY_CHARS);
    expect(LONE_SURROGATE.test(storedSummary(CONTROL_NAME))).toBe(false);
  });

  it('passes text at the limit through untouched', () => {
    const input = inputFor(EXACT_NAME);
    expect(input.truncated).toBe(false);
    expect(input.source).toBe(sources.get(EXACT_NAME));
    expect(storedSummary(EXACT_NAME)).toBe(atLimit(MAX_SUMMARY_CHARS));
    expect(storedSubsystemSummary(EXACT_NAME)).toBe(atLimit(MAX_SUMMARY_CHARS));
  });

  it('never hands the summariser a source that ends mid-surrogate-pair', () => {
    const input = inputFor(DEFECT_NAME);
    expect(input.truncated).toBe(true);
    expect(input.source.length).toBeLessThanOrEqual(MAX_SOURCE_CHARS);
    expect(LONE_SURROGATE.exec(input.source)).toBeNull();
  });

  it('never stores a file summary corrupted by the length cut', () => {
    const modelSummary = straddling(MAX_SUMMARY_CHARS);
    const summary = storedSummary(DEFECT_NAME);
    expect(summary.length).toBeLessThanOrEqual(MAX_SUMMARY_CHARS);
    expect(modelSummary.startsWith(summary), divergenceReport(modelSummary, summary)).toBe(true);
  });

  it('never stores a subsystem summary corrupted by the length cut', () => {
    const modelSummary = straddling(MAX_SUMMARY_CHARS);
    const summary = storedSubsystemSummary(DEFECT_NAME);
    expect(summary.length).toBeLessThanOrEqual(MAX_SUMMARY_CHARS);
    expect(modelSummary.startsWith(summary), divergenceReport(modelSummary, summary)).toBe(true);
  });
});
