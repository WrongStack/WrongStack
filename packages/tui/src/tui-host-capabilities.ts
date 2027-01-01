import type {
  MemoryPort,
  Provider,
  ReasoningRequest,
  TokenCounter,
} from '@wrongstack/contracts/types';
import type { Agent } from '@wrongstack/core/agent';
import type { SlashCommandRegistry } from '@wrongstack/core/registry';
import type { VisionAdapters } from '@wrongstack/runtime/vision';
import type { Action, Settings } from './app-reducer.js';
import type { SendMode } from './components/send-mode-model.js';

interface PickableProviderCapability {
  id: string;
  family?: string | undefined;
  models: string[];
}

export interface PromptRefinementCapabilities {
  agent: Agent;
  memoryStore?: MemoryPort | undefined;
  getEnhancerReasoning?:
    | ((
        providerId?: string,
        modelId?: string,
      ) => ReasoningRequest | undefined | Promise<ReasoningRequest | undefined>)
    | undefined;
  buildEnhancerProvider?:
    | ((providerId: string, modelId: string) => Promise<Provider | undefined>)
    | undefined;
  getEnhanceFallbackRef?: (() => string | undefined) | undefined;
  getConfiguredRefinerRef?: (() => string | undefined) | undefined;
  getPickableProviders?: (() => Promise<PickableProviderCapability[]>) | undefined;
  /** Live TUI settings; the refiner reads the retry-window override from it. */
  getSettings?: (() => Settings) | undefined;
}

export interface RunBlocksCapabilities {
  agent: Agent;
  tokenCounter?: TokenCounter | undefined;
  supportsVision?: (() => boolean | Promise<boolean>) | undefined;
  // Optional to match consumption: the only use site feeds it to
  // routeImagesForModel's `adapters?: VisionAdapters | undefined`, which
  // resolves absent adapters to an empty list (runtime/vision resolveAdapters).
  visionAdapters?: VisionAdapters | undefined;
  onSDDOutput?: ((output: string) => Promise<string[]>) | undefined;
  onSuggestionsParsed?: ((finalText: string) => void) | undefined;
  /** Suppresses next-step extraction and prediction for a self-managed loop. */
  shouldSuppressNextSteps?: (() => boolean) | undefined;
  predictNext?:
    | ((input: { userRequest: string; assistantSummary: string }) => Promise<string[]>)
    | undefined;
  /** Observes a completed foreground run after its result has been rendered. */
  onRunFinished?: ((status: 'done' | 'aborted' | 'failed' | 'max_iterations') => void) | undefined;
  /**
   * A user-originated run is starting (typed input, queue drain, steer). The
   * auto-wake chain cap resets on it. Not called for auto-wake turns.
   */
  onUserRun?: (() => void) | undefined;
  /**
   * The controller went idle with an empty queue after a run — the auto-wake
   * post-run check (a background result that landed during the last
   * iteration).
   */
  onIdleAfterRun?: (() => void) | undefined;
}

/** Where a `runBlocks` invocation came from. Default `user`. */
export type RunBlocksOrigin = 'user' | 'continuation' | 'auto_wake';

export interface RunBlocksOptions {
  origin?: RunBlocksOrigin | undefined;
}

type ClearAction = Extract<
  Action,
  | { type: 'clearHistory' }
  | { type: 'resetContextChip' }
  | { type: 'streamReset' }
  | { type: 'toolStreamClear' }
>;

export interface SubmitCapabilities extends PromptRefinementCapabilities {
  slashRegistry: SlashCommandRegistry;
  tokenCounter?: TokenCounter | undefined;
  saveSettings?: ((settings: Settings) => string | null | Promise<string | null>) | undefined;
  getYolo?: (() => boolean) | undefined;
  getAutonomy?: (() => 'off' | 'suggest' | 'auto' | 'eternal' | 'eternal-parallel') | undefined;
  getEternalEngine?: (() => unknown) | undefined;
  getParallelEngine?: (() => unknown) | undefined;
  getModeLabel?: (() => string) | undefined;
  getToolsItems?: (() => Array<{ enabled: boolean }>) | undefined;
  onExit(code: number): void;
  clearTerminal?: (() => void) | undefined;
  onClearHistory?: ((dispatch: (action: ClearAction) => void) => void) | undefined;
  getSuggestions?: (() => string[]) | undefined;
  getSDDContext?: (() => Promise<string | null>) | undefined;
  switchAutonomy?:
    | ((mode: 'off' | 'suggest' | 'auto' | 'eternal' | 'eternal-parallel') => string | null)
    | undefined;
  /**
   * When set, a plain message submitted while the agent is busy is delivered
   * this way and the mid-run send-mode picker never opens, whatever
   * `midRunSendPicker` says. An Agora launch pins `btw`; undefined keeps the
   * picker.
   */
  midRunSendMode?: SendMode | undefined;
}

export interface SettingsCapabilities {
  getSettings?: (() => Settings) | undefined;
  saveSettings?: ((settings: Settings) => string | null | Promise<string | null>) | undefined;
}
