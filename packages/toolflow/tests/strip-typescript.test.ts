import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { stripTypeScriptToJs } from '../src/strip-typescript.js';

/** Evaluates a stripped `(async () => { ... })()` expression as plain JS, in an empty context. */
async function run(stripped: string): Promise<unknown> {
  return await (runInNewContext(stripped) as Promise<unknown>);
}

// ToolFlow runs under Node (the CLI, the test runner) as well as Bun, so stripping cannot rely on
// `Bun.Transpiler` alone: without it every TypeScript script died with QuickJS's raw SyntaxError.
describe('stripTypeScriptToJs', () => {
  it('strips type annotations, interfaces, `as const` and generics from a script body', async () => {
    const stripped = stripTypeScriptToJs(`
      interface Summary { path: string; body: string }
      const files: readonly string[] = ['a.ts', 'b.ts'] as const;
      const results: Summary[] = await Promise.all(
        files.map(async (path: string): Promise<Summary> => ({ path, body: path + '!' })),
      );
      return results.map((item: Summary) => item.path);
    `);
    expect(stripped).toBeDefined();
    expect(stripped).not.toMatch(/interface|: string|as const|Promise</);
    expect(await run(stripped as string)).toEqual(['a.ts', 'b.ts']);
  });

  it('keeps `return` and top-level `await` working inside the async wrapper', async () => {
    const stripped = stripTypeScriptToJs(
      'const n: number = await Promise.resolve(2); return n * 21;',
    );
    expect(stripped).toBeDefined();
    expect(await run(stripped as string)).toBe(42);
  });

  it('returns undefined for source that is not valid TypeScript', () => {
    expect(stripTypeScriptToJs('const = ;')).toBeUndefined();
  });

  it('returns a runnable no-op for an empty script', async () => {
    const stripped = stripTypeScriptToJs('');
    expect(stripped).toBeDefined();
    expect(await run(stripped as string)).toBeUndefined();
  });
});
