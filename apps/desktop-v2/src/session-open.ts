/** Menu order from `@wrongstack/core` `SYSTEM_PROMPT_VARIANTS`. */
export const SESSION_PROMPT_VARIANTS = ['lite', 'default', 'pro', 'scout', 'quick'] as const;

export type SessionPromptVariant = (typeof SESSION_PROMPT_VARIANTS)[number];

const STORAGE_KEY = 'wrongstack.desktop.sessionPromptVariant';

export function isSessionPromptVariant(value: unknown): value is SessionPromptVariant {
  return (
    typeof value === 'string' && (SESSION_PROMPT_VARIANTS as readonly string[]).includes(value)
  );
}

/** The last prompt confirmed in the new-session dialog. It only pre-fills the next dialog. */
export function rememberedPromptVariant(): SessionPromptVariant {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (isSessionPromptVariant(saved)) return saved;
  } catch {
    // A private window can refuse storage. The dialog still starts on Pro.
  }
  return 'pro';
}

export function rememberPromptVariant(variant: SessionPromptVariant): void {
  try {
    localStorage.setItem(STORAGE_KEY, variant);
  } catch {
    // The open request still carries the variant the user just confirmed.
  }
}

/** Fields for `session.open`. An agent tab always names its own system prompt. */
export function sessionOpenParams(input: {
  projectId: string;
  kind: 'agent' | 'terminal';
  title: string;
  workdir: string;
  promptVariant: SessionPromptVariant;
}): Record<string, unknown> {
  return {
    projectId: input.projectId,
    kind: input.kind,
    ...(input.title.trim() ? { title: input.title.trim() } : {}),
    ...(input.workdir.trim() ? { workdir: input.workdir.trim() } : {}),
    ...(input.kind === 'agent' ? { systemPromptVariant: input.promptVariant } : {}),
  };
}
