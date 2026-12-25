import type {
  CodeAssistDelta,
  CodeAssistResult,
  CodeAssistStarted,
} from '@wrongstack/webui-protocol';
import type {
  ChronicleFacet,
  ChronicleFacetValue,
  ChronicleGraphResult,
  ChronicleMetricsResultPayload,
  ChronicleQueryResult,
  ChronicleStatus,
} from './chronicle.js';
import type {
  WSCollabAnnotationAdded,
  WSCollabAnnotationResolved,
  WSCollabEvent,
  WSCollabInjectionGranted,
  WSCollabParticipantJoined,
  WSCollabParticipantLeft,
  WSCollabPauseGranted,
  WSCollabPauseReleased,
  WSCollabState,
} from './collab.js';
import type {
  AutoHealStatusEvent,
  ConnectionsHealthReport,
  ServiceActionResult,
} from './connections.js';
import type {
  WSAgentStatusChanged,
  WSAgentTimelineMessage,
  WSEternalIteration,
  WSGoalAssessResult,
  WSGoalLifecycle,
  WSGoalList,
  WSGoalProgress,
  WSGoalState,
  WSKanbanResult,
  WSKanbanTaskActivity,
  WSModesList,
  WSWorktreeCleanupResult,
  WSWorktreeDiffResult,
  WSWorktreeEvent,
  WSWorktreeMergeResult,
  WSWorktreeOrphans,
  WSWorktreeState,
  WSWorktreeTimeline,
  WSWorktreeTimelineEvent,
} from './goal-kanban-worktree.js';
import type { WSQueueDrained, WSQueueState } from './prompt-queue.js';
import type {
  WSCodeMapToolExecuted,
  WSCodeMapToolStarted,
  WSIterationCompleted,
  WSIterationLimitReached,
  WSIterationStarted,
  WSOutputProgress,
  WSProviderActiveBlocked,
  WSProviderAuditHistory,
  WSProviderError,
  WSProviderFallback,
  WSProviderFallbackPending,
  WSProviderQuota,
  WSProviderResponse,
  WSProviderRetry,
  WSProviderStatusChanged,
  WSProviderStatusSnapshot,
  WSProviderStreamError,
  WSRunResult,
  WSSessionEnd,
  WSSessionFramesResumed,
  WSSessionResumeProgress,
  WSSessionRunState,
  WSSessionStart,
  WSSessionUserMessage,
  WSTextDelta,
  WSThinkingDelta,
  WSToolExecuted,
  WSToolProgress,
  WSToolUseStart,
} from './protocol-core.js';
import type {
  WSCompactionFailed,
  WSContextCompacted,
  WSContextDebug,
  WSContextEditorApplied,
  WSContextEditorSnapshot,
  WSContextEditorValidation,
  WSContextMaxContext,
  WSContextModeChanged,
  WSContextModesList,
  WSContextPct,
  WSContextRepaired,
  WSDelegateCompleted,
  WSDelegateStarted,
  WSDelegationAutoWakeStarted,
  WSDelegationAutoWakeSuppressed,
  WSDelegationDeliveryPending,
  WSError,
  WSMemoryList,
  WSSessionStats,
  WSTokenCostEstimateUnavailable,
  WSTokenThreshold,
  WSToolConfirmNeeded,
  WSToolConfirmResolved,
  WSToolLoopDetected,
  WSToolsList,
  WSTopicAdviceResult,
  WSTrustPersisted,
  WSUserInputRequested,
  WSUserInputResolved,
} from './runtime.js';
import type {
  WSMemorySageBackfillRecoverable,
  WSMemorySageCandidateResolve,
  WSMemorySageDelete,
  WSMemorySageForFile,
  WSMemorySageGet,
  WSMemorySageGraph,
  WSMemorySageList,
  WSMemorySageListCandidates,
  WSMemorySageListPage,
  WSMemorySageRecover,
  WSMemorySageRemember,
  WSMemorySageSearchBreakdown,
  WSMemorySageUpdate,
} from './sage.js';
import type { WSMemorySageDoctor } from './sage-doctor.js';
import type { WSChimeraServerMessage } from './server-message-chimera.js';
import type { WSFilesGitServerMessage } from './server-message-files.js';
import type { WSFleetServerMessage } from './server-message-fleet.js';
import type { WSMcpServerMessage } from './server-message-mcp.js';
import type { WSSystemMiscServerMessage } from './server-message-system.js';
import type {
  WSDesignDraw,
  WSDesignKept,
  WSDesignList,
  WSDesignMaterialize,
  WSDesignPhotos,
  WSDesignSet,
  WSDesignSnapshot,
  WSDesignState,
  WSDesignSwap,
  WSDesignTune,
  WSDesignUse,
  WSDesignVerify,
  WSSkillContent,
  WSSkillsCreated,
  WSSkillsEdited,
  WSSkillsExported,
  WSSkillsInstalled,
  WSSkillsList,
  WSSkillsUninstalled,
  WSSkillsUpdated,
} from './skills-design.js';
import type {
  WSAuthOAuthProviders,
  WSAuthOAuthStatus,
  WSCatalogModelSearchResult,
  WSCommandCatalog,
  WSCommandResult,
  WSCompletionResult,
  WSDiagGet,
  WSFallbackSuggestions,
  WSFilesList,
  WSHqState,
  WSKeyOperationResult,
  WSModelSwitchResult,
  WSProviderCatalog,
  WSProviderModels,
  WSProviderModelTestComplete,
  WSProviderModelTestResult,
  WSProviderModelTestStarted,
  WSProviderProbe,
  WSSavedProviders,
  WSSessionInspect,
  WSSessionsList,
  WSSideEffects,
  WSStatsGet,
  WSTodosCleared,
  WSTodosUpdated,
} from './system.js';

