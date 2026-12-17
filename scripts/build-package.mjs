#!/usr/bin/env bun
/**
 * WrongStack package builder.
 *
 * JavaScript is bundled with esbuild; public declarations are emitted by the
 * repository's TypeScript compiler. Keeping these two jobs separate avoids a
 * declaration-bundler dependency on TypeScript's private compiler API.
 */
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, extname, join, relative, resolve } from 'node:path';
import { build } from 'esbuild';
import { cleanBuildOutput } from './lib/build-output-cleanup.mjs';

const require = createRequire(import.meta.url);
const packageRoot = process.cwd();
const packageJson = JSON.parse(readFileSync(join(packageRoot, 'package.json'), 'utf8'));
const packageExternals = Object.keys({
  ...(packageJson.dependencies ?? {}),
  ...(packageJson.optionalDependencies ?? {}),
  ...(packageJson.peerDependencies ?? {}),
});

const workspaceExternalPlugin = {
  name: 'externalize-wrongstack-workspace',
  setup(builder) {
    builder.onResolve({ filter: /^@wrongstack\// }, (args) => ({
      path: args.path,
      external: true,
    }));
  },
};

function outputName(source) {
  const withoutSrc = source.replace(/^src[\\/]/, '');
  return withoutSrc.slice(0, -extname(withoutSrc).length).replaceAll('\\', '/');
}

/** Every `.ts` source under `dir` (relative to the package root), POSIX-separated. */
function listSources(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const rel = `${dir}/${entry.name}`;
    if (entry.isDirectory()) out.push(...listSources(rel));
    else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.d.ts')) out.push(rel);
  }
  return out;
}

function entryMap(sources) {
  return Object.fromEntries(sources.map((source) => [outputName(source), source]));
}

const coreEntries = entryMap([
  'src/index.ts',
  'src/core/index.ts',
  'src/brain/index.ts',
  'src/execution/refine-decisions.ts',
  'src/statusline/index.ts',
  // Plan 28: the exec-sandbox tier contract ships as its own subpath
  // (@wrongstack/core/sandbox) so tools and hosts import it without the core
  // barrel. Without this entry only .d.ts lands in dist and RUNTIME
  // resolution of the subpath fails (tests resolve it through vitest aliases
  // and silently hide the gap).
  'src/sandbox/index.ts',
  // The provider-neutral quota store. Its own entry for the same reason as
  // statusline: status surfaces read it without pulling in the `core` barrel.
  'src/quota/index.ts',
  // Narrow, dependency-free entries so browser bundles (webui, hq-next,
  // vibeui) can import these helpers without dragging the `types` / `core`
  // barrels — those used to reach `types/mode-prompts.ts`, which reads
  // instruction files with `node:fs` at module scope and made Vite externalize
  // Node built-ins into the browser graph. (`types/` + `kernel/` moved to
  // `@wrongstack/contracts` on 2026-10-24; import contracts from there.)
  'src/core/model-ref.ts',
  'src/core/request-conversation-binding.ts',
  'src/cloud-provider.ts',
  // Config boot (bootConfig / flagsToConfigPatch). Composition-root module,
  // so it is its own subpath instead of riding the `infrastructure` barrel.
  'src/boot.ts',
  // Default AgentCoordinationPort (composition root). `@wrongstack/runtime`
  // binds it to AGENT_COORDINATION; the agent loop never imports it.
  'src/utils/index.ts',
  'src/utils/expect-defined.ts',
  'src/utils/next-steps.ts',
  'src/utils/error.ts',
  'src/utils/child-env.ts',
  'src/utils/sage-output-block.ts',
  // Residency display vocabulary — shared with the WebUI context dashboard.
  'src/utils/residency-labels.ts',
  // SAGE memory-kind vocabulary — shared with the WebUI kind pickers/filters.
  'src/utils/sage-kinds.ts',
  // Private/loopback/metadata address literals. Its own entry so the
  // redirect guard in `providers` can import the check without pulling the
  // `utils` barrel into a security-critical fetch path.
  'src/utils/ip-guard.ts',
  'src/utils/tree-kill.ts',
  'src/utils/heap-watchdog.ts',
  'src/execution/prompt-enhancer.ts',
  'src/execution/index.ts',
  'src/design/index.ts',
  'src/registry/index.ts',
  'src/extension/index.ts',
  'src/plugin/index.ts',
  'src/session-catalog/index.ts',
  'src/session-catalog/project-server.ts',
  'src/storage/index.ts',
  'src/security/index.ts',
  'src/models/index.ts',
  'src/infrastructure/index.ts',
  'src/observability/index.ts',
  'src/notifications/index.ts',
  'src/skills/index.ts',
  'src/skills/mentions.ts',
  'src/typesafe/index.ts',
  'src/tasking/index.ts',
  'src/prompts/index.ts',
  'src/performance/index.ts',
  'src/vcs/index.ts',
  'src/hooks/index.ts',
  'src/replay/index.ts',
  // WrongProxy / WrongTrace rewriter. Listed here so esbuild emits
  // `dist/wiring/proxy-rewrite.{js,d.ts}`; without an explicit entry the
  // file is part of the source graph but never lands in `dist/`, and
  // consumers (`@wrongstack/cli`, `@wrongstack/runtime`) hit
  // ERR_PACKAGE_PATH_NOT_EXPORTED at runtime. The instant-apply rebuilder
  // (`createProxyInstantApply`) lives IN this module on purpose: a sibling
  // entry importing it relatively would be inlined per-entry, splitting
  // the ProxyConfig singleton + subscriber set into two instances.
  'src/wiring/proxy-rewrite.ts',
]);

