import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const src = fileURLToPath(new URL('../src/', import.meta.url));

/**
 * A module only tests import looks finished but never runs: the MCP status
 * notices were wired into such a module and no person ever saw them.
 */
it('every source module is reachable from the package entry', () => {
  const files = new Set(
    readdirSync(src, { recursive: true, encoding: 'utf8' })
      .filter((file) => /\.tsx?$/.test(file) && !file.endsWith('.d.ts'))
      .map((file) => path.join(src, file)),
  );
  const seen = new Set<string>();
  const queue = [path.join(src, 'index.ts')];
  for (let file = queue.pop(); file; file = queue.pop()) {
    if (seen.has(file)) continue;
    seen.add(file);
    const text = readFileSync(file, 'utf8');
    for (const [, specifier] of text.matchAll(/(?:from|import|URL)\s*\(?\s*['"](\.[^'"]+)['"]/g)) {
      const base = path.resolve(path.dirname(file), specifier!).replace(/\.jsx?$/, '');
      for (const target of [`${base}.ts`, `${base}.tsx`]) if (files.has(target)) queue.push(target);
    }
  }
  const unreachable = [...files].filter((file) => !seen.has(file));
  expect(unreachable.map((file) => path.relative(src, file))).toEqual([]);
});
