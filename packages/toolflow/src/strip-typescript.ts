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

interface NodeModuleLike {
  stripTypeScriptTypes?: (code: string, options?: { mode?: 'strip' | 'transform' }) => string;
}

/**
 * Node's built-in stripper (`module.stripTypeScriptTypes`, Node >= 22.13), for hosts without
 * `Bun.Transpiler`: the CLI and the test runner run under Node. Looked up through
 * `process.getBuiltinModule` so Bun-only and bundled builds need no `node:` import.
 */
function nodeStripper(): ((code: string) => string) | null {
  const getBuiltin = (globalThis as { process?: { getBuiltinModule?: (id: string) => unknown } })
    .process?.getBuiltinModule;
  if (typeof getBuiltin !== 'function') return null;
  const mod = getBuiltin.call(process, 'node:module') as NodeModuleLike | undefined;
  const strip = mod?.stripTypeScriptTypes;
  if (typeof strip !== 'function') return null;
  return (code) =>
    withoutExperimentalWarning(() => {
      // `transform` also lowers enums and namespaces, which plain `strip` rejects, but newer Node
      // releases accept only `strip` (and throw on the option itself), so fall back to it.
      try {
        return strip(code, { mode: 'transform' });
      } catch {
        return strip(code, { mode: 'strip' });
      }
    });
}

/**
 * `stripTypeScriptTypes` announces itself as experimental on every process's first call; that line
 * would land in the user's terminal in the middle of a run, so it is dropped for this call only.
 */
function withoutExperimentalWarning<T>(run: () => T): T {
  const original = process.emitWarning;
  process.emitWarning = ((warning: string | Error, ...rest: unknown[]) => {
    const text = typeof warning === 'string' ? warning : warning.message;
    if (text.includes('stripTypeScriptTypes')) return;
    return (original as (...args: unknown[]) => void).call(process, warning, ...rest);
  }) as typeof process.emitWarning;
  try {
    return run();
  } finally {
    process.emitWarning = original;
  }
}

/**
 * Strip TypeScript syntax from an async function body.
 *
 * Returns an executable JS expression evaluating to a Promise, or `undefined`
 * if no transpiler is available or the source is not valid TypeScript.
 */
export function stripTypeScriptToJs(script: string): string | undefined {
  const wrapped = `(async () => {\n${script}\n})()`;
  const transpiler = getTranspiler();
  const strip = transpiler ? (code: string) => transpiler.transformSync(code) : nodeStripper();
  if (!strip) return undefined;

  try {
    const transformed = strip(wrapped);
    return transformed.trim() ? transformed : '(async () => {})()';
  } catch {
    return undefined;
  }
}