const toolEntries = entryMap([
  'src/index.ts',
  'src/tool-catalog.ts',
  'src/builtin.ts',
  'src/browser/index.ts',
  // Agent-facing management tools (council, fallback, MCP control, plugin
  // manager, Jev), moved here from core/src/tools on 2026-10-24.
  'src/management/index.ts',
  'src/pack.ts',
  'src/tool-tier.ts',
  'src/read.ts',
  'src/write.ts',
  'src/edit.ts',
  'src/replace.ts',
  'src/glob.ts',
  'src/grep.ts',
  'src/bash.ts',
  'src/exec.ts',
  'src/fetch.ts',
  'src/search.ts',
  'src/todo.ts',
  'src/git.ts',
  'src/patch.ts',
  'src/json.ts',
  'src/diff.ts',
  'src/tree.ts',
  'src/lint.ts',
  'src/format.ts',
  'src/typecheck.ts',
  'src/test.ts',
  'src/languages/index.ts',
  'src/install.ts',
  'src/audit.ts',
  'src/outdated.ts',
  'src/logs.ts',
  'src/tool-search.ts',
  'src/tool-use.ts',
  'src/memory.ts',
  'src/mode.ts',
  'src/design.ts',
  'src/kanban.ts',
  'src/plan.ts',
  'src/ps-slash.ts',
  'src/skill.ts',
  'src/task.ts',
  'src/session-kanban.ts',
  'src/session-shell.ts',
  'src/process-registry.ts',
  'src/circuit-breaker.ts',
  'src/tool-icons.ts',
  'src/tool-summary.ts',
  'src/tool-diff.ts',
  'src/next-steps.ts',
  'src/artifact-presentation.ts',
  'src/auto-proceed-loop-guard.ts',
  'src/win32.ts',
  'src/e2e.ts',
  'src/codebase-index/index.ts',
  'src/dead-code/index.ts',
  // Compatibility launchers. Codebase owns the runnable artifacts and the
  // resolvers used by the host, daemon and worker pool.
  'src/codebase-index/worker.ts',
  'src/codebase-index/project-server.ts',
  'src/codebase-index/parser-worker-script.ts',
]);

function pluginEntries() {
  const entries = { index: 'src/index.ts' };
  for (const subpath of Object.keys(packageJson.exports ?? {})) {
    if (!subpath.startsWith('./') || subpath === './package.json') continue;
    const name = subpath.slice(2);
    entries[name] = `src/${name}/index.ts`;
  }
  return entries;
}

const standard = (external = []) => ({
  entries: { index: 'src/index.ts' },
  external,
});

