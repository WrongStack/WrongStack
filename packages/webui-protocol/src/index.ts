// Core types browser surfaces name, re-exported so they reach core only
export type {
  AcpRuntimeOption,
  AcpRuntimeOptionsResult,
  AcpRuntimeSelections,
  AcpRuntimeValues,
} from '@wrongstack/contracts/types/acp-runtime';
export * from './roster.js';
// through this package.

export type {
  BrowserElementSelection,
  Message,
  SessionMarker,
} from '@wrongstack/contracts/types';
export {
  acpAgentName,
  agentRuntimeLabel,
  isAcpProvider,
} from '@wrongstack/contracts/types/agent-identity';
// One automatic-resume policy for every surface after a provider failure, so
// VibeUI cannot drift from the TUI, REPL and WebUI.
export {
  DEFAULT_FAILED_RUN_RESUME_BASE_MS,
  failedRunResumeDelayMs,
  failedRunResumePrompt,
  isResumableRunFailure,
  MAX_FAILED_RUN_RESUMES,
} from '@wrongstack/contracts/types/failed-run-resume';
// Browser surfaces must project a resumed session through the SAME function
// the TUI and the servers use, or the ordering drifts again — which is exactly
// how the four separate replay renderers came about.
export type { SessionToolMeta } from '@wrongstack/contracts/types/session-timeline';
export { projectSessionTimeline } from '@wrongstack/contracts/types/session-timeline';
export {
  reduceStreamActivity,
  STREAM_ACTIVITY_WINDOW_MS,
  type StreamActivity,
  startStreamActivity,
  streamActivityView,
} from '@wrongstack/contracts/types/stream-activity';
export * from '@wrongstack/contracts/types/workflow-tags';
export {
  detectSkillMention,
  extractSkillMentions,
  insertSkillMention,
  matchSkillMentions,
  preserveSkillMentions,
  type SkillMention,
  type SkillMentionCandidate,
} from '@wrongstack/core/skill-mentions';
export {
  indexInsideCodeFence,
  isFinalTurnStopReason,
  type ParsedNextStep,
  parseNextSteps,
  projectNextStepsToolInput,
  stripNextStepsBlock,
} from '@wrongstack/core/utils/next-steps';
export {
  AGENT_WATCH_NOTICE_BODY_MAX_CHARS,
  type AgentWatchEntry,
  type AgentWatchNotice,
  type AgentWatchSnapshot,
  agentWatchesForSession,
  agentWatchNoticeLines,
  formatAgentWatchRemaining,
  parseAgentWatchNotice,
  parseAgentWatchSnapshot,
} from './agent-watch.js';
export {
  AUTO_WAKE_PROMPT_MARKER,
  autoWakeNoticeText,
  formatAutoWakeNotice,
  formatAutoWakeSuppressedNotice,
  formatDeliveryPendingNotice,
  isAutoWakePrompt,
} from './auto-wake.js';
export * from './automation.js';
export * from './automation-commands.js';
export * from './automation-portability.js';
export type {
  AutomationCIResult,
  AutomationPullRequestPlan,
  AutomationPullRequestReceipt,
  AutomationPullRequestView,
} from './automation-pull-request.js';
export type {
  CodeAssistDelta,
  CodeAssistMutatingPreset,
  CodeAssistPreset,
  CodeAssistResult,
  CodeAssistRunRequest,
  CodeAssistStarted,
  CodeAssistTarget,
} from './code-assist.js';
export { codeAssistAllowsEdits } from './code-assist.js';
export {
  createSurfaceConnectionState,
  DEFAULT_SURFACE_CONNECTION_CONFIG,
  enqueueBounded,
  isConnectionHeartbeatTimedOut,
  markConnectionActivity,
  markConnectionConnecting,
  markConnectionOpen,
  planConnectionReconnect,
  type ReconnectPlan,
  resetConnection,
  type SurfaceConnectionConfig,
  type SurfaceConnectionPhase,
  type SurfaceConnectionState,
  stopConnection,
} from './connection-fsm.js';
export type {
  CoreClientMessage,
  CoreServerMessage,
  SessionScopedPayload,
  WSAbort,
  WSCodeMapFileTarget,
  WSError,
  WSIterationCompleted,
  WSIterationStarted,
  WSOutputProgress,
  WSPing,
  WSPong,
  WSProviderError,
  WSProviderRetry,
  WSRunResult,
  WSSessionEnd,
  WSSessionFramesResumed,
  WSSessionNew,
  WSSessionResume,
  WSSessionRunState,
  WSSessionStart,
  WSSessionSubscribe,
  WSSessionsList,
  WSSessionsListRequest,
  WSSessionUserMessage,
  WSTextDelta,
  WSThinkingDelta,
  WSToolConfirmNeeded,
  WSToolConfirmResolved,
  WSToolConfirmResult,
  WSToolExecuted,
  WSToolProgress,
  WSToolUseStart,
  WSUserMessage,
  WSUserMessageImage,
} from './conversation-core.js';
export { decodeProtocolFrame, decodeProtocolMessage } from './decoder.js';
export * from './environment-profile.js';
export type { WrongStackErrorKind, WrongStackErrorModel } from './error-model.js';
export { FrameResume } from './frame-resume.js';
export {
  detectGitHubMention,
  type GitHubMention,
  type GitHubMentionCandidate,
  insertGitHubMention,
  matchGitHubMentions,
} from './github-mention.js';
export type {
  GitHubAction,
  GitHubActionRequest,
  GitHubActionResult,
  GitHubBranchState,
  GitHubCheck,
  GitHubCreateContext,
  GitHubCreateRequest,
  GitHubCreateResult,
  GitHubIssueSummary,
  GitHubItemBase,
  GitHubItemDetail,
  GitHubItemDetailView,
  GitHubItemKind,
  GitHubLabel,
  GitHubLabelsView,
  GitHubLineComment,
  GitHubListMine,
  GitHubListPage,
  GitHubListState,
  GitHubMergeMethod,
  GitHubPullFile,
  GitHubPullSummary,
  GitHubRepositoryStatus,
  GitHubRepositoryView,
  GitHubReview,
  GitHubReviewDraftComment,
  GitHubTokenSource,
} from './github-repository.js';
export type {
  ApiErrorBody,
  ApiSession,
  ApiSessionAgent,
  ApiSessionAgents,
  ApiSessionEvent,
  ApiSessionEvents,
  ApiSessionInterruptRequest,
  ApiSessionInterruptResponse,
  ApiSessionMessageRequest,
  ApiSessionMessageResponse,
} from './http-api.js';
export {
  applyLoomEvent,
  CLIENT_LOOM_MESSAGE_TYPES,
  emptyLoomRunView,
  LOOM_FRAME_MAX_STRING,
  LOOM_SNAPSHOT_MAX_EVENTS,
  LOOM_SNAPSHOT_MAX_PROGRESS,
  type LoomApprovalView,
  type LoomChatApprovalView,
  type LoomChatRunStatus,
  type LoomChatRunView,
  type LoomChatState,
  type LoomCheckAttempt,
  type LoomEventView,
  type LoomGraph,
  type LoomGraphEdge,
  type LoomGraphNode,
  type LoomInputView,
  type LoomLibraryEntry,
  type LoomNodeState,
  type LoomNodeView,
  type LoomPipelineView,
  type LoomProgressKind,
  type LoomProgressLine,
  type LoomRunAction,
  type LoomRunActionResult,
  type LoomRunEventFrame,
  type LoomRunProgressFrame,
  type LoomRunSnapshot,
  type LoomRunStatus,
  type LoomRunSummary,
  type LoomRunView,
  type LoomState,
  loomRunViewOf,
  parseLoomChatState,
  parseLoomPipeline,
  parseLoomRunAction,
  parseLoomRunEvent,
  parseLoomRunProgress,
  parseLoomRunSnapshot,
  parseLoomState,
  SERVER_LOOM_MESSAGE_TYPES,
} from './loom.js';
export {
  CLIENT_LOOM_LIBRARY_MESSAGE_TYPES,
  type LoomBundlePlanItem,
  type LoomBundlePlanView,
  type LoomBundleView,
  type LoomCatalogProvider,
  type LoomCatalogView,
  type LoomHistoryView,
  type LoomIssueView,
  type LoomItemKind,
  type LoomItemView,
  type LoomLibraryAction,
  type LoomResultView,
  type LoomRevisionView,
  type LoomTriggersView,
  type LoomTriggerView,
  type LoomTrustView,
  type LoomValidationView,
  type LoomWritableTier,
  parseLoomBundle,
  parseLoomBundlePlan,
  parseLoomCatalog,
  parseLoomHistory,
  parseLoomItem,
  parseLoomResult,
  parseLoomTriggers,
  parseLoomTrust,
  parseLoomValidation,
  SERVER_LOOM_LIBRARY_MESSAGE_TYPES,
} from './loom-library.js';
export { eligibleLoomTask, recommendLoomWorkflow } from './loom-suggestions.js';
export type { MCPTaskView } from './mcp-tasks.js';
export {
  isMessageConfirmation,
  MESSAGE_RESEND_WINDOW_MS,
  MESSAGE_UNCONFIRMED_MS,
  MessageOutbox,
  type OutboxChanges,
  type OutboxMessage,
} from './message-outbox.js';
export {
  type ChatProjection,
  type FleetProjection,
  type HqAlertProjection,
  type HqCommandStatusProjection,
  type HqEventProjection,
  type HqFleetProjection,
  projectChatMessage,
  projectFleetMessage,
  projectHqAlertMessage,
  projectHqCommandStatusMessage,
  projectHqEventMessage,
  projectHqFleetMessage,
  projectSessionMessage,
  projectToolMessage,
  type SessionProjection,
  type ToolProjection,
} from './projections.js';
export {
  CLIENT_MESSAGE_TYPES,
  type ExactClientMessageType,
  type ExactServerMessageType,
  isRegisteredMessageType,
  SERVER_MESSAGE_TYPES,
} from './registry.js';
export {
  buildReplayPayload,
  MAX_OPEN_SESSIONS_PER_CONNECTION,
  REPLAY_MESSAGE_CAP,
  type ReplayPayloadFields,
  type ReplaySource,
} from './replay-payload.js';
export type {
  CanonicalClientMessage,
  CanonicalClientMessageType,
  CanonicalServerMessage,
  CanonicalServerMessageType,
  ProtocolDecodeIssue,
  ProtocolDecodeResult,
  ProtocolDirection,
  ProtocolEnvelope,
} from './types.js';
export {
  HOST_CAPABILITY_ETERNAL_AUTONOMY,
  negotiateProtocol,
  type ProtocolAdvertisement,
  type ProtocolNegotiation,
  protocolAdvertisement,
  SURFACE_PROTOCOL_CAPABILITIES,
  SURFACE_PROTOCOL_MIN_VERSION,
  SURFACE_PROTOCOL_VERSION,
  type SurfaceProtocolCapability,
} from './version.js';
