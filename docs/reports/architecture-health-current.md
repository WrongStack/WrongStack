# Architecture Health Report

**Generated:** 2026-12-14T19:33:37.418Z
**Scope:** packages, apps; excluded: website

## Summary

| Measure | Value |
|---|---:|
| Workspace packages | 52 |
| Production source files | 6991 |
| Production source lines | 1449452 |
| Test files | 7010 |
| Workspace dependency edges | 274 |
| Relative module edges | 20714 |
| Non-command slash imports | 2 |
| Runtime module cycles | 0 |
| Type-inclusive module cycles | 1 |
| Tests without TypeScript test-project coverage | 36 |
| Tests in multiple TypeScript projects | 0 |

## Verification result

- packages/cli/src/services/sdd/spec-detection.ts: non-command module imports packages/cli/src/slash-commands/sdd-format.ts; move shared logic to packages/cli/src/services
- packages/cli/src/services/sdd/task-manager.ts: non-command module imports packages/cli/src/slash-commands/sdd-format.ts; move shared logic to packages/cli/src/services

## Workspace packages

| Package | Sources | Tests | Workspace dependencies |
|---|---:|---:|---|
| @wrongstack/acp | 75 | 108 | @wrongstack/contracts, @wrongstack/coordination, @wrongstack/core, @wrongstack/primitives |
| @wrongstack/agent-catalog | 45 | 24 | @wrongstack/contracts, @wrongstack/persistence, @wrongstack/primitives |
| @wrongstack/bench | 34 | 73 | @wrongstack/core |
| @wrongstack/browser-tools | 14 | 31 | @wrongstack/contracts, @wrongstack/core, @wrongstack/primitives |
| @wrongstack/builtin-plugins | 49 | 57 | @wrongstack/contracts, @wrongstack/core, @wrongstack/kanban, @wrongstack/primitives |
| @wrongstack/chronicle | 54 | 73 | @wrongstack/contracts, @wrongstack/core, @wrongstack/persistence, @wrongstack/primitives |
| @wrongstack/cli | 680 | 790 | @wrongstack/acp, @wrongstack/agent-catalog, @wrongstack/bench, @wrongstack/builtin-plugins, @wrongstack/chronicle, @wrongstack/codebase-index-mcp, @wrongstack/contracts, @wrongstack/coordination, @wrongstack/core, @wrongstack/fleet, @wrongstack/goal, @wrongstack/hq, @wrongstack/hq-next, @wrongstack/kanban, @wrongstack/kanban-mcp, @wrongstack/loom, @wrongstack/mailbox-mcp, @wrongstack/mcp, @wrongstack/persistence, @wrongstack/plug-lsp, @wrongstack/plugins, @wrongstack/primitives, @wrongstack/providers, @wrongstack/requirement-intake, @wrongstack/requirement-intake-mcp, @wrongstack/runtime, @wrongstack/sage, @wrongstack/sage-mcp, @wrongstack/sdd, @wrongstack/security-scanner, @wrongstack/techstack, @wrongstack/telegram, @wrongstack/tools, @wrongstack/tui, @wrongstack/vector-memory, @wrongstack/vibeui, @wrongstack/webui, @wrongstack/webui-protocol, @wrongstack/webui-server, @wrongstack/worktree, @wrongstack/wrongtrace |
| @wrongstack/client | 7 | 15 | @wrongstack/webui-protocol |
| @wrongstack/codebase | 115 | 34 | @wrongstack/core, @wrongstack/persistence, @wrongstack/primitives |
| @wrongstack/codebase-index-mcp | 6 | 7 | @wrongstack/contracts, @wrongstack/core, @wrongstack/mcp, @wrongstack/tools |
| @wrongstack/contracts | 139 | 18 | @wrongstack/kanban, @wrongstack/primitives |
| @wrongstack/coordination | 196 | 257 | @wrongstack/agent-catalog, @wrongstack/contracts, @wrongstack/core, @wrongstack/kanban, @wrongstack/persistence, @wrongstack/primitives |
| @wrongstack/core | 668 | 887 | @wrongstack/agent-catalog, @wrongstack/contracts, @wrongstack/kanban, @wrongstack/persistence, @wrongstack/primitives |
| @wrongstack/desktop-v2 | 628 | 440 | @wrongstack/contracts, @wrongstack/core, @wrongstack/kanban, @wrongstack/plugins, @wrongstack/project-surfaces, @wrongstack/webui-protocol, @wrongstack/webui-server |
| @wrongstack/fleet | 66 | 52 | @wrongstack/acp, @wrongstack/agent-catalog, @wrongstack/codebase-index-mcp, @wrongstack/contracts, @wrongstack/coordination, @wrongstack/core, @wrongstack/kanban-mcp, @wrongstack/mailbox-mcp, @wrongstack/mcp, @wrongstack/providers, @wrongstack/requirement-intake-mcp, @wrongstack/sage, @wrongstack/sage-mcp, @wrongstack/sdd, @wrongstack/toolflow, @wrongstack/worktree |
| @wrongstack/goal | 24 | 49 | @wrongstack/contracts, @wrongstack/core, @wrongstack/worktree |
| @wrongstack/governance | 45 | 48 | @wrongstack/persistence |
| @wrongstack/hq | 93 | 98 | @wrongstack/contracts, @wrongstack/core, @wrongstack/persistence, @wrongstack/primitives |
| @wrongstack/hq-next | 206 | 126 | @wrongstack/contracts, @wrongstack/coordination, @wrongstack/hq, @wrongstack/tools, @wrongstack/webui-protocol |
| @wrongstack/kanban | 111 | 137 | @wrongstack/persistence, @wrongstack/primitives |
| @wrongstack/kanban-mcp | 6 | 7 | @wrongstack/contracts, @wrongstack/core, @wrongstack/kanban, @wrongstack/mcp, @wrongstack/primitives, @wrongstack/tools |
| @wrongstack/loom | 58 | 26 | @wrongstack/primitives |
| @wrongstack/mailbox-mcp | 7 | 13 | @wrongstack/coordination, @wrongstack/core, @wrongstack/mcp |
| @wrongstack/mcp | 77 | 133 | @wrongstack/contracts, @wrongstack/core |
| @wrongstack/persistence | 10 | 34 | — |
| @wrongstack/plug-lsp | 52 | 76 | @wrongstack/contracts, @wrongstack/core, @wrongstack/tools |
| @wrongstack/plugin-sdk | 14 | 20 | @wrongstack/contracts, @wrongstack/core, @wrongstack/tools |
| @wrongstack/plugins | 171 | 180 | @wrongstack/contracts, @wrongstack/coordination, @wrongstack/core, @wrongstack/plugin-sdk, @wrongstack/primitives, @wrongstack/tools |
| @wrongstack/primitives | 27 | 62 | — |
| @wrongstack/project-surfaces | 348 | 79 | @wrongstack/contracts, @wrongstack/core, @wrongstack/kanban, @wrongstack/loom, @wrongstack/providers, @wrongstack/tools, @wrongstack/webui-protocol |
| @wrongstack/providers | 164 | 175 | @wrongstack/contracts, @wrongstack/core |
| @wrongstack/requirement-intake | 18 | 26 | @wrongstack/core |
| @wrongstack/requirement-intake-mcp | 6 | 6 | @wrongstack/core, @wrongstack/mcp, @wrongstack/requirement-intake |
| @wrongstack/runtime | 149 | 120 | @wrongstack/acp, @wrongstack/agent-catalog, @wrongstack/builtin-plugins, @wrongstack/chronicle, @wrongstack/contracts, @wrongstack/coordination, @wrongstack/core, @wrongstack/fleet, @wrongstack/governance, @wrongstack/hq, @wrongstack/kanban, @wrongstack/mcp, @wrongstack/plug-lsp, @wrongstack/plugins, @wrongstack/primitives, @wrongstack/sage, @wrongstack/security-scanner, @wrongstack/telegram, @wrongstack/tools, @wrongstack/vector-memory, @wrongstack/webui-protocol, @wrongstack/wrongtrace |
| @wrongstack/sage | 182 | 214 | @wrongstack/contracts, @wrongstack/coordination, @wrongstack/core, @wrongstack/hq, @wrongstack/persistence, @wrongstack/primitives, @wrongstack/tools, @wrongstack/wrongmemory-client |
| @wrongstack/sage-mcp | 7 | 8 | @wrongstack/contracts, @wrongstack/core, @wrongstack/mcp, @wrongstack/sage |
| @wrongstack/sdd | 46 | 71 | @wrongstack/contracts, @wrongstack/coordination, @wrongstack/core, @wrongstack/kanban, @wrongstack/primitives, @wrongstack/requirement-intake, @wrongstack/worktree |
| @wrongstack/security-scanner | 21 | 47 | @wrongstack/contracts, @wrongstack/core |
| @wrongstack/techstack | 55 | 77 | @wrongstack/contracts, @wrongstack/core, @wrongstack/persistence, @wrongstack/tools |
| @wrongstack/telegram | 28 | 57 | @wrongstack/contracts, @wrongstack/core, @wrongstack/primitives |
| @wrongstack/toolflow | 6 | 6 | @wrongstack/contracts |
| @wrongstack/tools | 352 | 430 | @wrongstack/agent-catalog, @wrongstack/browser-tools, @wrongstack/codebase, @wrongstack/contracts, @wrongstack/coordination, @wrongstack/core, @wrongstack/kanban, @wrongstack/persistence, @wrongstack/primitives, @wrongstack/toolflow |
| @wrongstack/tui | 530 | 521 | @wrongstack/chronicle, @wrongstack/contracts, @wrongstack/coordination, @wrongstack/core, @wrongstack/goal, @wrongstack/hq, @wrongstack/kanban, @wrongstack/primitives, @wrongstack/runtime, @wrongstack/sage, @wrongstack/sdd, @wrongstack/tools |
| @wrongstack/vector-memory | 18 | 32 | @wrongstack/contracts, @wrongstack/core, @wrongstack/persistence, @wrongstack/sage |
| @wrongstack/vibeui | 109 | 70 | @wrongstack/project-surfaces, @wrongstack/webui-protocol |
| @wrongstack/webui | 831 | 635 | @wrongstack/contracts, @wrongstack/core, @wrongstack/goal, @wrongstack/kanban, @wrongstack/plugins, @wrongstack/project-surfaces, @wrongstack/providers, @wrongstack/tools, @wrongstack/webui-protocol |
| @wrongstack/webui-protocol | 34 | 26 | @wrongstack/contracts, @wrongstack/core, @wrongstack/hq |
| @wrongstack/webui-server | 382 | 489 | @wrongstack/agent-catalog, @wrongstack/builtin-plugins, @wrongstack/chronicle, @wrongstack/contracts, @wrongstack/coordination, @wrongstack/core, @wrongstack/fleet, @wrongstack/goal, @wrongstack/hq, @wrongstack/kanban, @wrongstack/loom, @wrongstack/mcp, @wrongstack/primitives, @wrongstack/providers, @wrongstack/requirement-intake, @wrongstack/runtime, @wrongstack/sage, @wrongstack/sdd, @wrongstack/techstack, @wrongstack/tools, @wrongstack/vector-memory, @wrongstack/webui-protocol, @wrongstack/worktree, @wrongstack/wrongtrace |
| @wrongstack/worktree | 10 | 17 | @wrongstack/contracts, @wrongstack/core |
| @wrongstack/wrongmemory-client | 6 | 6 | — |
| @wrongstack/wrongtrace | 11 | 22 | — |
| wrongstack | 1 | 1 | @wrongstack/cli |