const profiles = {
  '@wrongstack/acp': {
    entries: {
      index: 'src/index.ts',
      client: 'src/client/index.ts',
      agent: 'src/agent/index.ts',
      sdk: 'src/sdk.ts',
      'sdk-unstable': 'src/sdk-unstable.ts',
      v1: 'src/v1.ts',
      legacy: 'src/legacy.ts',
      'wrongstack-acp-agent': 'src/agent/wrongstack-acp-agent.ts',
    },
    workspaceExternal: true,
  },
  '@wrongstack/bench': standard(['@wrongstack/core']),
  '@wrongstack/cli': {
    ...standard(['ws']),
    workspaceExternal: true,
    banner: '#!/usr/bin/env bun',
    // The CLI is the one bundle where deferring a workspace package actually
    // pays: it is loaded by every `wstack` invocation, including ones that only
    // print a version string. Single entry point, so chunking stays simple.
    splitting: true,
  },
  '@wrongstack/core': {
    entries: coreEntries,
    // MANDATORY, not an optimization. `core` publishes ~40 subpath entries and
    // with splitting OFF esbuild inlines every shared module into each one —
    // so `WrongStackError`, `ProviderError`, `AgentError` and every other
    // shared class existed once PER BUNDLE. `instanceof` then silently
    // returned false across a subpath boundary: a ProviderError thrown by
    // `@wrongstack/providers` (built against `core/types`) failed
    // `instanceof ProviderError` inside `core/core`, so `toWrongStackError`
    // flattened every provider failure to a shapeless AgentError. The fallback
    // engine stopped hopping, the provider waiting room was never written to,
    // and the recovery strategies in `execution/error-handler.ts` went dead —
    // all only in BUILT installs, which is why the source-level test suite
    // stayed green. Splitting emits ONE shared chunk, restoring a single class
    // identity (and a single module-level singleton) per process.
    splitting: true,
    // Root-level chunks — see the note on the `@wrongstack/tools` profile.
    chunkNames: '[name]-[hash]',
  },
  // `project-server` must be its own entry: client.ts spawns it via
  // `new URL('./project-server.js', import.meta.url)`, and `client.ts` is
  // bundled into `dist/index.js`. The entry key must NOT contain a `/` — esbuild
  // uses the key (not the source file's directory) for the output path, so the
  // daemon's spawn target resolves to `dist/project-server.js`.
  '@wrongstack/kanban': {
    entries: {
      index: 'src/index.ts',
      'contract-graph': 'src/contract-graph.ts',
      // Browser-safe leaf: the WebUI health bar imports it directly because the
      // barrel reaches the IPC client and drags `node:net` into the bundle.
      'queue-anomalies': 'src/queue-anomalies.ts',
      // Internal lifecycle seam re-exported as a directory module — the slash
      // command imports it from `@wrongstack/kanban/manager/lifecycle` to reach
      // the read-only preflight helpers without dragging the mutating
      // lifecycle source into the bundle. The key MUST keep the `/index` tail:
      // it is the output path, so a bare `manager/lifecycle` key would emit
      // `dist/manager/lifecycle.js` — which is not where the `exports` entry
      // points, AND whose `.d.ts` shim would overwrite the declarations tsc
      // emits for the sibling `src/manager/lifecycle.ts`, erasing the whole
      // lifecycle API (transitionTask and friends) from the barrel.
      'manager/lifecycle/index': 'src/manager/lifecycle/index.ts',
      'project-server': 'src/server/project-server.ts',
      'test-support': 'src/test-support.ts',
    },
    external: [],
  },
  '@wrongstack/persistence': standard(),
  // Vendored WrongMemory daemon client (WrongMemory packages/client-ts @ 50a9d9f).
  '@wrongstack/wrongmemory-client': standard(),
  // Agent role catalog and project-agent identity, extracted below core
  // (src/coordination/agents) on 2026-10-24; ships its role prompts in
  // instructions/agents.
  '@wrongstack/agent-catalog': {
    entries: { index: 'src/index.ts' },
  },
  // Dependency leaf (card #5): kanban sits below core/tools, so the shared
  // regex guard lives here where every tier can import it.
  '@wrongstack/contracts': {
    // Every module is an entry: the package exports `./types/*` and
    // `./kernel/*` so core (and anyone else) can import a single contract
    // module by path. Computed on access so other packages' builds never walk
    // this tree.
    get entries() {
      return entryMap(listSources('src').filter((file) => !file.includes('/__tests__/')));
    },
    // One shared chunk: the error classes, `EventBus` and `Container` must
    // keep a single identity across the per-module entries.
    splitting: true,
    chunkNames: '[name]-[hash]',
    external: [],
  },
  '@wrongstack/primitives': {
    // The narrow subpaths are browser-safe (no `node:*` import reachable):
    // webui imports `@wrongstack/core/utils/error` / `utils/expect-defined`,
    // which re-export them, and the main entry pulls `node:child_process`.
    entries: {
      index: 'src/index.ts',
      error: 'src/error.ts',
      'expect-defined': 'src/expect-defined.ts',
      redaction: 'src/redaction.ts',
      string: 'src/string.ts',
      'safe-json': 'src/safe-json.ts',
      'project-supplied-fence': 'src/project-supplied-fence.ts',
      'tool-capabilities': 'src/tool-capabilities.ts',
    },
    // One shared chunk, so `DefaultSecretScrubber` and the redaction
    // singleton keep a single identity across the entries.
    splitting: true,
    chunkNames: '[name]-[hash]',
    external: [],
  },
  '@wrongstack/vector-memory': standard(['@wrongstack/core', '@wrongstack/sage']),
  '@wrongstack/governance': {
    entries: {
      index: 'src/index.ts',
      'project-daemon': 'src/project-daemon.ts',
    },
    external: [],
  },
  '@wrongstack/mcp': standard(['@wrongstack/core']),
  '@wrongstack/plug-lsp': {
    entries: entryMap(['src/index.ts', 'src/setup.ts']),
    external: ['@wrongstack/core', '@wrongstack/tools'],
  },
  '@wrongstack/plugin-sdk': {
    // Granular runtime subpaths mirror the package.json exports entries:
    // single-symbol consumers (e.g. only `safePath` from sandbox) must not
    // pay the full 10-module runtime barrel on cold import. Entry names map
    // 1:1 onto src module paths, so tsc's per-module .d.ts lands exactly
    // where the exports map points (no shim overwrite — see the kanban
    // `manager/lifecycle` note for the counter-example shape).
    entries: {
      index: 'src/index.ts',
      runtime: 'src/runtime/index.ts',
      'runtime/bounded-map': 'src/runtime/bounded-map.ts',
      'runtime/credential-patterns': 'src/runtime/credential-patterns.ts',
      'runtime/h1-state': 'src/runtime/h1-state.ts',
      'runtime/handles': 'src/runtime/handles.ts',
      'runtime/llm': 'src/runtime/llm.ts',
      'runtime/local-bin': 'src/runtime/local-bin.ts',
      'runtime/redos-guard': 'src/runtime/redos-guard.ts',
      'runtime/safe-json': 'src/runtime/safe-json.ts',
      'runtime/sandbox': 'src/runtime/sandbox.ts',
      // `@wrongstack/plugin-sdk/testing`: the plugin test harness (createPluginTestHarness, FauxProvider).
      'testing/index': 'src/testing/index.ts',
    },
    // local-bin.ts imports + re-exports @wrongstack/tools/win32 — it must
    // stay external (like core) or the win32 helpers get silently bundled
    // while the emitted .d.ts still references the package.
    external: ['@wrongstack/contracts', '@wrongstack/core', '@wrongstack/tools'],
  },
  '@wrongstack/plugins': {
    entries: pluginEntries,
    // Self-reference: the generated factories import each plugin through its
    // own `@wrongstack/plugins/<name>` subpath export (literal specifiers, so
    // the standalone binary's bundler follows them). Keep those as imports of
    // the package's own entries rather than inlining every plugin twice.
    external: ['@wrongstack/core', '@wrongstack/plugin-sdk', '@wrongstack/plugins'],
    sourcemap: false,
  },
  '@wrongstack/providers': {
    entries: entryMap(['src/index.ts', 'src/oauth/index.ts', 'src/provider-definitions.ts']),
    external: ['@wrongstack/core'],
  },
  '@wrongstack/runtime': {
    entries: {
      index: 'src/index.ts',
      pack: 'src/pack.ts',
      host: 'src/host.ts',
      commands: 'src/commands.ts',
      chimera: 'src/chimera.ts',
      tribunal: 'src/tribunal.ts',
      'governance-bootstrap': 'src/governance-bootstrap.ts',
      'governance-sanitize': 'src/governance-sanitize.ts',
      'governance-mutation-snapshot-bridge': 'src/governance-mutation-snapshot-bridge.ts',
      'tool-audit': 'src/tool-audit.ts',
      vision: 'src/vision.ts',
      clipboard: 'src/clipboard.ts',
      probe: 'src/local-llm-probe.ts',
      'jev-checks': 'src/jev-checks.ts',
      'tool-registration': 'src/tool-registration.ts',
      'plugin-host': 'src/plugin-host.ts',
      'provider-utility-tools': 'src/provider-utility-tools.ts',
      'system-prompt-contributors': 'src/system-prompt-contributors.ts',
      'dep-watcher': 'src/dep-watcher.ts',
      'prompt-journal': 'src/prompt-journal.ts',
      'hq-host': 'src/hq-host.ts',
      // Two entries, one binding: the light host entry is what the CLI loads on
      // every exit; the provider entry pulls in @wrongstack/acp, fleet and mcp.
      // Their shared state lives on globalThis (acp-leader/acp-leader-host.ts).
      'acp-leader': 'src/acp-leader.ts',
      'acp-leader-host': 'src/acp-leader-host.ts',
      // The WrongForge leader reads the same globalThis binding.
      'wrongforge-leader': 'src/wrongforge-leader.ts',
      'plugin-management': 'src/plugin-management.ts',
    },
    external: [
      '@wrongstack/core',
      '@wrongstack/governance',
      '@wrongstack/sage',
      '@wrongstack/tools',
    ],
  },
  // HQ control plane, extracted from core (src/hq) on 2026-10-24. The protocol
  // entry stays separate and dependency-light: the HQ dashboard bundles it
  // into the browser.
  '@wrongstack/hq': {
    entries: { index: 'src/index.ts', protocol: 'src/protocol.ts' },
    // Shared chunk, so protocol constants and guards keep one identity.
    splitting: true,
    chunkNames: '[name]-[hash]',
  },
  // Multi-agent coordination (director, fleet, mailbox and its per-project
  // daemon), extracted from core (src/coordination) on 2026-10-24.
  // `mailbox-project-server` is the daemon entry the client spawns: it must
  // stay at the dist ROOT next to the chunks, because the client locates it
  // relative to its own module URL.
  '@wrongstack/coordination': {
    entries: {
      index: 'src/index.ts',
      'mailbox-project-server': 'src/mailbox-project-server.ts',
    },
    splitting: true,
    chunkNames: '[name]-[hash]',
  },
  // Chimera/auto-review and the other built-in plugins, extracted from core
  // (src/plugins) on 2026-10-24.
  '@wrongstack/builtin-plugins': {
    entries: { index: 'src/index.ts' },
  },
  // Git-worktree isolation, extracted from core (src/worktree) on 2026-10-24.
  '@wrongstack/worktree': {
    entries: { index: 'src/index.ts' },
  },
  // Goal / phase orchestration, extracted from core (src/goal) on 2026-10-24.
  '@wrongstack/goal': {
    entries: { index: 'src/index.ts' },
  },
  // Multi-agent fleet host (MultiAgentHost, delegation runtime, ACP/WrongForge
  // workers, companions), extracted from the CLI (src/fleet) on 2026-10-31.
  '@wrongstack/fleet': {
    entries: { index: 'src/index.ts' },
  },
  // Chronicle journal, metrics projection and its per-project daemon,
  // extracted from core (src/chronicle) on 2026-10-24. `project-server` is the
  // daemon entry the client spawns: it must stay at the dist ROOT next to the
  // chunks, because the client locates it relative to its own module URL.
  '@wrongstack/chronicle': {
    entries: { index: 'src/index.ts', 'project-server': 'src/project-server.ts' },
    splitting: true,
    chunkNames: '[name]-[hash]',
  },
  '@wrongstack/sage': {
    entries: {
      index: 'src/index.ts',
      'project-server': 'src/project-server.ts',
      'middleware/tool-call-memory': 'src/middleware/tool-call-memory.ts',
    },
    external: [
      '@wrongstack/core',
      '@wrongstack/core/utils',
      '@wrongstack/persistence',
      // The daemon's symbol-span reader loads it on demand: bundling it would copy the
      // codebase index (and break its wasm lookups relative to its own dist).
      '@wrongstack/tools',
      '@wrongstack/tools/codebase-index',
      '@wrongstack/wrongmemory-client',
    ],
  },
  '@wrongstack/sage-mcp': {
    entries: {
      index: 'src/index.ts',
      cli: 'src/cli.ts',
    },
    workspaceExternal: true,
    postBuild: prependMcpCliShebang,
  },
  '@wrongstack/kanban-mcp': {
    entries: {
      index: 'src/index.ts',
      cli: 'src/cli.ts',
    },
    workspaceExternal: true,
    postBuild: prependMcpCliShebang,
  },
  '@wrongstack/requirement-intake-mcp': {
    entries: {
      index: 'src/index.ts',
      cli: 'src/cli.ts',
    },
    workspaceExternal: true,
    postBuild: prependMcpCliShebang,
  },
  '@wrongstack/mailbox-mcp': {
    entries: {
      index: 'src/index.ts',
      cli: 'src/cli.ts',
    },
    workspaceExternal: true,
    postBuild: prependMcpCliShebang,
  },
  '@wrongstack/codebase-index-mcp': {
    entries: {
      index: 'src/index.ts',
      cli: 'src/cli.ts',
    },
    workspaceExternal: true,
    postBuild: prependMcpCliShebang,
  },
  '@wrongstack/sdd': standard(['@wrongstack/core']),
  '@wrongstack/security-scanner': standard(['@wrongstack/core']),
  '@wrongstack/techstack': standard(['@wrongstack/core', '@wrongstack/tools']),
  '@wrongstack/requirement-intake': standard(['@wrongstack/core']),
  '@wrongstack/loom': {
    // `edit` is browser-safe (yaml only): the WebUI and desktop editors import
    // `@wrongstack/loom/edit` without the node-bound engine. Keep the `/index` tail.
    entries: { index: 'src/index.ts', 'edit/index': 'src/edit/index.ts' },
    external: ['@wrongstack/primitives', 'yaml'],
  },
  '@wrongstack/telegram': standard(['@wrongstack/core']),
  '@wrongstack/webui-protocol': {
    // `frame-resume` has no imports: `@wrongstack/client` bundles it without
    // pulling the core subpaths the main entry imports.
    entries: { index: 'src/index.ts', 'frame-resume': 'src/frame-resume.ts' },
    external: ['@wrongstack/core'],
  },
  // Its one runtime import is webui-protocol's `frame-resume` subpath, which
  // imports nothing: the core subpaths the protocol's main entry loads stay
  // out of a client process.
  '@wrongstack/client': standard(['@wrongstack/webui-protocol']),
  '@wrongstack/browser-tools': {
    entries: entryMap(['src/index.ts', 'src/policy.ts', 'src/security.ts', 'src/tools.ts']),
    splitting: true,
    external: [
      '@playwright/test',
      '@wrongstack/contracts',
      '@wrongstack/core',
      '@wrongstack/primitives',
    ],
  },
  '@wrongstack/codebase': {
    entries: () =>
      entryMap(
        Object.keys(packageJson.exports).map((subpath) =>
          subpath === '.' ? 'src/index.ts' : `src/${subpath.slice(2)}.ts`,
        ),
      ),
    // Keep the store pool, ownership state and circuit breaker shared across
    // subpaths. The parser resolves its WASM relative to the dist root.
    splitting: true,
    chunkNames: '[name]-[hash]',
    external: ['@wrongstack/core', '@wrongstack/persistence', 'node:sqlite', 'web-tree-sitter'],
    postBuild: copyCodebaseWasm,
  },
  '@wrongstack/toolflow': {
    entries: entryMap(['src/index.ts', 'src/presentation.ts']),
  },
  '@wrongstack/tools': {
    entries: toolEntries,
    // Subpath entries share state such as the language profile and process
    // registries. Codebase shares its own state through its package chunks.
    splitting: true,
    // Chunks live at the dist ROOT, not in a subdirectory. Several modules
    // locate sibling artifacts (daemon entry points, worker scripts, the
    // `instructions/` tree) with `new URL(rel, import.meta.url)`, and once
    // splitting moves that code into a chunk the chunk's own location is what
    // those relative paths resolve against. The dist root is the layout their
    // candidate lists already enumerate as the "root bundle" case, so keeping
    // chunks there needs no per-resolver special casing.
    chunkNames: '[name]-[hash]',
    external: [
      '@wrongstack/browser-tools',
      '@wrongstack/codebase',
      '@typescript/typescript6',
      '@wrongstack/core',
      '@wrongstack/kanban',
      '@wrongstack/persistence',
      'node:sqlite',
    ],
  },
  '@wrongstack/tui': {
    // ink, react and react-reconciler are BUNDLED, not external (they are
    // devDependencies for that reason). The reconciler binds hooks to the
    // React copy it resolves; the TUI's components call hooks on the copy
    // THEY resolve. Left to the package manager those can be two copies: a bun
    // global install with an unrelated package pinning react@19.2.7 hoisted
    // ink + react-reconciler next to that copy and nested react@19.3.0 under
    // @wrongstack/tui, so `useState` read a null dispatcher and the TUI never
    // drew. One bundle is one React, whatever else is installed. It also
    // includes Ink 8's bounded text caches in the standalone bundle.
    ...standard(),
    workspaceExternal: true,
    // ink loads `./devtools.js` (static `ws` + `react-devtools-core` imports)
    // only when DEV=true and react-devtools-core is installed. Splitting is
    // off, so esbuild would hoist those imports to the top of dist/index.js
    // and every TUI start would need `ws`. The TUI never attaches React
    // DevTools: resolve that module to an empty one.
    plugins: [
      {
        name: 'drop-ink-devtools',
        setup(builder) {
          builder.onResolve({ filter: /^\.\/devtools\.js$/ }, (args) =>
            /[\\/]ink[\\/]build[\\/]?$/u.test(args.resolveDir)
              ? { path: 'ink-devtools', namespace: 'wrongstack-empty' }
              : undefined,
          );
          builder.onLoad({ filter: /.*/, namespace: 'wrongstack-empty' }, () => ({
            contents: 'export {};',
            loader: 'js',
          }));
        },
      },
    ],
    // Bundled CJS (react-reconciler, stack-utils, signal-exit) calls
    // require('events') and friends; in ESM output esbuild's shim throws
    // "Dynamic require is not supported" unless a real `require` exists.
    banner:
      "import { createRequire as __wrongstackCreateRequire } from 'node:module';\n" +
      'const require = __wrongstackCreateRequire(import.meta.url);',
    postBuild: assertTuiBundlesReactRuntime,
  },
  '@wrongstack/webui-server': {
    entries: {
      index: 'src/index.ts',
      'server/entry': 'src/server/entry.ts',
      // WS handshake policy. Its own entry so the CLI host can wire the same
      // `verifyClient` the standalone server uses instead of keeping a copy.
      'server/ws-auth': 'src/server/ws-auth.ts',
    },
    external: ['@wrongstack/core', '@wrongstack/webui-protocol'],
    postBuild: prependServerShebang,
  },
  '@wrongstack/webui': {
    entries: { index: 'src/main.tsx', types: 'src/types.ts' },
    target: 'es2022',
    platform: 'browser',
    clean: false,
    external: [
      'react',
      'react-dom',
      '@wrongstack/core',
      '@wrongstack/tools',
      '@wrongstack/webui-protocol',
      '@wrongstack/webui-server',
      'tailwindcss',
      './index.css',
      '@fontsource-variable/ibm-plex-sans',
      '@fontsource/ibm-plex-mono',
    ],
    conditions: ['module', 'jsnext:main', 'jsnext'],
    mainFields: ['module', 'jsnext:main', 'main'],
    loader: {
      '.ttf': 'file',
      '.woff': 'file',
      '.woff2': 'file',
    },
    assetNames: 'assets/[name]-[hash]',
    postBuild: writeWebUiServerShim,
  },
};

