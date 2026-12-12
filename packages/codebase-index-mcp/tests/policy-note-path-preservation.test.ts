import { describe, expect, it } from 'vitest';
import { mcpToolNote } from '../src/policy.js';

describe('mcpToolNote preserves quoted and path-delimited segments (F3161)', () => {
  it('rewrites tool names without corrupting file paths containing codebase-index', () => {
    const input =
      'Next: codebase-read-symbol({ file: "packages/tools/src/codebase-index/writer.ts", symbol: "indexProject" }) reads its code.';
    const expected =
      'Next: codebase_read_symbol({ file: "packages/tools/src/codebase-index/writer.ts", symbol: "indexProject" }) reads its code.';

    expect(mcpToolNote(input)).toBe(expected);
    expect(mcpToolNote(input, { writable: true })).toBe(expected);
  });

  it('still rewrites standalone tool names at sentence boundaries while leaving unquoted paths intact', () => {
    const input =
      'Run codebase-index or dead-code-fix. Avoid touching packages/tools/src/codebase-index/index.ts.';
    expect(mcpToolNote(input)).toBe(
      'Run codebase_index (needs --writable) or dead_code_fix (needs --writable). Avoid touching packages/tools/src/codebase-index/index.ts.',
    );
    expect(mcpToolNote(input, { writable: true })).toBe(
      'Run codebase_index or dead_code_fix. Avoid touching packages/tools/src/codebase-index/index.ts.',
    );
  });
});
