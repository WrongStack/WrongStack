export {
  buildAgentArgs,
  resolveWstackCommand,
  STDIN_PROMPT,
  type WstackCommand,
} from './agent/argv.js';
export { ChildAgentRunner } from './agent/child-runner.js';
export {
  type ProgressKind,
  type ProgressSummary,
  summarizeProgress,
} from './agent/progress.js';
export { parseLines, resultFrom, sessionIdOf } from './agent/stream-json.js';
export {
  CHAT_DETAIL_PREFIX,
  CHAT_UNKNOWN_SESSION,
  chatScope,
  inChatScope,
  LEGACY_WEBUI_CHAT_DETAIL,
  pendingChatApproval,
} from './chat/scope.js';
export {
  type EngineOptions,
  LoomEngine,
  nodeWrites,
  type PendingApproval,
  type RunOutcome,
  type StartRequest,
} from './engine/runner.js';
export { resolveInputs } from './engine/scope.js';
export { errorMessage, LoomError, type LoomErrorKind } from './errors.js';
export { evaluateSource, truthy } from './expr/eval.js';
export { FUNCTIONS } from './expr/functions.js';
export { renderTemplate, renderText } from './expr/template.js';
export { contentHash as pipelineRevision } from './fs-util.js';
export type {
  ApprovalRequest,
  LoomEvent,
  NodeResult,
  NodeUsage,
  RunMeta,
  RunStatus,
} from './journal/events.js';
export { type RunState, replay } from './journal/replay.js';
export { RunStore } from './journal/run-store.js';
export { ArmedStore, type ArmedTrigger } from './library/armed.js';
export {
  applyImport,
  type BundleItem,
  describeBundle,
  exportBundle,
  type ImportPlanItem,
  type LoomBundle,
  planImport,
  readBundle,
} from './library/bundle.js';
export {
  formatRef,
  type ItemKind,
  type LibraryItem,
  type LibraryRoots,
  type ListedItem,
  type LoadedPipeline,
  LoomLibrary,
  parseRef,
  type Revision,
} from './library/library.js';
export { reviewPipeline, type TrustReview, TrustStore } from './library/trust.js';
export { acquireLease, isProcessAlive, readLeaseOwner } from './locks/pid-lease.js';
export type {
  AgentRequest,
  AgentResult,
  AgentRunner,
  CronPort,
  HttpClient,
  HttpRequest,
  HttpResponse,
  KanbanClaim,
  KanbanPort,
  KanbanTaskView,
  LoomPorts,
  Notifier,
  ProcessControl,
  ScriptRequest,
  ScriptResult,
  ScriptRunner,
  ShellRequest,
  ShellResult,
  ShellRunner,
  SkillSource,
} from './ports.js';
export { validateJsonSchema } from './schema/json-schema.js';
export { normalizePipeline, normalizeProfile, parseDocument } from './schema/parse.js';
export { formatIssues, hasErrors, validatePipeline } from './schema/validate.js';
export { FetchHttpClient } from './shell/http-client.js';
export { defaultProcessControl, killTree } from './shell/process-control.js';
export { FileShellRunner, shellPlan } from './shell/shell-runner.js';
export { gitTreeFingerprint } from './shell/tree-fingerprint.js';
export { LoomScheduler, type SchedulerOptions } from './triggers/scheduler.js';
export * from './types.js';