function copyCodebaseWasm() {
  const source = join(packageRoot, 'src/wasm');
  const target = join(packageRoot, 'dist/wasm');
  if (!existsSync(source)) {
    throw new Error(`Missing vendored tree-sitter WASM directory: ${source}`);
  }
  cpSync(source, target, { recursive: true, force: true });
}

/**
 * The TUI bundle must carry its own React runtime (see the profile note). A
 * bare `react` / `ink` / `react-reconciler` / `scheduler` import in dist means
 * a dependency slipped back to external and the two-React crash is back.
 */
function assertTuiBundlesReactRuntime() {
  // `ws` / `react-devtools-core` come only from ink's devtools module; if they
  // show up, the devtools stub stopped matching and every start needs `ws`.
  const bare =
    /(?:\bfrom\s*|\bimport\s*\(\s*|\b__require\s*\(\s*|\brequire\s*\(\s*)["'](?:react|react\/[^"']+|ink|react-reconciler(?:\/[^"']+)?|scheduler|ws|react-devtools-core)["']/u;
  const offenders = [];
  const walk = (current) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const absolute = join(current, entry.name);
      if (entry.isDirectory()) {
        walk(absolute);
        continue;
      }
      if (entry.name.endsWith('.js') && bare.test(readFileSync(absolute, 'utf8'))) {
        offenders.push(relative(packageRoot, absolute));
      }
    }
  };
  walk(join(packageRoot, 'dist'));
  if (offenders.length > 0) {
    throw new Error(
      `@wrongstack/tui dist must bundle react/ink, but these files import them externally:\n${offenders.map((file) => `- ${file}`).join('\n')}`,
    );
  }
}

