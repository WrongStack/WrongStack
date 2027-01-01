# Architecture Health Report

**Generated:** 2027-01-01T21:56:58.734Z
**Scope:** packages, apps; excluded: website

## Summary

| Measure | Value |
|---|---:|
| Workspace packages | 52 |
| Production source files | 7138 |
| Production source lines | 1478010 |
| Test files | 7622 |
| Workspace dependency edges | 274 |
| Relative module edges | 21368 |
| Non-command slash imports | 0 |
| Runtime module cycles | 0 |
| Type-inclusive module cycles | 1 |
| Tests without TypeScript test-project coverage | 51 |
| Tests in multiple TypeScript projects | 2 |

## Verification result

PASS — no blocking architecture-health errors.

## Workspace packages

| Package | Sources | Tests | Workspace dependencies |
|---|---:|---:|---|
| @wrongstack/acp | 77 | 116 | @wrongstack/contracts, @wrongstack/coordination, @wrongstack/core, @wrongstack/primitives |
| @wrongstack/agent-catalog | 47 | 28 | @wrongstack/contracts, @wrongstack/persistence, @wrongstack/primitives |
| @wrongstack/bench | 34 | 77 | @wrongstack/core |
| @wrongstack/browser-tools | 17 | 35 | @wrongstack/contracts, @wrongstack/core, @wrongstack/primitives |
| @wrongstack/builtin-plugins | 52 | 65 | @wrongstack/contracts, @wrongstack/core, @wrongstack/kanban, @wrongstack/primitives |
| @wrongstack/chronicle | 54 | 78 | @wrongstack/contracts, @wrongstack/core, @wrongstack/persistence, @wrongstack/primitives |
| @wrongstack/cli | 700 | 851 | @wrongstack/acp, @wrongstack/agent-catalog, @wrongstack/bench, @wrongstack/builtin-plugins, @wrongstack/chronicle, @wrongstack/codebase-index-mcp, @wrongstack/contracts, @wrongstack/coordination, @wrongstack/core, @wrongstack/fleet, @wrongstack/goal, @wrongstack/hq, @wrongstack/hq-next, @wrongstack/kanban, @wrongstack/kanban-mcp, @wrongstack/loom, @wrongstack/mailbox-mcp, @wrongstack/mcp, @wrongstack/persistence, @wrongstack/plug-lsp, @wrongstack/plugins, @wrongstack/primitives, @wrongstack/providers, @wrongstack/requirement-intake, @wrongstack/requirement-intake-mcp, @wrongstack/runtime, @wrongstack/sage, @wrongstack/sage-mcp, @wrongstack/sdd, @wrongstack/security-scanner, @wrongstack/techstack, @wrongstack/telegram, @wrongstack/tools, @wrongstack/tui, @wrongstack/vector-memory, @wrongstack/vibeui, @wrongstack/webui, @wrongstack/webui-protocol, @wrongstack/webui-server, @wrongstack/worktree, @wrongstack/wrongtrace |
| @wrongstack/client | 7 | 20 | @wrongstack/webui-protocol |
| @wrongstack/codebase | 117 | 48 | @wrongstack/core, @wrongstack/persistence, @wrongstack/primitives |
| @wrongstack/codebase-index-mcp | 6 | 8 | @wrongstack/contracts, @wrongstack/core, @wrongstack/mcp, @wrongstack/tools |
| @wrongstack/contracts | 140 | 25 | @wrongstack/kanban, @wrongstack/primitives |
| @wrongstack/coordination | 198 | 271 | @wrongstack/agent-catalog, @wrongstack/contracts, @wrongstack/core, @wrongstack/kanban, @wrongstack/persistence, @wrongstack/primitives |
| @wrongstack/core | 676 | 943 | @wrongstack/agent-catalog, @wrongstack/contracts, @wrongstack/kanban, @wrongstack/persistence, @wrongstack/primitives |
| @wrongstack/desktop-v2 | 642 | 458 | @wrongstack/contracts, @wrongstack/core, @wrongstack/kanban, @wrongstack/plugins, @wrongstack/project-surfaces, @wrongstack/webui-protocol, @wrongstack/webui-server |
| @wrongstack/fleet | 66 | 63 | @wrongstack/acp, @wrongstack/agent-catalog, @wrongstack/codebase-index-mcp, @wrongstack/contracts, @wrongstack/coordination, @wrongstack/core, @wrongstack/kanban-mcp, @wrongstack/mailbox-mcp, @wrongstack/mcp, @wrongstack/providers, @wrongstack/requirement-intake-mcp, @wrongstack/sage, @wrongstack/sage-mcp, @wrongstack/sdd, @wrongstack/toolflow, @wrongstack/worktree |
| @wrongstack/goal | 32 | 64 | @wrongstack/contracts, @wrongstack/core, @wrongstack/worktree |
| @wrongstack/governance | 45 | 51 | @wrongstack/persistence |
| @wrongstack/hq | 93 | 104 | @wrongstack/contracts, @wrongstack/core, @wrongstack/persistence, @wrongstack/primitives |
| @wrongstack/hq-next | 207 | 133 | @wrongstack/contracts, @wrongstack/coordination, @wrongstack/hq, @wrongstack/tools, @wrongstack/webui-protocol |
| @wrongstack/kanban | 115 | 155 | @wrongstack/persistence, @wrongstack/primitives |
| @wrongstack/kanban-mcp | 6 | 10 | @wrongstack/contracts, @wrongstack/core, @wrongstack/kanban, @wrongstack/mcp, @wrongstack/primitives, @wrongstack/tools |
| @wrongstack/loom | 59 | 35 | @wrongstack/primitives |
| @wrongstack/mailbox-mcp | 7 | 16 | @wrongstack/coordination, @wrongstack/core, @wrongstack/mcp |
| @wrongstack/mcp | 80 | 155 | @wrongstack/contracts, @wrongstack/core |
| @wrongstack/persistence | 13 | 41 | — |
| @wrongstack/plug-lsp | 52 | 80 | @wrongstack/contracts, @wrongstack/core, @wrongstack/tools |
| @wrongstack/plugin-sdk | 14 | 21 | @wrongstack/contracts, @wrongstack/core, @wrongstack/tools |
| @wrongstack/plugins | 176 | 193 | @wrongstack/contracts, @wrongstack/coordination, @wrongstack/core, @wrongstack/plugin-sdk, @wrongstack/primitives, @wrongstack/tools |
| @wrongstack/primitives | 28 | 66 | — |
| @wrongstack/project-surfaces | 357 | 92 | @wrongstack/contracts, @wrongstack/core, @wrongstack/kanban, @wrongstack/loom, @wrongstack/providers, @wrongstack/tools, @wrongstack/webui-protocol |
| @wrongstack/providers | 164 | 187 | @wrongstack/contracts, @wrongstack/core |
| @wrongstack/requirement-intake | 19 | 31 | @wrongstack/core |
| @wrongstack/requirement-intake-mcp | 6 | 7 | @wrongstack/core, @wrongstack/mcp, @wrongstack/requirement-intake |
| @wrongstack/runtime | 152 | 133 | @wrongstack/acp, @wrongstack/agent-catalog, @wrongstack/builtin-plugins, @wrongstack/chronicle, @wrongstack/contracts, @wrongstack/coordination, @wrongstack/core, @wrongstack/fleet, @wrongstack/governance, @wrongstack/hq, @wrongstack/kanban, @wrongstack/mcp, @wrongstack/plug-lsp, @wrongstack/plugins, @wrongstack/primitives, @wrongstack/sage, @wrongstack/security-scanner, @wrongstack/telegram, @wrongstack/tools, @wrongstack/vector-memory, @wrongstack/webui-protocol, @wrongstack/wrongtrace |
| @wrongstack/sage | 184 | 225 | @wrongstack/contracts, @wrongstack/coordination, @wrongstack/core, @wrongstack/hq, @wrongstack/persistence, @wrongstack/primitives, @wrongstack/tools, @wrongstack/wrongmemory-client |
| @wrongstack/sage-mcp | 7 | 10 | @wrongstack/contracts, @wrongstack/core, @wrongstack/mcp, @wrongstack/sage |
| @wrongstack/sdd | 53 | 89 | @wrongstack/contracts, @wrongstack/coordination, @wrongstack/core, @wrongstack/kanban, @wrongstack/primitives, @wrongstack/requirement-intake, @wrongstack/worktree |
| @wrongstack/security-scanner | 22 | 53 | @wrongstack/contracts, @wrongstack/core |
| @wrongstack/techstack | 73 | 129 | @wrongstack/contracts, @wrongstack/core, @wrongstack/persistence, @wrongstack/tools |
| @wrongstack/telegram | 28 | 62 | @wrongstack/contracts, @wrongstack/core, @wrongstack/primitives |
| @wrongstack/toolflow | 7 | 10 | @wrongstack/contracts |
| @wrongstack/tools | 336 | 439 | @wrongstack/agent-catalog, @wrongstack/browser-tools, @wrongstack/codebase, @wrongstack/contracts, @wrongstack/coordination, @wrongstack/core, @wrongstack/kanban, @wrongstack/persistence, @wrongstack/primitives, @wrongstack/toolflow |
| @wrongstack/tui | 528 | 555 | @wrongstack/chronicle, @wrongstack/contracts, @wrongstack/coordination, @wrongstack/core, @wrongstack/goal, @wrongstack/hq, @wrongstack/kanban, @wrongstack/primitives, @wrongstack/runtime, @wrongstack/sage, @wrongstack/sdd, @wrongstack/tools |
| @wrongstack/vector-memory | 18 | 37 | @wrongstack/contracts, @wrongstack/core, @wrongstack/persistence, @wrongstack/sage |
| @wrongstack/vibeui | 116 | 84 | @wrongstack/project-surfaces, @wrongstack/webui-protocol |
| @wrongstack/webui | 835 | 655 | @wrongstack/contracts, @wrongstack/core, @wrongstack/goal, @wrongstack/kanban, @wrongstack/plugins, @wrongstack/project-surfaces, @wrongstack/providers, @wrongstack/tools, @wrongstack/webui-protocol |
| @wrongstack/webui-protocol | 37 | 34 | @wrongstack/contracts, @wrongstack/core, @wrongstack/hq |
| @wrongstack/webui-server | 401 | 520 | @wrongstack/agent-catalog, @wrongstack/builtin-plugins, @wrongstack/chronicle, @wrongstack/contracts, @wrongstack/coordination, @wrongstack/core, @wrongstack/fleet, @wrongstack/goal, @wrongstack/hq, @wrongstack/kanban, @wrongstack/loom, @wrongstack/mcp, @wrongstack/primitives, @wrongstack/providers, @wrongstack/requirement-intake, @wrongstack/runtime, @wrongstack/sage, @wrongstack/sdd, @wrongstack/techstack, @wrongstack/tools, @wrongstack/vector-memory, @wrongstack/webui-protocol, @wrongstack/worktree, @wrongstack/wrongtrace |
| @wrongstack/worktree | 17 | 30 | @wrongstack/contracts, @wrongstack/core |
| @wrongstack/wrongmemory-client | 6 | 6 | — |
| @wrongstack/wrongtrace | 11 | 23 | — |
| wrongstack | 1 | 1 | @wrongstack/cli |

