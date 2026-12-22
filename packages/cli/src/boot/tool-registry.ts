/** CLI boot adapter for canonical runtime tool registration and host policies. */

import type { EventBus } from '@wrongstack/contracts/kernel';
import type {
  AutoThinConfig,
  ConcreteTokenSavingTier,
  DisabledToolMeta,
  MemoryPort,
  SkillLoader,
  TokenSavingTier,
  ToolDescriptionModeConfig,
  ToolResultRenderModeConfig,
} from '@wrongstack/contracts/types';
import { normalizeTokenSavingTier } from '@wrongstack/contracts/types';
import {
  makeFleetStatusTool,
  makeMailboxTool,
  makeMailInboxTool,
  makeMailSendTool,
  makeSessionNoteTool,
} from '@wrongstack/coordination';
import { createContextManagerTool } from '@wrongstack/core/infrastructure';
import type { ToolRegistry } from '@wrongstack/core/registry';
import type { SandboxConfig } from '@wrongstack/core/sandbox';
import { configureSandboxPolicy } from '@wrongstack/core/sandbox';
import type { WstackPaths } from '@wrongstack/core/utils';
import { configureChildEnvGitIdentity } from '@wrongstack/core/utils';
import { registerCanonicalHostTools } from '@wrongstack/runtime/tool-registration';
import { getSageService } from '@wrongstack/sage';
import { configureDangerBypass, configureExecPolicy, getProcessRegistry } from '@wrongstack/tools';
import type { VectorMemoryStore } from '@wrongstack/vector-memory';
import { createLoomAgentTools } from '@wrongstack/webui-server';
import { configureGoalPolicy } from '../goal-host.js';

interface RegisterBuiltinToolsDeps {
  toolRegistry: ToolRegistry;
  compactor: unknown;
  config: {
    features: { memory: boolean; tokenSavingMode?: TokenSavingTier | boolean | undefined };
    circuitBreaker?:
      | { enabled?: boolean | undefined; autoKillResetMs?: number | undefined }
      | undefined;
    tools?:
      | {
          descriptionMode?: ToolDescriptionModeConfig | undefined;
          resultRenderMode?: ToolResultRenderModeConfig | undefined;
          disabledTools?: string[] | undefined;
          disabledToolMeta?: Record<string, DisabledToolMeta> | undefined;
          autoThin?: AutoThinConfig | undefined;
          nextsteps?: { enabled?: boolean | undefined } | undefined;
          kanbanGovernance?: boolean | undefined;
          exec?:
            | {
                allow?: string[] | undefined;
                deny?: string[] | undefined;
                danger?: { bypass?: string[] | undefined } | undefined;
              }
            | undefined;
          sandbox?: Partial<SandboxConfig> | undefined;
        }
      | undefined;
    git?:
      | { identity?: { name?: string | undefined; email?: string | undefined } | undefined }
      | undefined;
  };
  /**
   * The concrete tier this session runs at, resolved ONCE by the caller.
   *
   * `features.tokenSavingMode` defaults to `'auto'`, and `'auto'` has two
   * different expansions: `normalizeTokenSavingTier` (window-blind, always
   * `'medium'`) and `resolveTokenSavingTier` (window-aware — `'minimal'` on a
   * modern window). The prompt builder uses the second. Letting this function
   * fall back to the first meant every default session shipped a `'minimal'`
   * shaped prompt over a `'medium'` tool surface: the two halves of one tier
   * disagreed on which tools exist.
   *
   * Hosts therefore resolve the tier once, from the model window they already
   * know at boot, and hand the same concrete value to the registry AND to the
   * prompt builder. The `normalizeTokenSavingTier` fallback below stays for
   * embedders that have no window to resolve against.
   */
  tier?: ConcreteTokenSavingTier | undefined;
  memoryStore: MemoryPort | null | undefined;
  /**
   * Optional vector memory store. When provided, the four
   * `vector_memory_*` tools are registered alongside the SAGE tools so
   * agents get both lexical and semantic retrieval paths in one surface.
   * Omit (or pass `undefined`) to keep the CLI on the SAGE-only surface.
   */
  vectorMemoryStore?: VectorMemoryStore | undefined;
  /** Registers the `skill` tool the progressive skill manifest points at. Omit when skills are off. */
  skillLoader?: SkillLoader | undefined;
  events: EventBus;
  wpaths: Pick<WstackPaths, 'projectDir'>;
}