function prependServerShebang() {
  const path = join(packageRoot, 'dist/server/entry.js');
  const source = readFileSync(path, 'utf8');
  if (!source.startsWith('#!')) writeFileSync(path, `#!/usr/bin/env bun\n${source}`);
}

function prependMcpCliShebang() {
  const path = join(packageRoot, 'dist/cli.js');
  const source = readFileSync(path, 'utf8');
  if (!source.startsWith('#!')) writeFileSync(path, `#!/usr/bin/env bun\n${source}`);
}

function writeWebUiServerShim() {
  const outdir = join(packageRoot, 'dist/server');
  mkdirSync(outdir, { recursive: true });
  writeFileSync(
    join(outdir, 'index.js'),
    "export * from '@wrongstack/webui-server';\n" +
      "import { startWebUI } from '@wrongstack/webui-server';\n" +
      'export { startWebUI };\n',
  );
  writeFileSync(join(outdir, 'index.d.ts'), "export * from '@wrongstack/webui-server';\n");
}

function emitDeclarations(entries, outdir) {
  if (process.env.WRONGSTACK_SKIP_DTS === '1') return;

  const tsc = join(dirname(require.resolve('typescript/package.json')), 'bin', 'tsc');
  // Drive declarations from the package's tsconfig.json so every exported
  // subpath produces its own .d.ts tree under outDir. Falling back to a
  // bare `--rootDir src --emitDeclarationOnly` only emits the `index`
  // entry's declarations, which breaks subpath imports like
  // `@wrongstack/tools/tool-diff`. Browser packages (webui)
  // override their tsconfig with `noEmit: true`, so they need a
  // dedicated declaration project.
  const dtsProject =
    packageJson.name === '@wrongstack/webui' ? 'tsconfig.dts.json' : 'tsconfig.json';
  const args = [
    tsc,
    '--project',
    dtsProject,
    '--declaration',
    '--declarationMap',
    '--emitDeclarationOnly',
  ];
  const result = spawnSync(process.execPath, args, {
    cwd: packageRoot,
    env: { ...process.env, NODE_OPTIONS: '--max-old-space-size=4096' },
    stdio: 'pipe',
    encoding: 'utf8',
  });
  // Forward tsc output so declaration diagnostics are visible in build logs.
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.status !== 0) {
    throw new Error(`Type declaration emit failed (exit ${result.status ?? 'unknown'})`);
  }

  for (const [name, source] of Object.entries(entries)) {
    const natural = join(packageRoot, outdir, `${outputName(source)}.d.ts`);
    const target = join(packageRoot, outdir, `${name}.d.ts`);
    if (natural === target || !existsSync(natural)) continue;
    mkdirSync(dirname(target), { recursive: true });
    const declaration = readFileSync(natural, 'utf8');
    let specifier = relative(dirname(target), natural)
      .replaceAll('\\', '/')
      .replace(/\.d\.ts$/u, '.js');
    if (!specifier.startsWith('.')) specifier = `./${specifier}`;
    const lines = [`export * from '${specifier}';`];
    if (/\bexport default\b/u.test(declaration)) {
      lines.push(`export { default } from '${specifier}';`);
    }
    writeFileSync(target, `${lines.join('\n')}\n`);
  }
}

