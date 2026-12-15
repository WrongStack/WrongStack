import {
  ICON_SETTINGS,
  THEME_PRESET_IDS,
  THEME_RANDOM_ID,
} from '@wrongstack/contracts/types/config';
import { listContextWindowModes } from '@wrongstack/contracts/types/context-window';
import type { JSONSchema } from '@wrongstack/contracts/types/tool';
import {
  MAX_COUNCIL_CONCURRENCY,
  MAX_COUNCIL_DELIBERATION_ROUNDS,
} from '@wrongstack/core/execution';

export function closed(
  properties: Record<string, JSONSchema>,
  required: string[] = [],
): JSONSchema {
  return { type: 'object', properties, required, additionalProperties: false };
}

const flag: JSONSchema = { type: 'boolean' };
const id: JSONSchema = { type: 'string', minLength: 1, maxLength: 256, pattern: '^\\S+$' };
const choice = (...values: string[]): JSONSchema => ({ type: 'string', enum: values });
const integer = (minimum = 1, maximum = Number.MAX_SAFE_INTEGER): JSONSchema => ({
  type: 'integer',
  minimum,
  maximum,
});
const fraction: JSONSchema = { type: 'number', minimum: 0, maximum: 1 };
const timer = integer(1, 2_147_483_647);
const list = (items: JSONSchema): JSONSchema => ({ type: 'array', items, maxItems: 64 });
const resettable = (schema: JSONSchema): JSONSchema => ({
  anyOf: [schema, { type: 'null' }],
  description: 'Pass null to remove this override.',
});
const model = { provider: id, model: id };
const modelEntry: JSONSchema = { anyOf: [id, closed(model, ['model'])] };
const voter: JSONSchema = {
  anyOf: [
    id,
    closed(
      {
        ...model,
        persona: { type: 'string', pattern: '\\S', maxLength: 256 },
        weight: { type: 'number', minimum: 0 },
        veto: flag,
      },
      ['model'],
    ),
  ],
};
const review = {
  enabled: flag,
  provider: resettable(id),
  model: resettable(id),
  fallbackProfile: resettable(id),
  cascadeOn: choice('off', 'critical', 'high'),
  maxCascadeDepth: integer(0),
};

