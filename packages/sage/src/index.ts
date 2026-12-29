export { verifyMemoryAnchors } from './anchors/verify.js';
export {
  createMemoryCuratorLlmCall,
  type MemoryCuratorLlmDeps,
} from './consolidation/curator-llm.js';
export {
  formatSageDoctorReport,
  parseDoctorFixArg,
  suggestedDoctorFixes,
} from './doctor-format.js';
export {
  DEFAULT_GLOSSARY_ENTRY_CHARS,
  DEFAULT_MAX_GLOSSARY_ENTRIES,
  DOMAIN_TERM_LOOKUP_TAG,
  DOMAIN_TERMS_FILENAME,
  type DomainTermGitExec,
  type ExtractedTerm,
  type ExtractFromCommitsOptions,
  type ExtractFromConversationOptions,
  normalizeTerm,
  type PersistOptions,
  type PersistOutcome,
  type PersistReport,
  type PersistViaAndMirrorOptions,
  type PersistViaAndMirrorReport,
  SageDomainTermExtractor,
} from './domain-term-extractor.js';
export {
  HashingEmbeddingProvider,
  type HashingEmbeddingProviderOptions,
} from './embeddings/hashing.js';
export type { EmbeddingProvider } from './embeddings/provider.js';
export { cosineSimilarity } from './embeddings/provider.js';
export {
  _resetAutoHygieneThrottleForTesting,
  AUTO_HYGIENE_INTERVAL_MS,
  type SageHostWiringDeps,
  sageHygieneOptionsFromConfig,
  setupSage,
} from './host-wiring.js';
export {
  AutoSageMemoryPort,
  createSageMemoryPortForService,
  createWrongMemoryHqSyncConnection,
  resolveSageServiceMode,
  SageBackendNotSelectedError,
  type SageHqSyncConnection,
  type SageMemoryPortForServiceOptions,
  type SageServiceMode,
  type SageServiceSelection,
} from './memory-backend.js';
export * from './memory-doctor-types.js';
export {
  createProjectSageMemoryPort,
  createSqliteMemoryPort,
  getSageRetrieval,
  getSageService,
  getSageSurface,
  LegacyMemoryPortAdapter,
  ProjectSageMemoryPort,
  type ProjectSageMemoryPortOptions,
  SAGE_RETRIEVAL_CAPABILITY,
  SAGE_SERVICE_CAPABILITY,
  SAGE_SURFACE_CAPABILITY,
  type SageRetrievalCapability,
  SqliteMemoryPort,
} from './memory-port.js';
export {
  clearSageServiceBackends,
  recordSageServiceBackend,
  SageServedByWrongMemoryError,
  type SageServiceBackend,
  type SageServiceBackendRecord,
  sageServiceBackendFor,
} from './memory-service-registry.js';
export {
  createSageContextMonitorMiddleware,
  type SageContextMonitorOptions,
} from './middleware/context-monitor.js';
export {
  createSageDomainTermExtractorMiddleware,
  type SageDomainTermExtractorMiddlewareOptions,
} from './middleware/domain-term-extractor-middleware.js';
export {
  type ContextMemorySnapshot,
  InjectionTracker,
  type InjectionTrackerOptions,
} from './middleware/injection-tracker.js';
export {
  MemoryInjectorAgent,
  type MemoryInjectorMeasurement,
  type MemoryInjectorPlan,
  type MemoryInjectorPlanInput,
} from './middleware/memory-injector-agent.js';
export {
  createSageOutcomeCaptureMiddleware,
  type SageOutcomeCaptureOptions,
} from './middleware/outcome-capture.js';
export {
  createSagePathRemapMiddleware,
  type SagePathRemapOptions,
} from './middleware/path-remap.js';
export {
  type SubscribeSessionEndCommitExtractorOptions,
  subscribeSessionEndCommitExtractor,
} from './middleware/session-end-commit-extractor.js';
// Canonical defaults for the SAGE memory injector gates. These are the
// authoritative values: any consumer (TUI, CLI, WebUI) that needs to render
// a fallback proof should import from here so drift between the wrapper and
// the runtime emitter is impossible.
export {
  createSageToolCallMiddleware,
  DEFAULT_MIN_IMPORTANCE,
  DEFAULT_MIN_SCORE,
  type MemoryToolTrigger,
  MIN_RELATION_STRENGTH,
  type SageRetrieverLike,
  type SageToolCallMiddlewareOptions,
} from './middleware/tool-call-memory.js';
export {
  createSageTurnMiddleware,
  overlapCoefficient,
  type SageTurnMiddlewareOptions,
} from './middleware/turn-memory.js';
export {
  ancestorPaths,
  DEFAULT_SAGE_DIR,
  normalizeProjectPath,
  normalizeSlashes,
  resolveSagePaths,
} from './paths.js';
export {
  isSageProjectServerAvailable,
  SageProjectServerConnection,
  type SageProjectServerConnectionOptions,
  type SageProjectServerConnectionState,
  SageProjectServerNotRunningError,
} from './project-server-client.js';
export {
  resolveProjectSageStorageRoot,
  sageProjectServerEndpoint,
  sageProjectServerKey,
  sageProjectServerLogPath,
  sageProjectServerMetadataPath,
} from './project-server-endpoint.js';
export {
  type FormatMemoryHintsOptions,
  type FormattedMemoryHints,
  formatMemoryHints,
  formatMemoryHintsDetailed,
} from './retrieval/format.js';
export { hybridRerankMemories } from './retrieval/hybrid-rerank.js';
export {
  type MemoryQueryRelevance,
  memoryQueryRelevance,
  memoryStructuralRelevance,
} from './retrieval/relevance.js';
export { memoryReviewReason } from './retrieval/review-freshness.js';
export {
  type MemoryEvidenceSnapshot,
  snapshotMemoryEvidence,
} from './retrieval/source-evidence.js';
export {
  createSystemOneRecallFilter,
  type SystemOneRecallFilter,
  type SystemOneRecallFilterOptions,
} from './retrieval/system-one-recall.js';
export {
  checkInjectionValidity,
  type ValidityCheckOptions,
  type ValidityReview,
} from './retrieval/validity-checks.js';
export {
  augmentLexicalWithVectorRecall,
  type VectorAugmentHit,
  type VectorAugmentOptions,
  type VectorRecallProvider,
} from './retrieval/vector-augment.js';
export { isSageVisibleForSearch } from './retrieval/visibility.js';
export type {
  SageServiceLike,
  SageSurface,
  SearchHit,
  SearchMatchReason,
  SearchOptions,
  SearchQuery,
  SearchRanking,
  SearchResult,
  SearchSuggestionMode,
} from './service-contract.js';
export { InvalidSearchCursorError } from './service-contract.js';
export { isSageService } from './service-guard.js';
export {
  filterProposalsAgainstPendingTargets,
  type PendingCandidateTarget,
} from './shared/candidate-dedupe.js';
export {
  fileTriageProposals,
  type ProposalFileResult,
} from './shared/file-proposals.js';
export { normalizeValidity } from './shared/memory-validity.js';
export {
  filterModelVisibleSage,
  isModelVisibleSage,
} from './shared/model-visibility.js';
export {
  memoryNeedsPathRemap,
  memoryNeedsSymbolRemap,
  normalizeRelPath,
  parseRenameCommand,
  readIdentifierAt,
  remapAnchors,
  remapSymbolAnchors,
  toProjectRelative,
} from './shared/path-remap.js';
export { isSqliteAvailable, SqliteSageStore } from './sqlite-store.js';
export { normalizeTextKey, tokenize } from './store-helpers.js';
export { emitMemoryAccess, withSearchAccess } from './tools/memory-access.js';
export { createSageTools } from './tools/memory-tools.js';
export {
  type AutoApplyAction,
  computeValueScore,
  computeValueScores,
  type DispatchResult,
  detectMerges,
  dispatchAction,
  dispatchBatch,
  evaluateBatch,
  evaluateMemory,
  type LlmEvaluation,
  type LlmEvaluatorOptions,
  type LlmTriageResult,
  type MemoryCluster,
  type MemoryFieldUpdate,
  type MergeAction,
  type MergeCandidate,
  type MergeDetectionResult,
  type MergePairResult,
  type MergeVerdict,
  type OverlapProposal,
  type PreFilterResult,
  type PreFilterVerdict,
  preFilter,
  preFilterBatch,
  type TriageAction,
  type TriageProposal,
  type ValueBand,
  type ValueScoreBreakdown,
} from './triage/index.js';
export type { LlmCallFn } from './triage/llm-evaluator.js';
export {
  formatTriageReport,
  type RunTriageOptions,
  runTriage,
  type TriageReport,
} from './triage/orchestrator.js';
export {
  createSystemOneTriage,
  type MemoryValueProbe,
  probeMemoryValue,
  type SystemOneRating,
  type SystemOneTriage,
  type SystemOneTriageOptions,
} from './triage/system-one.js';
export type { UpdateSageInput } from './types.js';
export * from './types.js';
export {
  findWrongMemoryBinary,
  readWrongMemoryInstallManifest,
  type WrongMemoryBinary,
  type WrongMemoryBinaryKind,
  type WrongMemoryBinarySource,
  wrongMemoryExecutableName,
  wrongMemoryInstallDir,
} from './wrongmemory-binaries.js';
export {
  handOffSageToWrongMemory,
  type LocalSageOwner,
  type SageHandoffReport,
} from './wrongmemory-handoff.js';
export {
  prepareWrongMemoryMcpBridge,
  WRONGMEMORY_MCP_GRANT_LABEL,
  type WrongMemoryMcpLaunch,
  wrongMemoryCliPath,
} from './wrongmemory-mcp-bridge.js';
export {
  assertStoreNotOwnedByWrongMemory,
  readWrongMemoryAdoptionMarker,
  recoverOfflineSageStore,
  SageStoreOwnedByWrongMemoryError,
  WRONGMEMORY_ADOPTION_MARKER_FILE,
  WRONGMEMORY_OWNER_LOCK_FILE,
  type WrongMemoryAdoptionMarker,
  wrongMemoryOwnsStore,
} from './wrongmemory-owner-guard.js';
export {
  probeWrongMemoryProject,
  resolveWrongMemoryProject,
  WRONGMEMORY_BACKEND,
  type WrongMemoryClientLike,
  WrongMemoryNotImplementedError,
  WrongMemoryPort,
  type WrongMemoryPortOptions,
  WrongMemoryProjectNotRegisteredError,
  WrongMemoryUnavailableError,
} from './wrongmemory-port.js';
export {
  probeWrongMemoryService,
  releaseWrongMemoryProject,
  type WrongMemoryPanelHealth,
  type WrongMemoryProjectInfo,
  type WrongMemoryServiceProbe,
  wrongMemoryPanelHealth,
  wrongMemoryServiceActionRefusal,
} from './wrongmemory-service.js';