async function bundle(config, defaults) {
  const entries = typeof config.entries === 'function' ? config.entries() : config.entries;
  const outdir = config.outdir ?? defaults.outdir ?? 'dist';
  const format = config.format ?? defaults.format ?? 'esm';
  // The patched ws/native entry must ship inside the bundle: registry consumers
  // install ordinary ws, whose public exports do not include that private entry.
  const bundledDependencies = new Set(
    ['@wrongstack/cli', '@wrongstack/providers', '@wrongstack/webui-server'].includes(
      packageJson.name,
    )
      ? ['ws']
      : [],
  );
  const banner = config.banner ?? defaults.banner;
  await build({
    absWorkingDir: packageRoot,
    entryPoints: entries,
    outdir,
    bundle: true,
    format,
    platform: config.platform ?? defaults.platform ?? 'node',
    target: config.target ?? defaults.target ?? 'es2023',
    sourcemap: config.sourcemap ?? defaults.sourcemap ?? true,
    treeShaking: true,
    // Opt-in per package. With splitting OFF, esbuild inlines every
    // dynamically-imported in-repo module into the single output file and
    // HOISTS that module's external imports to the top of the bundle — so an
    // `await import('./x.js')` where `x.ts` imports a workspace package does
    // not defer the package at all. Splitting emits real chunks, which is the
    // only way that boundary survives bundling.
    splitting: config.splitting ?? defaults.splitting ?? false,
    // Match package-builder semantics: published runtime dependencies stay
    // external and are resolved through the package manager. This also avoids
    // duplicating workspace singletons and embedding native/CJS dependencies.
    external: [
      ...packageExternals,
      ...(defaults.external ?? []),
      ...(config.external ?? []),
    ].filter((name) => !bundledDependencies.has(name)),
    plugins: [
      ...(config.workspaceExternal || defaults.workspaceExternal ? [workspaceExternalPlugin] : []),
      ...(config.plugins ?? defaults.plugins ?? []),
    ],
    banner: banner ? { js: banner } : undefined,
    outExtension: config.extension ? { '.js': config.extension } : undefined,
    conditions: config.conditions ?? defaults.conditions,
    mainFields: config.mainFields ?? defaults.mainFields,
    loader: config.loader ?? defaults.loader,
    assetNames: config.assetNames ?? defaults.assetNames,
    chunkNames: config.chunkNames ?? defaults.chunkNames,
    logLevel: 'info',
  });
  await stripBannerFromChunks({ ...config, banner }, defaults, outdir, entries);
  if (bundledDependencies.has('ws') && format === 'esm') initializeBundledCommonJs(outdir);
  return { entries, format, outdir };
}

