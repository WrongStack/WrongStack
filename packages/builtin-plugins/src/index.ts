/**
 * Built-in WrongStack plugins: chimera and auto-review (with the review
 * finding/report/claim stores), skills, prompts, sync, cloud-config sync and
 * specialist triggers. Extracted from `@wrongstack/core` (`src/plugins`).
 */
export {
  buildReviewerModelPool,
  createAutoReviewPlugin,
  parseReviewSeverity,
  type ReviewerModelAssignment,
  selectRoundRobinReviewerAssignment,
} from './auto-review-plugin.js';
export {
  type CascadeAgentKind,
  type CascadeEvidenceCheckResult,
  type CascadeEvidenceStatus,
  CHIMERA_REVIEW_PROMPT,
  type ChimeraCascadeNeededPayload,
  type ChimeraReviewCompletePayload,
  type ChimeraReviewNeededPayload,
  createChimeraPlugin,
  type ResolvedChimeraConfig,
  type ReviewContextBundle,
  type ReviewDeletedFileReference,
  type ReviewFileEntry,
  type ReviewPriorFindingSummary,
  type ReviewScopeDrift,
  type ReviewScopeFileManifest,
  type ReviewScopeManifest,
  type ReviewSignatureCallers,
  type ReviewSkippedFile,
  type ReviewSkippedFileReason,
  type ReviewUsageMetrics,
  resolveChimeraConfig,
} from './chimera-plugin.js';
export { createCloudConfigSyncPlugin } from './cloud-config-sync-plugin.js';
export { createPromptsPlugin } from './prompts-plugin.js';
export { createChimeraReportSessionResolver } from './report-session-resolver.js';
export {
  type CompletedReviewFileSnapshot,
  emitReviewIfChanged,
  getCompletedReviewSnapshots,
  hydrateCompletedSnapshotsFromReportStore,
  isFileContentAlreadyReviewed,
  recordCompletedReview,
  recordStartedReview,
} from './review-claim-registry.js';
export { runReviewCommand } from './review-command.js';
export {
  type AnnotatedDiffResult,
  annotateUnifiedDiffWithLineNumbers,
  type BuildReviewContextOptions,
  buildReviewContext,
  classifyZeroTokenReviewFastPath,
  computeHybridIncrementalDeltaDiff,
  extractSessionIntentSnippets,
  isIgnoredReviewNoisePath,
  parsePorcelainStatusZ,
  prioritizeReviewCandidates,
  statusUnderPrefix,
  type ZeroTokenReviewFastPathVerdict,
} from './review-context-builder.js';
export { readReviewFile } from './review-file-read.js';
export {
  executeFindingCommand,
  type FindingCommandContext,
  transitionReport,
} from './review-finding-commands.js';
export {
  classifyChimeraReviewSource,
  type FindingsIntegrationResult,
  filterOperatorSuppressedFindings,
  integrateFindings,
} from './review-finding-integration.js';
export {
  extractStructuredFindingsBlock,
  type ParsedReviewReport,
  parseChimeraReviewReport,
  renderChimeraReportMarkdown,
} from './review-finding-parser.js';
export {
  FINDING_STORE_FILE,
  type FindingStore,
  JsonlFindingStore,
  type ListOptions as FindingListOptions,
  resolveFindingStorePath,
  type UpsertContext,
  type UpsertResult,
} from './review-finding-store.js';
export type {
  ChimeraFinding,
  ChimeraFindingLocation,
  ChimeraFindingOrigin,
  ChimeraFindingResolution,
  FindingCategory,
  FindingConfidence,
  FindingEventType,
  FindingLifecycleEvent,
  FindingSeverity,
  FindingSource,
  FindingStatus,
  FindingVerification,
  FindingVerificationStatus,
  ResolutionOutcome,
} from './review-finding-types.js';
export {
  type VerifyFindingsOptions,
  verifyFindingsAgainstDisk,
} from './review-finding-verification.js';
export {
  type ChimeraFollowupBriefingOptions,
  type ChimeraFollowupBriefingResult,
  type ChimeraFollowupOutcomeItem,
  type ChimeraFollowupOutcomeKind,
  createChimeraFollowupExtension,
  extractChimeraFollowupOutcomes,
  extractChimeraReportIdFromPrompt,
  type ReconcileChimeraFollowupOptions,
  type ReconcileChimeraFollowupResult,
  reconcileChimeraFollowupOutcomes,
  resolveChimeraFollowupBriefing,
} from './review-followup-briefing.js';
export {
  buildReviewScopeManifest,
  computeReportScopeDrift,
  persistReviewReport,
  type ReportIntegrationResult,
  type ReportReopenResult,
  type ReportSyncResult,
  syncReportCompletion,
  syncReportReopen,
  updateReviewReportEvidence,
} from './review-report-integration.js';
export {
  JsonlReportStore,
  type ListReportsOptions,
  type PersistReportInput,
  REPORT_STORE_FILE,
  type ReportActor,
  type ReportStore,
  resolveReportStorePath,
} from './review-report-store.js';
export type {
  ReportActorKind,
  ReportEventType,
  ReportLifecycleStatus,
  ReviewReport,
  ReviewReportCounts,
  ReviewReportEvent,
  ReviewReportFile,
} from './review-report-types.js';
export {
  maybeCompactReviewStores,
  type ReviewStoreMaintenanceResult,
} from './review-store-maintenance.js';
export { createSkillsPlugin } from './skills-plugin.js';
export {
  createSpecialistTriggerPlugin,
  type SpecialistNeededPayload,
} from './specialist-trigger-plugin.js';
export {
  DEFAULT_SPECIALIST_TRIGGERS,
  matchSpecialistTriggers,
  type ResolvedSpecialistTriggerConfig,
  resolveSpecialistTriggerConfig,
  type SpecialistTriggerConfig,
  type SpecialistTriggerMatch,
  type SpecialistTriggerRule,
  specialistFireKey,
  specialistTaskText,
} from './specialist-trigger-rules.js';
export { createSyncPlugin } from './sync-plugin.js';
export * from './tribunal/index.js';
