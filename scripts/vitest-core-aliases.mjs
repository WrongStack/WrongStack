/**
 * Generates vitest `resolve.alias` entries for @wrongstack/core sub-path
 * exports whose source layout diverges from the export name.
 *
 * Most exports resolve correctly through the bare '@wrongstack/core' → 'src/'
 * prefix alias (e.g. './utils' → src/utils/, './types' → src/types/). But a
 * few exports have a dist/source path that does NOT match the export name —
 * these need explicit aliases or they resolve to a nonexistent directory.
 *
 * Known divergent exports:
 *   ./agent          → dist/core/index.js         (not src/agent/)
 *
 * This helper reads packages/core/package.json at config-load time and
 * auto-detects divergence so new exceptions are picked up automatically.
 *
 * Usage from a sibling package (packages/X/vitest.config.ts):
 *   ...coreAliases(path.resolve(__dirname, '../core'))
 * Usage from the repo root (vitest.config.ts):
 *   ...coreAliases(path.resolve(__dirname, 'packages/core'))
 *
 * @param {string} corePackageDir  Absolute path to packages/core/.
 * @returns {Record<string, string>}  Alias map for resolve.alias.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export function coreAliases(corePackageDir) {
  const corePkgPath = resolve(corePackageDir, 'package.json');
  const corePkg = JSON.parse(readFileSync(corePkgPath, 'utf8'));
  const aliases = /** @type {Record<string, string>} */ ({});

  const divergent = /** @type {Array<[string, string]>} */ ([]);

  for (const [exportKey, exportValue] of Object.entries(corePkg.exports)) {
    if (exportKey === '.' || exportKey === './package.json' || exportKey.includes('*')) continue;

    if (typeof exportValue !== 'object' || exportValue === null) continue;
    const importPath = /** @type {string | undefined} */ (exportValue.import);
    if (typeof importPath !== 'string') continue;

    // Keep the concrete `index` target for the alias. Pointing at the parent
    // directory is ambiguous when a sibling file has the same name as that
    // directory (for example `coordination/agents.ts` and `agents/index.ts`).
    const srcImportRel = importPath.replace(/^\.\/dist\//, '').replace(/\.js$/, '');
    const srcLayoutRel = srcImportRel.replace(/\/index$/, '');

    // "./agent-catalog" → "agent-catalog"
    const exportRel = exportKey.slice(2); // strip leading "./"

    // Only alias when the source path diverges from the export name.
    // Matching exports (e.g. "./utils" → src/utils/) are handled by the
    // bare '@wrongstack/core' → src/ prefix alias — adding an explicit
    // alias for them would cause @rollup/plugin-alias prefix conflicts
    // (e.g. '@wrongstack/core/utils' would shadow
    // '@wrongstack/core/utils/sage-output-block').
    if (srcLayoutRel === exportRel) continue;

    const aliasKey = `@wrongstack/core/${exportRel}`;
    divergent.push([aliasKey, resolve(corePackageDir, 'src', srcImportRel)]);
  }

  // Sort by DESCENDING key length so longer aliases are checked first.
  // @rollup/plugin-alias does prefix matching in insertion order:
  // '@wrongstack/core/agent' would shadow '@wrongstack/core/agent-catalog'
  // (matching it as a prefix → 'src/core-catalog') if it came first.
  divergent.sort((a, b) => b[0].length - a[0].length);
  for (const [key, value] of divergent) {
    aliases[key] = value;
  }

  // `@wrongstack/primitives` (utils + security helpers, extracted from core)
  // resolves from source the same way; core's own shim files import it by
  // package name. Without this alias the specifier resolves to dist/, so the
  // source files are never instrumented and the zero-statement coverage
  // ratchet flags them as uncovered.
  aliases['@wrongstack/primitives'] = resolve(corePackageDir, '../primitives/src');
  // `@wrongstack/contracts` (types + kernel, extracted from core) resolves
  // from source the same way; core's own files import it by package name.
  aliases['@wrongstack/contracts'] = resolve(corePackageDir, '../contracts/src');
  // `@wrongstack/hq` (extracted from core/src/hq) likewise.
  aliases['@wrongstack/hq'] = resolve(corePackageDir, '../hq/src');
  aliases['@wrongstack/goal'] = resolve(corePackageDir, '../goal/src');
  aliases['@wrongstack/chronicle'] = resolve(corePackageDir, '../chronicle/src');
  aliases['@wrongstack/worktree'] = resolve(corePackageDir, '../worktree/src');
  // As in the root config: core's file-permissions shim re-exports persistence,
  // so a test patching persistence's `_filePermOps` seam must see the same
  // module the code under test reaches (dist would be a second instance).
  aliases['@wrongstack/persistence'] = resolve(corePackageDir, '../persistence/src');
  aliases['@wrongstack/builtin-plugins'] = resolve(corePackageDir, '../builtin-plugins/src');
  aliases['@wrongstack/agent-catalog'] = resolve(corePackageDir, '../agent-catalog/src');
  aliases['@wrongstack/coordination'] = resolve(corePackageDir, '../coordination/src');
  // The fleet host, extracted from the CLI (src/fleet) on 2026-10-31.
  aliases['@wrongstack/fleet'] = resolve(corePackageDir, '../fleet/src');

  // Bare alias LAST: prefix-matching means '@wrongstack/core' catches any
  // sub-path that wasn't explicitly aliased above, resolving to
  // src/<sub-path> which Vite resolves to the .ts file.
  aliases['@wrongstack/core'] = resolve(corePackageDir, 'src');

  return aliases;
}

/** Shared by the root and WebUI projects, not every package-local test suite.
 * Keep browser-specific tool subpaths and root-only native modules local.
 * @param {string} corePackageDir
 */
export function sharedTestAliases(corePackageDir) {
  const aliases = coreAliases(corePackageDir);
  for (const name of ['kanban', 'sdd', 'governance', 'webui-server']) {
    const dir = resolve(corePackageDir, '..', name);
    const manifest = JSON.parse(readFileSync(resolve(dir, 'package.json'), 'utf8'));
    aliases[manifest.name] = resolve(dir, 'src');
  }
  return aliases;
}