## Module cycles

### Runtime

None.

### Type-inclusive

- packages/contracts/src/types/context.ts ↔ packages/contracts/src/types/conversation-state.ts ↔ packages/contracts/src/types/provider.ts ↔ packages/contracts/src/types/run-env.ts ↔ packages/contracts/src/types/tool.ts

## Largest production files

| Lines | File |
|---:|---|
| 1519 | `packages/core/src/execution/design-dna.ts` |
| 1256 | `packages/acp/src/client/acp-session.ts` |
| 1162 | `packages/core/src/execution/design-md.ts` |
| 1133 | `packages/webui/src/components/ToolResult.tsx` |
| 1060 | `apps/desktop-v2/src/SessionComposer.tsx` |
| 1020 | `packages/project-surfaces/src/office/campus/three/campus-scene.ts` |
| 965 | `apps/desktop-v2/src/ProjectChimera.tsx` |
| 963 | `apps/desktop-v2/src/ProjectRequirements.tsx` |
| 955 | `apps/desktop-v2/src/ModelCatalogSettings.tsx` |
| 910 | `packages/codebase/src/infra-parser.ts` |
| 903 | `packages/acp/src/agent/protocol-session-management.ts` |
| 882 | `packages/acp/src/agent/server-agent-turn.ts` |
| 882 | `packages/builtin-plugins/src/review-followup-briefing.ts` |
| 878 | `apps/desktop-v2/src/ProjectDesignStudio.tsx` |
| 872 | `packages/builtin-plugins/src/review-claim-registry.ts` |
| 859 | `packages/plugins/src/adversary-mode/evaluator.ts` |
| 858 | `packages/tools/src/design-reference.ts` |
| 858 | `packages/webui/src/components/DesignGalleryView.tsx` |
| 853 | `apps/desktop-v2/src/AutomationWorkspace.tsx` |
| 846 | `packages/client/src/client.ts` |
| 839 | `apps/desktop-v2/src/ProjectMailbox.tsx` |
| 836 | `packages/runtime/src/acp-leader/acp-leader-provider.ts` |
| 835 | `packages/webui-protocol/src/loom.ts` |
| 831 | `packages/core/src/execution/design-draw.ts` |
| 805 | `packages/webui-server/src/server/provider-routes.ts` |
| 803 | `packages/runtime/src/portable-commands/acp.ts` |
| 800 | `apps/desktop-v2/src/EngineWorkspace.tsx` |
| 800 | `packages/vibeui/src/components/resource-hub.tsx` |
| 796 | `packages/fleet/src/host-skill-companion.ts` |
| 793 | `apps/desktop-v2/src/SkillLibrary.tsx` |
| 793 | `packages/mailbox-mcp/src/adapter.ts` |
| 790 | `packages/webui-server/src/server/memory-handlers.ts` |
| 787 | `packages/plugins/src/branch-guard/index.ts` |
| 785 | `packages/tools/src/design.ts` |
| 782 | `packages/builtin-plugins/src/auto-review-plugin.ts` |
| 782 | `packages/plugins/src/template-engine/index.ts` |
| 778 | `apps/desktop-v2/src/ProjectGoals.tsx` |
| 778 | `packages/codebase/src/background-indexer.ts` |
| 778 | `packages/coordination/src/sqlite-mailbox.ts` |
| 771 | `packages/coordination/src/multi-agent-coordinator.ts` |
| 767 | `apps/desktop-v2/src/useFileWorkspace.ts` |
| 765 | `packages/plugins/src/adversary-mode/policy.ts` |
| 764 | `packages/project-surfaces/src/loom/LoomChat.tsx` |
| 763 | `packages/plugins/src/adversary-mode/index.ts` |
| 763 | `packages/project-surfaces/src/analytics/AnalyticsDashboard.tsx` |
| 763 | `packages/tools/src/read.ts` |
| 762 | `packages/tui/src/reducers/panel-pickers.ts` |
| 761 | `apps/desktop-v2/src/useDesktop.ts` |
| 761 | `packages/vector-memory/src/store.ts` |
| 759 | `apps/desktop-v2/src/WrongStackSettings.tsx` |

## Exports only tests reference

- 1143 runtime exports are referenced by tests and by no other production file.
- Green coverage on one of these proves the function works, not that anything calls it.
- The set is frozen in `architecture/test-only-exports.json`; the check fires on additions.

## TypeScript test coverage debt

- 51 test files are not included in a package TypeScript test project.
- 2 test files are included in more than one package TypeScript project.

> This report is generated. Change architecture registry inputs or source code, then regenerate it; do not hand-edit measurements.
