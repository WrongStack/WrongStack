import type { EventBus } from '@wrongstack/contracts/kernel';
import type {
  AutoThinConfig,
  ConcreteTokenSavingTier,
  DisabledToolMeta,
  MemoryPort,
  SkillLoader,
  Tool,
  ToolDescriptionModeConfig,
  ToolResultRenderModeConfig,
} from '@wrongstack/contracts/types';
import type { ToolRegistry } from '@wrongstack/core/registry';
import { applyToolDescriptionModes, applyToolResultRenderModes } from '@wrongstack/core/utils';
import {
  createSageTools,
  getSageService,
  getSageSurface,
  withSearchAccess,
} from '@wrongstack/sage';
import { BROWSER_TOOL_NAMES, makeSkillTool, nextStepsTool } from '@wrongstack/tools';
import {
  forgetTool,
  relatedMemoryTool,
  rememberTool,
  searchMemoryTool,
} from '@wrongstack/tools/memory';
import { registerBuiltinToolTier, selectBuiltinToolsForTier } from '@wrongstack/tools/tool-tier';
import { createVectorMemoryTools, type VectorMemoryStore } from '@wrongstack/vector-memory';
import { wireKanbanPorts } from './kanban-ports.js';

/**
 * Names kept on the direct provider surface at every tier because they are how
 * the model reaches everything the tier withheld.
 *
 * Below `off`, only the tier's own tools are serialized into a request; the
 * rest stay registered and executable but invisible. This list was empty while
 * the tier documentation claimed the withheld tools were reachable through
 * `tool_search` / `tool_use`, so on a default (`minimal`) session roughly two
 * thirds of the built-in catalog — `git`, `test`, `lint`, `typecheck`, `exec`
 * and the rest — could not be found or called by the leader at all.
 */
const DIRECT_LAZY_GATEWAYS: readonly string[] = ['tool_search', 'tool_use'];

export interface CanonicalHostToolRegistrationOptions {
  registry: ToolRegistry;
  tier: ConcreteTokenSavingTier;
  contextTool?: Tool | undefined;
  coordinationTools?: readonly Tool[] | undefined;
  browser?: { enabled?: boolean } | undefined;
  kanbanGovernance?: boolean | undefined;
  memory?:
    | {
        enabled: boolean;
        store?: MemoryPort | null | undefined;
      }
    | undefined;
  /**
   * Optional vector memory store. When provided, the four
   * `vector_memory_*` tools (remember/search/stats/forget) are registered
   * alongside the SAGE tools under the `vector-memory` namespace. When
   * omitted the registry stays unchanged from the SAGE-only surface.
   *
   * The vector store is independent of SAGE — its own SQLite file under
   * `.wrongstack/vector-memory/`. Failures during search (e.g. the
   * transformers.js backend is unavailable) are swallowed at the store
   * layer and return empty results, so registration is safe even when
   * the embedding model is not yet cached.
   */
  vectorMemory?: { store: VectorMemoryStore } | undefined;
  /**
   * Opt-in `nextsteps` tool (`tools.nextsteps.enabled`). Off unless the host
   * explicitly enables it, so the default surface is unchanged and the leader
   * keeps producing `<nextsteps>` the way it always has.
   */
  nextSteps?: { enabled: boolean } | undefined;
  /**
   * Skill loader for the `skill` tool. The progressive skill manifest (the
   * default `skills.mode`) only lists names and triggers and tells the model to
   * "call the `skill` tool" for the body, so a host that passes a loader to the
   * prompt builder but not here ships a manifest whose every entry is
   * unloadable. Pass `undefined` when `features.skills` is off.
   */
  skillLoader?: SkillLoader | undefined;
  descriptionMode?: ToolDescriptionModeConfig | undefined;
  resultRenderMode?: ToolResultRenderModeConfig | undefined;
  disabledTools?: readonly string[] | undefined;
  /**
   * Audit-trail metadata for `disabledTools` — written by `/tool autothin
   * apply` and consumed by `boot-time auto-thin` so the decision survives
   * restarts. Pair with `disabledTools`: the names live in both, the
   * `reason`/`at` lives here.
   */
  disabledToolMeta?: Readonly<Record<string, DisabledToolMeta>> | undefined;
  /**
   * Stats-driven tool auto-thinning policy (`tools.autoThin`). When provided,
   * the host's boot-time auto-apply uses it to disable underused tools.
   * Pair with `events` so the registry can emit `tool.thinned`.
   */
  autoThin?: AutoThinConfig | undefined;
  /**
   * EventBus the registry should publish `tool.thinned` on. Optional —
   * `thinUnderused()` is a no-op (with a warning) if the registry has no
   * bus. Hosts that wire `wireMetricsToEvents` already have one.
   */
  events?: EventBus | undefined;
}

export interface CanonicalHostToolRegistrationResult {
  builtinTools: readonly Tool[];
  memoryBackend: 'disabled' | 'legacy' | 'sage';
}

/**
 * Apply the production host tool composition in one deterministic order:
 * built-ins, context management, memory, coordination, then presentation and
 * disabled-tool policies.
 */
