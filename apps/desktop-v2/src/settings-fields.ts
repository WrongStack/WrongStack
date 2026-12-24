import {
  STREAM_WATCHDOG_DEFAULTS,
  STREAM_WATCHDOG_MAX_SECONDS,
} from '@wrongstack/contracts/types/config/runtime';

export interface SettingField {
  key: string;
  label: string;
  description: string;
  /** `secret` is write-only: the engine never reports it back, so it starts empty. */
  kind: 'toggle' | 'number' | 'select' | 'lines' | 'text' | 'secret';
  options?: readonly string[];
  unit?: string;
  /** Stored value per displayed unit: a millisecond setting shown in seconds has 1000. */
  scale?: number;
  min?: number;
  max?: number;
  /** Words for a select's options, before the shared labels. */
  optionLabels?: Readonly<Record<string, string>>;
  /** A select whose options are numbers stored as numbers. */
  numeric?: boolean;
  /** For a setting that may stay unset: what unset means. Such a number may be left empty. */
  unsetNote?: string;
  placeholder?: string;
  /** An HTML pattern a text value must match before the form saves. */
  pattern?: string;
  /** A text value that may not be left empty. */
  required?: boolean;
  /** Shown only while this boolean setting is on (Telegram fields need a bot token). */
  when?: string;
}
export const settingsSections = [
  {
    id: 'execution',
    title: 'Execution & permissions',
    description: 'Set limits for new work and decide when the assistant must check with you.',
    fields: [
      {
        key: 'autonomy',
        label: 'Continuation mode',
        description: 'After a step, should the assistant stop, suggest what’s next or keep going?',
        kind: 'select',
        options: ['off', 'suggest', 'auto', 'eternal', 'eternal-parallel'],
      },
      {
        key: 'maxIterations',
        label: 'Iteration budget',
        description:
          'Set a step limit for each new run. Zero means unlimited. Work in progress keeps its current limit.',
        kind: 'number',
        min: 0,
      },
      {
        key: 'autoProceedMaxIterations',
        label: 'Automatic steps before a check-in',
        description:
          'How many times can work continue before you decide again? Zero means unlimited.',
        kind: 'number',
        min: 0,
      },
      {
        key: 'autonomyDelayMs',
        label: 'Continuation delay',
        description: 'Give yourself a moment between automatic steps.',
        kind: 'number',
        min: 0,
        unit: 'seconds',
        scale: 1000,
      },
      {
        key: 'breakerEnabled',
        label: 'Circuit breaker',
        description: 'Stop work if a tool keeps failing or repeating the same action.',
        kind: 'toggle',
      },
      {
        key: 'breakerAutoKillResetMs',
        label: 'Breaker reset delay',
        description: 'Wait this long before resetting the circuit breaker after a stop.',
        kind: 'number',
        min: 0,
        unit: 'seconds',
        scale: 1000,
      },
      {
        key: 'nextStepsMode',
        label: 'Require next steps',
        description:
          'Require the assistant to suggest a next step or mark the work complete. Automatic work still pauses at your continuation limit.',
        kind: 'select',
        options: ['optional', 'required'],
        optionLabels: { optional: 'Optional', required: 'Required' },
      },
      {
        key: 'fsAccess',
        label: 'Filesystem access',
        description:
          'Starting next session, file tools can work inside this project only or access any path.',
        kind: 'select',
        options: ['unrestricted', 'project'],
        optionLabels: {
          unrestricted: 'Unrestricted — any path',
          project: 'Project — confined to the project root',
        },
      },
    ],
  },
  {
    id: 'context',
    title: 'Context & reasoning',
    description: 'Choose what carries forward in a chat and how hard the model works on a reply.',
    fields: [
      {
        key: 'contextMode',
        label: 'Context profile',
        description:
          'Try Balanced for daily tasks, Frugal for shorter exchanges or Deep for a detailed review.',
        kind: 'select',
        options: ['balanced', 'frugal', 'deep'],
      },
      {
        key: 'contextStrategy',
        label: 'Context strategy',
        description:
          'Choose how the assistant picks and shortens earlier messages for the next reply.',
        kind: 'select',
        options: ['hybrid', 'intelligent', 'selective'],
      },
      {
        key: 'contextAutoCompact',
        label: 'Summarize older messages',
        description: 'Summarize earlier messages to make room when a long conversation fills up.',
        kind: 'toggle',
      },
      {
        key: 'tokenSavingTier',
        label: 'Token saving',
        description:
          'Stronger savings send less detail to the model. Tokens are the units used to measure that text.',
        kind: 'select',
        options: ['auto', 'off', 'minimal', 'light', 'medium', 'aggressive'],
      },
      {
        key: 'reasoningMode',
        label: 'Model reasoning',
        description:
          'Use the provider’s default or ask the model to turn reasoning on or off, where supported.',
        kind: 'select',
        options: ['auto', 'on', 'off'],
      },
      {
        key: 'reasoningEffort',
        label: 'Reasoning effort',
        description:
          'Ask a supported model to spend more or less effort on a problem. More effort can take longer.',
        kind: 'select',
        options: ['auto', 'none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'],
      },
      {
        key: 'reasoningPreserve',
        label: 'Preserve reasoning',
        description: 'Carry reasoning from earlier replies forward when the model supports it.',
        kind: 'toggle',
      },
      {
        key: 'systemPromptVariant',
        label: 'Agent identity',
        description:
          'Choose coding guidance (Compact, Default or Full), general help (Scout) or brief instructions (Quick).',
        kind: 'select',
        options: ['lite', 'default', 'pro', 'scout', 'quick'],
      },
      {
        key: 'includeGlobalAgents',
        label: 'Global AGENTS.md',
        description: 'Start new runs with your shared rules from ~/.wrongstack/AGENTS.md.',
        kind: 'toggle',
      },
      {
        key: 'includeProjectAgents',
        label: 'Project AGENTS.md',
        description:
          'Start new runs with the rules in the AGENTS.md file at the top of this project.',
        kind: 'toggle',
      },
    ],
  },
  {
    id: 'capabilities',
    title: 'Capabilities',
    description: 'Choose the tools, notes and guides your assistant can use on new tasks.',
    fields: [
      {
        key: 'featureMemory',
        label: 'Project memory',
        description: 'Let SAGE save and recall project decisions so you don’t have to repeat them.',
        kind: 'toggle',
      },
      {
        key: 'featureSkills',
        label: 'Skills',
        description: 'Let the assistant follow installed step-by-step guides for recurring tasks.',
        kind: 'toggle',
      },
      {
        key: 'featureMcp',
        label: 'MCP connections',
        description: 'Make tools from enabled external servers available to the assistant.',
        kind: 'toggle',
      },
      {
        key: 'featurePlugins',
        label: 'Plugins',
        description: 'Load the extensions you’ve set up for WrongStack.',
        kind: 'toggle',
      },
      {
        key: 'featureToolCoach',
        label: 'Tool coach',
        description: 'Give the assistant tips on which tool to use and how to use it.',
        kind: 'toggle',
      },
      {
        key: 'featureModelsRegistry',
        label: 'Model registry',
        description: 'Look up what each model can do and when it’s available.',
        kind: 'toggle',
      },
      {
        key: 'indexOnStart',
        label: 'Index code at startup',
        description: 'Build a searchable map of the code when the project starts.',
        kind: 'toggle',
      },
      {
        key: 'readSymbols',
        label: 'Read symbols',
        description:
          'Include a list of indexed names, such as functions, when the assistant reads a file.',
        kind: 'toggle',
      },
      {
        key: 'showSageMemoryInject',
        label: 'Show notes from SAGE',
        description: 'See which saved project notes SAGE adds to tool results.',
        kind: 'toggle',
      },
      {
        key: 'sageMemoryInjectThreshold',
        label: 'Minimum match for SAGE notes',
        description:
          'A higher score means a note must match the task more closely before SAGE includes it.',
        kind: 'select',
        numeric: true,
        options: ['0.72', '0.75', '0.85', '0.90', '0.95'],
        optionLabels: {
          '0.72': '0.72 (relaxed)',
          '0.85': '0.85 (default)',
          '0.95': '0.95 (strict)',
        },
      },
    ],
  },
  {
    id: 'routing',
    title: 'Agents & fallbacks',
    description: 'Set team size and decide what happens if a model stops replying.',
    fields: [
      {
        key: 'maxConcurrent',
        label: 'Concurrent agents',
        description: 'Limit how many assistants can work at the same time.',
        kind: 'number',
        min: 1,
      },
      {
        key: 'fallbackAuto',
        label: 'Automatic model fallback',
        description:
          'Try your backup models in order if the first model or service is unavailable.',
        kind: 'toggle',
      },
      {
        key: 'favoriteModelsOnly',
        label: 'Favorites only',
        description: 'Use only favorites when WrongStack builds a backup list automatically.',
        kind: 'toggle',
      },
      {
        key: 'streamTimeouts.hangTimeoutMs',
        label: 'Pause during a reply',
        description:
          'If a reply stalls this long, retry it. Allow more time for slower models. Enter 0 to turn this check off.',
        kind: 'number',
        unit: 'seconds',
        scale: 1000,
        max: STREAM_WATCHDOG_MAX_SECONDS,
        unsetNote: `Default: ${STREAM_WATCHDOG_DEFAULTS.hangTimeoutMs / 1000} s (${STREAM_WATCHDOG_DEFAULTS.slowBackendHangTimeoutMs / 1000} s for Codex, MiniMax and Z.AI)`,
      },
      {
        key: 'streamTimeouts.headersTimeoutMs',
        label: 'Wait for the first response',
        description:
          'How long to wait for the first sign of a reply. Enter 0 to turn this check off.',
        kind: 'number',
        unit: 'seconds',
        scale: 1000,
        max: STREAM_WATCHDOG_MAX_SECONDS,
        unsetNote: `Default: ${STREAM_WATCHDOG_DEFAULTS.headersTimeoutMs / 1000} s (${STREAM_WATCHDOG_DEFAULTS.slowBackendHeadersTimeoutMs / 1000} s for Codex, MiniMax and Z.AI)`,
      },
      {
        key: 'cacheTtl',
        label: 'Prompt cache lifetime',
        description:
          'Ask the provider to keep reusable parts of a prompt for this long, if supported.',
        kind: 'select',
        options: ['default', '5m', '1h'],
      },
    ],
  },
  {
    id: 'notifications',
    title: 'HQ, proxy & Telegram',
    description:
      'Choose what to share with HQ and how requests reach your AI service. Connect a Telegram bot to see notification options.',
    fields: [
      {
        key: 'wrongProxyEnabled',
        label: 'Route provider requests through WrongProxy',
        description:
          'From the next request, route AI traffic through the local proxy (default http://localhost:3444/proxy/<host><path>). The openai-codex provider still connects directly to ChatGPT.',
        kind: 'toggle',
      },
      {
        key: 'wrongProxyUrl',
        label: 'Proxy URL',
        description:
          'Enter the local proxy address. If /api/health stops responding, requests bypass the proxy until it answers again.',
        kind: 'text',
        placeholder: 'http://localhost:3444',
      },
      {
        key: 'hqEnabled',
        label: 'HQ publishing',
        description: 'Share sessions from this app with WrongStack HQ.',
        kind: 'toggle',
      },
      {
        key: 'hqUrl',
        label: 'HQ URL',
        description: 'Leave this blank to look for HQ on this computer.',
        kind: 'text',
        placeholder: 'http://host:3499',
      },
      {
        key: 'hqToken',
        label: 'HQ client token',
        description: 'Enter the client token from HQ. Leave blank to keep your saved token.',
        kind: 'secret',
        placeholder: 'Type a new token',
        unsetNote: 'A saved token is never shown here.',
      },
      {
        key: 'hqRawContent',
        label: 'Share unredacted previews with HQ',
        description:
          'Send previews without hiding sensitive details. Check for confidential information before turning this on.',
        kind: 'toggle',
      },
      {
        key: 'tgSessionEnd',
        label: 'Telegram: session end',
        description: 'Get a wrap-up on Telegram when a session ends.',
        kind: 'toggle',
        when: 'tgConfigured',
      },
      {
        key: 'tgDelegate',
        label: 'Telegram: delegate finished',
        description: 'Get a message when a delegated task finishes.',
        kind: 'toggle',
        when: 'tgConfigured',
      },
      {
        key: 'tgLongToolMs',
        label: 'Telegram: long-running tools',
        description: 'Get a heads-up if a tool runs longer than this. Enter 0 to turn alerts off.',
        kind: 'number',
        unit: 'seconds',
        scale: 1000,
        when: 'tgConfigured',
      },
      {
        key: 'tgPollIntervalSec',
        label: 'Telegram polling interval',
        description:
          'Check Telegram this often. A shorter wait means faster updates and more requests.',
        kind: 'number',
        unit: 'seconds',
        min: 1,
        max: 60,
        when: 'tgConfigured',
      },
      {
        key: 'tgChatId',
        label: 'Telegram notification chat',
        description:
          'Use a positive ID for your private chat. Group IDs are negative and require allowGroupChats. Leave blank to clear the destination.',
        kind: 'text',
        pattern: '-?[1-9][0-9]*',
        placeholder: 'Chat ID',
        when: 'tgConfigured',
      },
    ],
  },
  {
    id: 'terminal-display',
    title: 'Terminal display',
    description:
      'How the WrongStack terminal UI shows work in progress. These profile settings do not change the desktop app’s own view.',
    fields: [
      {
        key: 'titleAnimation',
        label: 'CLI title animation',
        description: 'Animate the terminal title so you can spot work in progress.',
        kind: 'toggle',
      },
      {
        key: 'showAgentSwarmPanel',
        label: 'CLI agent swarm panel',
        description:
          'Put the assistant list and task queue below your work, beside it or out of sight.',
        kind: 'select',
        options: ['bottom', 'sidebar', 'off'],
        optionLabels: { bottom: 'Bottom panel', sidebar: 'Sidebar', off: 'Off' },
      },
      {
        key: 'confirmExit',
        label: 'CLI exit confirmation',
        description: 'Press Ctrl+C once to stop work and again to exit the terminal.',
        kind: 'toggle',
      },
      {
        key: 'statuslineMode',
        label: 'Status line detail',
        description: 'Keep the status line brief, show more detail or remove color.',
        kind: 'select',
        options: ['minimum', 'detailed', 'no-color'],
        optionLabels: { minimum: 'Minimum', detailed: 'Detailed', 'no-color': 'No color' },
      },
      {
        key: 'thinkingWord',
        label: 'Thinking word',
        description:
          'Try “Checking” or “Balancing” while work is in progress. Use up to 16 letters, numbers, underscores or hyphens.',
        kind: 'text',
        pattern: '[\\p{L}\\p{N}_\\-]{1,16}',
        required: true,
      },
      {
        key: 'animationStyle',
        label: 'Animation style',
        description: 'Choose how the busy indicator moves. Pick Static for no movement.',
        kind: 'select',
        options: ['rainbow', 'wave', 'pulse', 'dots', 'breathe', 'static', 'cycle'],
      },
      {
        key: 'showModelReasoning',
        label: 'Show model reasoning',
        description: 'Include the model’s reasoning in the terminal and WebUI chat history.',
        kind: 'toggle',
      },
      {
        key: 'preRefineSeconds',
        label: 'Pre-refine countdown',
        description:
          'Give yourself time before the assistant rewrites your request. Enter 0 to start immediately.',
        kind: 'number',
        unit: 'seconds',
        min: 0,
      },
      {
        key: 'multiDiffSummaryThreshold',
        label: 'Multi-diff summary',
        description:
          'Show totals for changed files and lines added or removed once this many files change. Enter 0 to hide the summary.',
        kind: 'number',
        unit: 'files',
        min: 0,
      },
    ],
  },
  {
    id: 'logging',
    title: 'Logs & diagnostics',
    description:
      'Keep a record of what happened, from everyday activity to errors that need attention.',
    fields: [
      {
        key: 'logLevel',
        label: 'Log detail',
        description:
          'Choose which events to record. For example, Warn keeps warnings and errors but skips routine updates.',
        kind: 'select',
        options: ['debug', 'info', 'warn', 'error'],
      },
      {
        key: 'auditLevel',
        label: 'Audit detail',
        description:
          'Choose how much evidence to keep about tool use and decisions for later review.',
        kind: 'select',
        options: ['minimal', 'standard', 'full'],
      },
      {
        key: 'debugStream',
        label: 'Stream diagnostics',
        description:
          'Record extra provider streaming diagnostics to investigate replies that stall or cut off.',
        kind: 'toggle',
      },
    ],
  },
] as const satisfies readonly {
  id: string;
  title: string;
  description: string;
  fields: readonly SettingField[];
}[];
export function changedSettings(
  base: Record<string, unknown>,
  draft: Record<string, unknown>,
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(draft).filter(
      ([key, value]) => JSON.stringify(value) !== JSON.stringify(base[key]),
    ),
  );
}

const group = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

/** A field's value; a dotted key (`streamTimeouts.hangTimeoutMs`) reads inside its setting. */
export function settingValue(values: Record<string, unknown>, key: string): unknown {
  const [top = key, inner] = key.split('.', 2);
  return inner === undefined ? values[top] : group(values[top])[inner];
}

/**
 * The top-level setting a field's new value changes: a dotted key rewrites its group, and an
 * emptied field is dropped from it so the engine falls back to its default.
 */
export function settingChange(
  values: Record<string, unknown>,
  key: string,
  value: unknown,
): [string, unknown] {
  const [top = key, inner] = key.split('.', 2);
  if (inner === undefined) return [top, value];
  const { [inner]: _previous, ...rest } = group(values[top]);
  return [top, value === undefined ? rest : { ...rest, [inner]: value }];
}

/** Settings the engine accepts but never reports back, so a save cannot read them to verify. */
export const writeOnlySettings: ReadonlySet<string> = new Set(
  settingsSections
    .flatMap((section) => section.fields as readonly SettingField[])
    .filter((field) => field.kind === 'secret')
    .map((field) => field.key),
);