## Module cycles

### Runtime

None.

### Type-inclusive

- packages/contracts/src/types/context.ts ↔ packages/contracts/src/types/conversation-state.ts ↔ packages/contracts/src/types/provider.ts ↔ packages/contracts/src/types/run-env.ts ↔ packages/contracts/src/types/tool.ts

## Largest production files

| Lines | File |
|---:|---|
| 1589 | `apps/desktop-v2/src/ProjectAgentRoster.tsx` |
| 1519 | `packages/core/src/execution/design-dna.ts` |
| 1312 | `packages/project-surfaces/src/acp/AcpClientsPage.tsx` |
| 1244 | `packages/acp/src/client/acp-session.ts` |
| 1162 | `packages/core/src/execution/design-md.ts` |
| 1133 | `packages/webui/src/components/ToolResult.tsx` |
| 1118 | `packages/project-surfaces/src/atlas/codemap-model.ts` |
| 1102 | `apps/desktop-v2/src/ProjectGoals.tsx` |
| 1097 | `packages/webui/src/components/ChimeraReviewsView.tsx` |
| 1060 | `apps/desktop-v2/src/SessionComposer.tsx` |
| 1020 | `packages/project-surfaces/src/office/campus/three/campus-scene.ts` |
| 965 | `apps/desktop-v2/src/ProjectChimera.tsx` |
| 961 | `apps/desktop-v2/src/ProjectRequirements.tsx` |
| 955 | `apps/desktop-v2/src/ModelCatalogSettings.tsx` |
| 917 | `apps/desktop-v2/src/SkillLibrary.tsx` |
| 904 | `packages/codebase/src/infra-parser.ts` |
| 883 | `packages/builtin-plugins/src/review-followup-briefing.ts` |
| 878 | `apps/desktop-v2/src/ProjectDesignStudio.tsx` |
| 877 | `packages/acp/src/agent/protocol-session-management.ts` |
| 872 | `packages/builtin-plugins/src/review-claim-registry.ts` |
| 870 | `packages/acp/src/agent/server-agent-turn.ts` |
| 870 | `packages/runtime/src/chimera/execution-chimera-review.ts` |
| 859 | `packages/plugins/src/adversary-mode/evaluator.ts` |
| 858 | `packages/tools/src/design-reference.ts` |
| 858 | `packages/webui/src/components/DesignGalleryView.tsx` |
| 853 | `apps/desktop-v2/src/AutomationWorkspace.tsx` |
| 853 | `packages/vibeui/src/components/provider-manager.tsx` |
| 839 | `apps/desktop-v2/src/ProjectMailbox.tsx` |
| 836 | `packages/runtime/src/acp-leader/acp-leader-provider.ts` |
| 834 | `packages/client/src/client.ts` |
| 831 | `packages/core/src/execution/design-draw.ts` |
| 826 | `apps/desktop-v2/src/WrongStackSettings.tsx` |
| 805 | `packages/webui-server/src/server/provider-routes.ts` |
| 800 | `apps/desktop-v2/src/RosterRuntimeEditor.tsx` |
| 800 | `packages/runtime/src/portable-commands/acp.ts` |
| 800 | `packages/vibeui/src/components/resource-hub.tsx` |
| 792 | `apps/desktop-v2/src/EngineWorkspace.tsx` |
| 790 | `packages/webui-server/src/server/memory-handlers.ts` |
| 787 | `packages/plugins/src/branch-guard/index.ts` |
| 786 | `packages/vibeui/src/lib/use-session.ts` |
| 785 | `packages/tools/src/design.ts` |
| 781 | `packages/builtin-plugins/src/auto-review-plugin.ts` |
| 777 | `packages/mailbox-mcp/src/adapter.ts` |
| 772 | `packages/cli/src/agora/shared-git.ts` |
| 772 | `packages/fleet/src/host-skill-companion.ts` |
| 767 | `apps/desktop-v2/src/useFileWorkspace.ts` |
| 763 | `packages/plugins/src/adversary-mode/index.ts` |
| 763 | `packages/plugins/src/adversary-mode/policy.ts` |
| 763 | `packages/project-surfaces/src/analytics/AnalyticsDashboard.tsx` |
| 763 | `packages/tools/src/read.ts` |

## Exports only tests reference

- 1132 runtime exports are referenced by tests and by no other production file.
- Green coverage on one of these proves the function works, not that anything calls it.
- The set is frozen in `architecture/test-only-exports.json`; the check fires on additions.

## TypeScript test coverage debt

- 36 test files are not included in a package TypeScript test project.
- 0 test files are included in more than one package TypeScript project.

> This report is generated. Change architecture registry inputs or source code, then regenerate it; do not hand-edit measurements.