export function registerCanonicalHostTools(
  options: CanonicalHostToolRegistrationOptions,
): CanonicalHostToolRegistrationResult {
  // Composition-root wiring (#11): core's kanban ports must be live before
  // any tool can run; the governance port fires on every tool call. Idempotent,
  // so every host boot path (CLI, WebUI, MCP, ACP) can call it safely.
  wireKanbanPorts();
  // Keep the complete built-in catalog executable so tool_search/tool_use,
  // roster agents and runtime policy never point at an unregistered name.
  // Provider exposure is the independently bounded surface below.
  const catalogBuiltinTools = registerBuiltinToolTier({
    registry: options.registry,
    tier: 'off',
  });
  const builtinTools = selectBuiltinToolsForTier(options.tier, catalogBuiltinTools);

  if (options.contextTool) options.registry.registerDefault(options.contextTool);

  let memoryBackend: CanonicalHostToolRegistrationResult['memoryBackend'] = 'disabled';
  const memoryStore = options.memory?.store;
  if (options.memory?.enabled && memoryStore) {
    const Sage = getSageService(memoryStore);
    if (Sage) {
      options.registry.registerAllOrThrow(createSageTools(Sage, options.events), 'sage');
      // The compatibility projection has no memory IDs. Report its actual
      // result count without a second query or matching by text.
      options.registry.registerAllOrThrow(
        [
          withSearchAccess(
            searchMemoryTool(memoryStore),
            options.events,
            (out) => out.results.length,
          ),
          relatedMemoryTool(memoryStore),
        ],
        'sage-compatibility',
      );
      memoryBackend = 'sage';
    } else {
      options.registry.registerAllOrThrow(
        [
          rememberTool(memoryStore),
          forgetTool(memoryStore),
          searchMemoryTool(memoryStore),
          relatedMemoryTool(memoryStore),
        ],
        'legacy-memory',
      );
      memoryBackend = 'legacy';
    }
  }

  // Vector memory is a sibling surface, not a replacement for SAGE —
  // register it independently so callers get both lexical (SAGE) and
  // semantic (transformers.js) retrieval paths side-by-side.
  if (options.vectorMemory?.store) {
    // When SAGE is live, hand the raw vector tools its surface so
    // SAGE-mirror hits are re-checked through the shared model-visibility
    // guard before reaching the model. Without it the tools fail closed
    // and withhold mirror rows; independent vector data is unaffected.
    options.registry.registerAllOrThrow(
      createVectorMemoryTools(options.vectorMemory.store, {
        ...(memoryStore ? { sage: getSageSurface(memoryStore) } : {}),
      }),
      'vector-memory',
    );
  }

  if (options.nextSteps?.enabled) options.registry.register(nextStepsTool);

  const skillTool = options.skillLoader ? makeSkillTool(options.skillLoader) : undefined;
  if (skillTool) options.registry.register(skillTool);

  for (const tool of options.coordinationTools ?? []) options.registry.register(tool);

  options.registry.setBrowserToolsEnabled(options.browser?.enabled === true);
  options.registry.setKanbanGovernanceRequired(options.kanbanGovernance === true);
  if (options.tier !== 'off') {
    const directNames = new Set(builtinTools.map((tool) => tool.name));
    for (const name of DIRECT_LAZY_GATEWAYS) directNames.add(name);
    if (options.contextTool) directNames.add(options.contextTool.name);
    if (options.nextSteps?.enabled) directNames.add(nextStepsTool.name);
    // The skill manifest is always in the prompt, so its loader must be too —
    // a manifest that points at a lazy-only tool is a manifest nobody follows.
    if (skillTool) directNames.add(skillTool.name);
    for (const tool of options.coordinationTools ?? []) directNames.add(tool.name);
    if (options.memory?.enabled && memoryStore) {
      for (const name of ['remember', 'search_memory', 'memory_search']) {
        directNames.add(name);
      }
    }
    if (options.vectorMemory?.store) {
      for (const tool of createVectorMemoryTools(options.vectorMemory.store)) {
        directNames.add(tool.name);
      }
    }
    if (options.browser?.enabled) {
      for (const name of BROWSER_TOOL_NAMES) directNames.add(name);
    }
    options.registry.setProviderToolNames([...directNames], options.tier);
    options.registry.setProviderToolExclusions(undefined);
  } else {
    options.registry.setProviderToolNames(undefined);
    // Even under tier 'off', omit the browser suite from the provider surface
    // unless it is enabled. An exclusion, not a list of today's names: a list
    // taken here also hid every tool registered later (MCP servers connect
    // after boot), so tier 'off' never offered them.
    options.registry.setProviderToolExclusions(
      options.browser?.enabled === true ? undefined : BROWSER_TOOL_NAMES,
    );
  }

  applyToolDescriptionModes(options.registry, options.descriptionMode);
  applyToolResultRenderModes(options.registry, options.resultRenderMode);
  if (options.events) options.registry.setEventBus(options.events);
  if (options.disabledTools) options.registry.applyDisabled([...options.disabledTools]);
  if (options.disabledToolMeta) options.registry.applyDisabledMeta(options.disabledToolMeta);

  return { builtinTools, memoryBackend };
}