// Only these domains and properties can cross the chat boundary. The prefix is
// host-owned; callers never supply a storage path, plugin name or arbitrary map.
interface Domain {
  prefix: string[];
  description: string;
  fields: Record<string, JSONSchema>;
}
export const domains: Record<string, Domain> = {
  brain: {
    prefix: ['brain'],
    description: 'Brain decisions, model pool, council voting, caching and ledger.',
    fields: {
      mode: choice('headless', 'interactive'),
      maxAutoRisk: choice('off', 'low', 'medium', 'high', 'all'),
      humanTimeoutMs: integer(0, 2_147_483_647),
      decisionTimeoutMs: timer,
      models: list(modelEntry),
      strategy: choice('fallback', 'round-robin'),
      terminalPolicy: choice('conservative', 'deny-all', 'continue-on-recommended'),
      decisionLogMaxEntries: integer(),
      council: closed({
        enabled: flag,
        minRisk: choice('medium', 'high', 'critical'),
        voters: list(voter),
        quorum: fraction,
        approval: fraction,
        judge: resettable(modelEntry),
        distinctness: choice('none', 'model', 'provider'),
        perCallTimeoutMs: timer,
        maxConcurrency: integer(1, MAX_COUNCIL_CONCURRENCY),
        deliberationRounds: integer(1, MAX_COUNCIL_DELIBERATION_ROUNDS),
        voterMaxTokens: integer(),
        judgeMaxTokens: integer(),
      }),
      cache: closed({ enabled: flag, ttlMs: timer, maxEntries: integer() }),
      ledger: closed({
        enabled: flag,
        maxMemoryEntries: integer(),
        interventionRetryWindowMs: timer,
        autoDenyAfterFailures: integer(0),
      }),
      llm: closed({
        maxTokens: integer(),
        rejectUncertain: flag,
        minConfidence: fraction,
        denyIsTerminal: choice('never', 'when-decided', 'always'),
      }),
      heuristics: closed({
        lowRiskAutoAnswer: flag,
        blockedResolved: flag,
        deadlockSkip: flag,
        retryExhausted: flag,
        continuePing: flag,
      }),
    },
  },
  chimera: {
    prefix: ['extensions', 'wstack-chimera'],
    description: 'Post-session Chimera review. Explicit fallback models precede the named profile.',
    fields: {
      ...review,
      maxFiles: integer(),
      autoFix: choice('off', 'ask', 'auto'),
      fallbackModels: list(id),
    },
  },
  autoReview: {
    prefix: ['extensions', 'wstack-auto-review'],
    description: 'Mid-session auto-review batches and cascade.',
    fields: {
      ...review,
      modelSelection: choice('round-robin', 'random'),
      debounceMs: integer(0, 2_147_483_647),
      maxFilesPerBatch: integer(),
      maxConcurrentReviews: integer(),
    },
  },
  refiner: {
    prefix: ['autonomy'],
    description:
      'Goal refinement routing. A named profile takes precedence over the explicit model.',
    fields: {
      refinerProvider: resettable(id),
      refinerModel: resettable(id),
      refinerFallbackProfile: resettable(id),
    },
  },
  routing: {
    prefix: [],
    description: 'Fallback timing, stickiness and last-resort candidates.',
    fields: {
      fallbackStickiness: closed({
        primaryProbeInterval: integer(0),
        stickyFallbackTurns: integer(0),
      }),
      fallbackMaxLastResortCandidates: integer(0),
      fallbackGateSeconds: integer(0, 60),
    },
  },
  fleet: {
    prefix: ['fleet'],
    description: 'Fleet lifetime budgets and idle worker lifecycle.',
    fields: {
      budget: closed({
        maxSpawns: integer(),
        maxTokens: integer(),
        maxCostUsd: { type: 'number', minimum: 0 },
      }),
      lifecycle: closed({ idleTimeoutMs: timer, retireOnTaskComplete: flag }),
    },
  },
  context: {
    prefix: ['context'],
    description: 'Context window and compaction. Thresholds must satisfy warn < soft < hard.',
    fields: {
      mode: choice(...listContextWindowModes().map(({ id }) => id)),
      warnThreshold: fraction,
      softThreshold: fraction,
      hardThreshold: fraction,
      targetLoad: fraction,
      autoCompact: flag,
      priceCliff: flag,
      effectiveMaxContext: integer(),
      preserveK: integer(),
      eliseThreshold: integer(),
      keepTokens: integer(),
      strategy: choice('hybrid', 'intelligent', 'selective'),
      llmSelector: flag,
    },
  },
  sage: {
    prefix: ['Sage'],
    description: 'SAGE memory injection and retrieval scoring.',
    fields: {
      enabled: flag,
      inject: closed({
        turnContext: flag,
        toolResults: flag,
        taskAware: flag,
        maxHintsPerTool: integer(),
        maxCharsPerTool: integer(),
        maxTurnMemories: integer(),
        maxCharsPerTurn: integer(),
        minScore: fraction,
        minImportance: fraction,
        repeatCooldownMs: integer(0),
      }),
      vector: closed({ enabled: flag, weight: fraction }),
    },
  },
  preferences: {
    prefix: [],
    description: 'Theme and icon preferences.',
    fields: {
      icons: choice(...ICON_SETTINGS),
      themePreset: choice(...THEME_PRESET_IDS, THEME_RANDOM_ID),
    },
  },
  runtime: {
    prefix: [],
    description: 'Concurrency, session and skill loading settings.',
    fields: {
      maxConcurrent: integer(),
      session: closed({ branchFoldMaxTokens: integer() }),
      skills: closed({
        mode: choice('eager', 'progressive'),
        eagerMaxChars: integer(),
        localSuggest: flag,
      }),
    },
  },
};

export const domainSchema = choice(...Object.keys(domains));
export const changesSchema = closed(
  Object.fromEntries(
    Object.entries(domains).map(([name, domain]) => [
      name,
      { ...closed(domain.fields), description: domain.description },
    ]),
  ),
);