function initializeBundledCommonJs(outdir) {
  const initialization =
    "import { createRequire as __wrongstackWsRequire } from 'node:module';\nconst require = __wrongstackWsRequire(import.meta.url);\n";
  const walk = (directory) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const absolute = join(directory, entry.name);
      if (entry.isDirectory()) {
        walk(absolute);
        continue;
      }
      if (!entry.name.endsWith('.js')) continue;
      const source = readFileSync(absolute, 'utf8');
      // Only chunks defining esbuild's CJS loader need require. Browser-safe
      // leaves such as provider-definitions must keep their dependency-free API.
      if (!/\bvar __require\s*=/u.test(source)) continue;
      const shebang = /^#![^\r\n]*(?:\r?\n|$)/u.exec(source)?.[0] ?? '';
      writeFileSync(absolute, shebang + initialization + source.slice(shebang.length));
    }
  };
  walk(join(packageRoot, outdir));
}

function assertEsmNodeBuiltinsStayImportable({ format, outdir }) {
  if (format !== 'esm') return;
  const dir = join(packageRoot, outdir);
  const invalid = [];
  const walk = (current) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const absolute = join(current, entry.name);
      if (entry.isDirectory()) {
        walk(absolute);
        continue;
      }
      if (!entry.name.endsWith('.js')) continue;
      const source = readFileSync(absolute, 'utf8');
      if (
        ['@wrongstack/cli', '@wrongstack/providers', '@wrongstack/webui-server'].includes(
          packageJson.name,
        ) &&
        /(?:\bfrom\s*|\bimport\s*\(\s*)["']ws\/native["']/u.test(source)
      ) {
        throw new Error(`Published runtime must bundle the private ws/native entry: ${absolute}`);
      }
      if (/\b__require\(["']node:/u.test(source)) invalid.push(relative(packageRoot, absolute));
    }
  };
  walk(dir);
  if (invalid.length > 0) {
    throw new Error(
      `ESM build contains dynamic Node built-in require calls that fail at runtime:\n${invalid.map((file) => `- ${file}`).join('\n')}`,
    );
  }
}

/**
 * esbuild applies `banner` to EVERY output file, so with code splitting the
 * `#!/usr/bin/env bun` shebang lands on each shared chunk too. Node tolerates
 * it, but a shebang is only meaningful on an executable entry point and it
 * confuses tools that re-read the chunks. Strip it from everything that is not
 * one of the declared entry outputs.
 */
async function stripBannerFromChunks(config, defaults, outdir, entries) {
  const banner = config.banner ?? defaults.banner;
  if (!banner?.startsWith('#!')) return;
  if (!(config.splitting ?? defaults.splitting ?? false)) return;

  const entryBasenames = new Set(Object.keys(entries).map((name) => `${name.split('/').pop()}.js`));
  const dir = join(packageRoot, outdir);
  const walk = (current) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const absolute = join(current, entry.name);
      if (entry.isDirectory()) {
        walk(absolute);
        continue;
      }
      if (!entry.name.endsWith('.js')) continue;
      if (entryBasenames.has(entry.name)) continue;
      const source = readFileSync(absolute, 'utf8');
      if (!source.startsWith(banner)) continue;
      // Keep runtime initialization in shared chunks; only the executable
      // entry needs the first shebang line.
      writeFileSync(absolute, source.replace(/^#![^\r\n]*(?:\r?\n|$)/u, ''));
    }
  };
  walk(dir);
}

const profile = profiles[packageJson.name];
if (!profile) {
  throw new Error(`No package build profile registered for ${packageJson.name}`);
}

if (profile.clean !== false && process.env.WRONGSTACK_SKIP_CLEAN !== '1') {
  const distPath = join(packageRoot, 'dist');
  const cleanupResult = cleanBuildOutput(distPath);
  if (cleanupResult === 'retained-empty') {
    console.warn(`Reusing empty build directory still held open by Windows: ${distPath}`);
  }
}

const builds = profile.builds ?? [profile];
const emitted = [];
for (const buildConfig of builds) emitted.push(await bundle(buildConfig, profile));
for (const buildOutput of emitted) assertEsmNodeBuiltinsStayImportable(buildOutput);

if (profile.declarations !== false) {
  const declarationBuild = emitted[0];
  emitDeclarations(declarationBuild.entries, declarationBuild.outdir);
}

await profile.postBuild?.();

// When root node_modules contains a physical copy (e.g. non-symlink clone on Windows),
// keep root node_modules in sync so resolution of workspace packages reflects current build output.
try {
  const rootNodeModulesPkg = resolve(packageRoot, '..', '..', 'node_modules', packageJson.name);
  if (existsSync(rootNodeModulesPkg)) {
    const distPath = join(packageRoot, 'dist');
    const targetDist = join(rootNodeModulesPkg, 'dist');
    if (existsSync(distPath)) {
      cpSync(distPath, targetDist, { recursive: true, force: true });
    }
  }
} catch {
  // Best effort: if root node_modules is read-only or held, build has still succeeded.
}

console.log(`Built ${packageJson.name} with esbuild + TypeScript declarations.`);
