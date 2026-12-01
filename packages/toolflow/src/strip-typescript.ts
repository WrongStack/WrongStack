/**
 * On-demand TypeScript type-stripping for ToolFlow scripts.
 *
 * QuickJS executes plain JavaScript directly without rewriting. When a model
 * emits TypeScript syntax (`const items: string[] = ...`, `as const`,
 * `interface Hit {}`), `evalCode` fails with a `SyntaxError`, and ToolFlow
 * falls back to `stripTypeScriptToJs` using Bun's built-in synchronous
 * `Bun.Transpiler` (zero external dependencies).
 *
 * @module toolflow/strip-typescript
 */

interface BunTranspilerLike {
  transformSync(code: string): string;
}

interface BunGlobalLike {
  Transpiler?: new (options: {
    loader: 'ts' | 'js';
    target?: 'browser' | 'bun' | 'node';
    deadCodeElimination?: boolean;
  }) => BunTranspilerLike;
}

let cachedTranspiler: BunTranspilerLike | null | undefined;

function getTranspiler(): BunTranspilerLike | null {
  if (cachedTranspiler !== undefined) return cachedTranspiler;
  const bunGlobal = (globalThis as { Bun?: BunGlobalLike }).Bun;
  if (typeof bunGlobal?.Transpiler === 'function') {
    try {
      cachedTranspiler = new bunGlobal.Transpiler({
        loader: 'ts',
        target: 'browser',
        deadCodeElimination: false,
      });
      return cachedTranspiler;
    } catch {
      cachedTranspiler = null;
      return null;
    }
  }
  cachedTranspiler = null;
  return null;
}

/**
 * Strip TypeScript syntax from an async function body.
 *
 * Returns an executable JS expression evaluating to a Promise, or `undefined`
 * if no transpiler is available or the source is not valid TypeScript.
 */
export function stripTypeScriptToJs(script: string): string | undefined {
  const transpiler = getTranspiler();
  if (!transpiler) return undefined;

  try {
    const transformed = transpiler.transformSync(`(async () => {\n${script}\n})()`);
    return transformed.trim() ? transformed : '(async () => {})()';
  } catch {
    return undefined;
  }
}