/** `code.assist.started` — the server accepted the run and is starting the agent. */
export interface WSCodeAssistStarted {
  type: 'code.assist.started';
  payload: CodeAssistStarted;
}

/** `code.assist.delta` — one streamed chunk of assistant text. */
export interface WSCodeAssistDelta {
  type: 'code.assist.delta';
  payload: CodeAssistDelta;
}

/** `code.assist.result` — the terminal frame for a run. */
export interface WSCodeAssistResult {
  type: 'code.assist.result';
  payload: CodeAssistResult;
}

export type WSServerMessage =
  | { type: 'acp.commands'; payload: Record<string, unknown> }
  | { type: 'acp.config_options'; payload: Record<string, unknown> }
  | { type: 'acp.mode'; payload: Record<string, unknown> }
  | {
      type: 'plugin.ui.updated';
      payload: {
        statusChips: Array<import('@wrongstack/project-surfaces/plugin-ui').PluginStatusChipItem>;
        panelIds?: string[] | undefined;
      };
    }
  | {
      type: 'plugin.ui.notify';
      payload: {
        owner: string;
        message: string;
        tone: import('@wrongstack/contracts/types/plugin').PluginUiTone;
      };
    }
  | {
      type: 'plugin.ui.prompt';
      payload: {
        requestId: string;
        promptId?: string | undefined;
        owner: string;
        kind: 'select' | 'confirm' | 'input';
        title: string;
        message?: string | undefined;
        options?: Array<{ value: string; label: string; hint?: string | undefined }> | undefined;
      };
    }
  | {
      type: 'plugin.ui.prompt_resolved';
      payload: { requestId: string; promptId?: string | undefined };
    }
  | {
      type: 'model.tier_proposed';
      payload: {
        sessionId?: string | undefined;
        fromTier?: string | undefined;
        toTier: string;
        target: { provider: string; model: string };
        reason: string;
        projectedSavingsUsd: number;
        reWarmCostUsd: number;
      };
    }
  | {
      type: 'leader.effort_changed';
      payload: {
        sessionId?: string | undefined;
        effort: string | null;
        reason?: string | undefined;
      };
    }
  | WSQueueState
  | WSQueueDrained
  | WSSessionUserMessage
  | WSSessionStart
  | WSSessionEnd
  // Code Assist ("Ask AI"). Deliberately NOT session-scoped: these belong to
  // a throwaway analysis agent, not to any session the user can see.
  | WSCodeAssistStarted
  | WSCodeAssistDelta
  | WSCodeAssistResult
  | WSTextDelta
  | WSThinkingDelta
  | WSOutputProgress
  | WSToolUseStart
  | WSToolProgress
  | WSToolExecuted
  | WSCodeMapToolStarted
  | WSCodeMapToolExecuted
  | WSIterationStarted
  | WSIterationCompleted
  | WSIterationLimitReached
  | WSProviderResponse
  | WSProviderRetry
  | WSProviderAuditHistory
  | WSProviderError
  | WSProviderFallback
  | WSProviderFallbackPending
  | WSProviderStatusChanged
  | WSProviderQuota
  | WSProviderStatusSnapshot
  | WSProviderActiveBlocked
  | WSProviderStreamError
  | WSRunResult
  | WSSessionFramesResumed
  | WSSessionRunState
  | WSSessionResumeProgress
  | WSSessionStats
  | WSError
  | WSToolConfirmNeeded
  | WSToolConfirmResolved
  | WSUserInputRequested
  | WSUserInputResolved
  | WSTrustPersisted
  | WSToolLoopDetected
  | WSDelegateStarted
  | WSDelegateCompleted
  | WSDelegationDeliveryPending
  | WSDelegationAutoWakeStarted
  | WSDelegationAutoWakeSuppressed
  | WSContextDebug
  | WSContextCompacted
  | WSCompactionFailed
  | WSContextRepaired
  | WSContextEditorSnapshot
  | WSContextEditorValidation
  | WSContextEditorApplied
  | WSContextPct
  | WSTopicAdviceResult
  | WSContextMaxContext
  | WSTokenThreshold
  | WSTokenCostEstimateUnavailable
  | WSContextModesList
  | WSContextModeChanged
  | WSToolsList
  | WSMemoryList
  | WSMemorySageList
  | WSMemorySageListPage
  | WSMemorySageListCandidates
  | WSMemorySageGet
  | WSMemorySageGraph
  | WSMemorySageSearchBreakdown
  | WSMemorySageUpdate
  | WSMemorySageRemember
  | WSMemorySageDelete
  | WSMemorySageRecover
  | WSMemorySageCandidateResolve
  | WSMemorySageDoctor
  | WSMemorySageBackfillRecoverable
  | WSMemorySageForFile
  | WSSkillsList
  | WSSkillContent
  | WSDesignDraw
  | WSDesignKept
  | WSDesignList
  | WSDesignUse
  | WSDesignState
  | WSDesignSet
  | WSDesignSnapshot
  | WSDesignTune
  | WSDesignSwap
  | WSDesignMaterialize
  | WSDesignPhotos
  | WSDesignVerify
  | WSSkillsInstalled
  | WSSkillsUninstalled
  | WSSkillsUpdated
  | WSSkillsCreated
  | WSSkillsEdited
  | WSSkillsExported
  | WSDiagGet
  | WSStatsGet
  | WSCommandCatalog
  | WSCommandResult
  | { type: 'connections.health_result'; payload: ConnectionsHealthReport }
  | { type: 'connections.health_error'; payload: { message: string } }
  | { type: 'connections.service_action_result'; payload: ServiceActionResult }
  | { type: 'connections.auto_heal_status'; payload: AutoHealStatusEvent }
  | { type: 'chronicle.status_result'; payload: ChronicleStatus }
  | { type: 'chronicle.query_result'; payload: ChronicleQueryResult }
  | {
      type: 'chronicle.facet_result';
      payload: {
        field: ChronicleFacet;
        values: ChronicleFacetValue[];
        diagnostics: { sourceFiles: number; invalidLines: number };
      };
    }
  | {
      type: 'chronicle.facets_result';
      payload: {
        values: Partial<Record<ChronicleFacet, ChronicleFacetValue[]>>;
        diagnostics: { sourceFiles: number; invalidLines: number };
      };
    }
  | { type: 'chronicle.graph_result'; payload: ChronicleGraphResult }
  | { type: 'chronicle.metrics_result'; payload: ChronicleMetricsResultPayload }
  | { type: 'chronicle.error'; payload: { message: string; requestId?: string | undefined } }
  | WSSessionsList
  | WSSessionInspect
  | WSProviderCatalog
  | WSCatalogModelSearchResult
  | WSFallbackSuggestions
  | WSProviderModels
  | WSProviderModelTestStarted
  | WSProviderModelTestResult
  | WSProviderModelTestComplete
  | WSSavedProviders
  | WSProviderProbe
  | WSKeyOperationResult
  | WSModelSwitchResult
  | WSAuthOAuthStatus
  | WSAuthOAuthProviders
  | WSHqState
  | WSFilesList
  | WSFilesGitServerMessage
  | WSCompletionResult
  | WSTodosUpdated
  | WSTodosCleared
  | WSModesList
  | WSGoalState
  | WSGoalProgress
  | WSGoalLifecycle
  | WSGoalList
  | WSGoalAssessResult
  | WSEternalIteration
  | WSAgentTimelineMessage
  | WSAgentStatusChanged
  | WSKanbanResult
  | WSKanbanTaskActivity
  | WSWorktreeState
  | WSWorktreeEvent
  | WSWorktreeTimeline
  | WSWorktreeTimelineEvent
  | WSWorktreeOrphans
  | WSWorktreeCleanupResult
  | WSWorktreeMergeResult
  | WSWorktreeDiffResult
  | WSCollabState
  | WSCollabParticipantJoined
  | WSCollabParticipantLeft
  | WSCollabEvent
  | WSCollabAnnotationAdded
  | WSCollabAnnotationResolved
  | WSCollabPauseGranted
  | WSCollabPauseReleased
  | WSCollabInjectionGranted
  | WSSideEffects
  | WSMcpServerMessage
  | WSChimeraServerMessage
  | WSFleetServerMessage
  | WSSystemMiscServerMessage;

export type { WSChimeraServerMessage } from './server-message-chimera.js';
export type { GitImageDiff, WSFilesGitServerMessage } from './server-message-files.js';
export type { WSFleetServerMessage } from './server-message-fleet.js';
export type { WSMcpServerMessage } from './server-message-mcp.js';
export type {
  WSPromptJournalEntry,
  WSPromptsJournalPayload,
  WSSystemMiscServerMessage,
  WSSystemPromptInfo,
  WSSystemPromptVariantInfo,
} from './server-message-system.js';