/** Register the canonical tool surface, then apply CLI-only execution policies. */
export function registerBuiltinTools(deps: RegisterBuiltinToolsDeps): void {
  const tier = deps.tier ?? normalizeTokenSavingTier(deps.config.features.tokenSavingMode);
  registerCanonicalHostTools({
    registry: deps.toolRegistry,
    tier,
    contextTool: createContextManagerTool({ compactor: deps.compactor as never }),
    memory: { enabled: deps.config.features.memory, store: deps.memoryStore },
    vectorMemory: deps.vectorMemoryStore ? { store: deps.vectorMemoryStore } : undefined,
    nextSteps: { enabled: deps.config.tools?.nextsteps?.enabled === true },
    kanbanGovernance: deps.config.tools?.kanbanGovernance,
    skillLoader: deps.skillLoader,
    coordinationTools: [
      ...createLoomAgentTools(
        undefined,
        deps.config.features.memory && deps.memoryStore
          ? {
              sage: getSageService(deps.memoryStore),
              projectDir: deps.wpaths.projectDir,
              disabledTools: deps.config.tools?.disabledTools,
            }
          : undefined,
      ),
      makeMailboxTool({ projectDir: deps.wpaths.projectDir, events: deps.events }),
      makeMailSendTool({ projectDir: deps.wpaths.projectDir, events: deps.events }),
      makeMailInboxTool({ projectDir: deps.wpaths.projectDir, events: deps.events }),
      makeFleetStatusTool({ projectDir: deps.wpaths.projectDir, events: deps.events }),
      makeSessionNoteTool({ projectDir: deps.wpaths.projectDir, events: deps.events }),
    ],
    descriptionMode: deps.config.tools?.descriptionMode,
    resultRenderMode: deps.config.tools?.resultRenderMode,
    disabledTools: deps.config.tools?.disabledTools,
    disabledToolMeta: deps.config.tools?.disabledToolMeta,
    autoThin: deps.config.tools?.autoThin,
    events: deps.events,
  });
  // Apply the configured exec command policy (DEFAULT ∪ allow − deny). `allow`
  // is trusted-config-only — the config loader strips `tools.exec.allow` from
  // any in-project repo config before this point.
  configureExecPolicy(deps.config.tools?.exec ?? {});
  configureDangerBypass(deps.config.tools?.exec?.danger ?? {});
  // Off unless the user opted in; the registry itself starts with it disabled.
  getProcessRegistry().setBreakerConfig({
    enabled: deps.config.circuitBreaker?.enabled === true,
    autoKillResetMs: deps.config.circuitBreaker?.autoKillResetMs ?? 60_000,
  });
  // The exec-family sandbox reads its policy from this injection point at call
  // time; without it `tools.sandbox` (mode/tier/backend/writableRoots) was
  // documented but never enforced, and every host stayed at mode `off`.
  configureSandboxPolicy(deps.config.tools?.sandbox);
  // Autonomous goal verification honors the same trusted exec.allow opt-ins
  // (added to goal's narrower base), so non-JS projects (go/cargo/…) can
  // run their verify command without confirmation when the user allowed it.
  configureGoalPolicy(deps.config.tools?.exec ?? {});
  // Commit identity for every git-touching child process. Trusted-config-only:
  // the loader strips `git` from repo-committed in-project configs.
  configureChildEnvGitIdentity(deps.config.git?.identity ?? null);
}
