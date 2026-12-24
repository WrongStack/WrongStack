/** Structured, cross-surface model-to-user clarification form. */
import { randomUUID } from 'node:crypto';
import type {
  Tool,
  UserInputAnswer,
  UserInputQuestion,
  UserInputRequest,
  UserInputResponse,
  UserInputTab,
} from '@wrongstack/contracts/types';
import { ToolValidationError } from '@wrongstack/contracts/types';
import { toErrorMessage } from '@wrongstack/core/utils';

export interface ClarifyOptionInput {
  id?: string | undefined;
  label: string;
  description?: string | undefined;
}
export interface ClarifyQuestionItem {
  id?: string | undefined;
  question: string;
  context?: string | undefined;
  type?: 'single_select' | 'multi_select' | 'text' | undefined;
  options?: Array<string | ClarifyOptionInput> | undefined;
  recommendedOption?: string | undefined;
  recommendedOptions?: string[] | undefined;
  recommendedText?: string | undefined;
  recommendationReason?: string | undefined;
  isMultiSelect?: boolean | undefined;
  is_multi_select?: boolean | undefined;
  allowCustomResponse?: boolean | undefined;
  required?: boolean | undefined;
  placeholder?: string | undefined;
}
export interface ClarifyTabInput {
  id?: string | undefined;
  label: string;
  description?: string | undefined;
  questions: ClarifyQuestionItem[];
}
export interface ClarifyQuestionInput extends Partial<ClarifyQuestionItem> {
  title?: string | undefined;
  description?: string | undefined;
  submitLabel?: string | undefined;
  questions?: ClarifyQuestionItem[] | undefined;
  tabs?: ClarifyTabInput[] | undefined;
}
export type ClarifyInput = ClarifyQuestionInput;
export interface ClarifyAnswerItem {
  questionId: string;
  question: string;
  selectedOptions: string[];
  customResponse?: string | undefined;
  delegatedToModel: boolean;
  usedRecommendation: boolean;
}
export interface ClarifyOutput {
  status: 'answered' | 'auto_decided' | 'skipped';
  question: string;
  selectedOptions: string[];
  customResponse?: string | undefined;
  answers?: ClarifyAnswerItem[] | undefined;
  decisionSummary: string;
  error?: string | undefined;
}

export const clarifyTool: Tool<ClarifyQuestionInput, ClarifyOutput> = {
  name: 'clarify',
  category: 'Meta',
  icon: 'meta',
  permission: 'auto',
  mutating: false,
  // It waits for a person, who may be away for longer than any fixed limit.
  managesOwnTimeout: true,
  description:
    'Pause and ask the user for required decisions in one structured, tabbed form. Supports single-select, multi-select, free text, option descriptions, write-ins, and explicitly recommended answers. Submit returns all answers to the model at once.',
  usageHint:
    'Prefer `tabs` with stable snake_case ids. Every decision should include a recommended answer and a short recommendationReason. Use `type: "text"` for free-form input. Bounds: 1-8 tabs, 1-12 questions per tab, and 2-8 labeled options per select question. Blank questions, empty tabs, and description-only options are invalid by design. `type` is canonical; legacy isMultiSelect flags may be used only when they do not conflict. Legacy `question`/`questions` inputs remain supported.',
  quickProjection: {
    usageHint:
      'Ask one question and recommend an answer with a short reason. For grouped forms, look up clarify with tool_search and pass the full form to tool_use.',
    inputSchema: {
      type: 'object',
      description:
        'Ask one question. For grouped forms, look up clarify with tool_search and pass the full form to tool_use.',
      properties: {
        question: { type: 'string', minLength: 1, description: 'Decision the user needs to make.' },
        context: { type: 'string', description: 'Optional decision context.' },
        type: { type: 'string', enum: ['single_select', 'multi_select', 'text'] },
        options: {
          ...optionArraySchema(),
          description: 'Two to eight choices for a select question.',
        },
        recommendedOption: { type: 'string', description: 'Recommended option id or label.' },
        recommendedOptions: {
          type: 'array',
          items: { type: 'string' },
          description: 'Recommended choices for multi-select.',
        },
        recommendedText: { type: 'string', description: 'Suggested answer for a text question.' },
        recommendationReason: { type: 'string', description: 'Why this answer is recommended.' },
        allowCustomResponse: { type: 'boolean', description: 'Allow a write-in answer.' },
      },
      required: ['question'],
      additionalProperties: false,
    },
  },
  inputSchema: {
    type: 'object',
    properties: {
      title: { type: 'string', description: 'Short form title.' },
      description: { type: 'string', description: 'Why these answers are needed.' },
      submitLabel: { type: 'string', description: 'Submit button label.' },
      question: { type: 'string', minLength: 1, description: 'Question shown to the user.' },
      context: {
        type: 'string',
        description: 'Optional decision context shown below the question.',
      },
      type: {
        type: 'string',
        enum: ['single_select', 'multi_select', 'text'],
        description: 'Input mode; defaults to single_select when options are present.',
      },
      options: {
        ...optionArraySchema(),
        description:
          'Selectable string labels or labelled option objects for this legacy single question.',
      },
      recommendedOption: {
        type: 'string',
        description: 'Recommended option id or label for one-choice questions.',
      },
      recommendedOptions: {
        type: 'array',
        items: { type: 'string' },
        description: 'Recommended option ids or labels for multi-select questions.',
      },
      recommendedText: {
        type: 'string',
        description: 'Suggested initial answer for a text question.',
      },
      recommendationReason: {
        type: 'string',
        description: 'Brief rationale for the recommended answer.',
      },
      isMultiSelect: { type: 'boolean', description: 'Legacy alias for type: multi_select.' },
      is_multi_select: {
        type: 'boolean',
        description: 'Legacy snake_case alias for type: multi_select.',
      },
      allowCustomResponse: {
        type: 'boolean',
        description: 'Allow a write-in answer in addition to listed options.',
      },
      required: {
        type: 'boolean',
        description: 'Whether the user must answer before submitting the form.',
      },
      placeholder: { type: 'string', description: 'Placeholder text for a text response.' },
      questions: {
        type: 'array',
        minItems: 1,
        items: questionSchema(),
        description: 'Legacy flat list of questions; prefer tabs for grouped decisions.',
      },
      tabs: {
        type: 'array',
        minItems: 1,
        maxItems: 8,
        description: 'Preferred grouped form input; each tab contains one or more questions.',
        items: {
          type: 'object',
          properties: {
            id: { type: 'string', description: 'Stable tab identifier.' },
            label: { type: 'string', minLength: 1 },
            description: { type: 'string' },
            questions: { type: 'array', minItems: 1, maxItems: 12, items: questionSchema() },
          },
          required: ['label', 'questions'],
          additionalProperties: false,
        },
      },
    },
    additionalProperties: false,
  },
  async execute(input, ctx, opts) {
    const signal = opts?.signal ?? ctx.signal;
    signal?.throwIfAborted();
    let request: UserInputRequest;
    try {
      request = normalizeRequest(input);
    } catch (error) {
      // A malformed form is an input error, not a user "skip": throw so the
      // executor records a failed call instead of an ok-looking result.
      throw new ToolValidationError({ message: `clarify: ${toErrorMessage(error)}`, cause: error });
    }
    let response: UserInputResponse | undefined;
    if (typeof ctx.requestUserInput === 'function')
      response = await ctx.requestUserInput(request, signal);
    else response = await legacyHostResponse(ctx, request);
    const autoDecided = response === undefined;
    const resolved = response ?? recommendedResponse(request);
    if (resolved.status === 'cancelled')
      return skipped(request, 'User cancelled the clarification form.');
    const answers = materializeAnswers(request, resolved.answers);
    const primary = answers[0]!;
    const decisionSummary = `${autoDecided ? 'Auto-selected recommended answers (no one was there to answer)' : 'User clarified'}: ${answers
      .map((answer) => {
        if (answer.delegatedToModel)
          return `"${answer.question}": model should decide (user delegated)`;
        const values = [
          ...answer.selectedOptions,
          ...(answer.customResponse ? [answer.customResponse] : []),
        ];
        return `"${answer.question}": ${values.join(', ') || '(blank)'}`;
      })
      .join('; ')}`;
    return {
      status: autoDecided ? 'auto_decided' : 'answered',
      question: primary.question,
      selectedOptions: primary.selectedOptions,
      customResponse: primary.customResponse,
      answers,
      decisionSummary,
    };
  },
};

function optionArraySchema() {
  return {
    type: 'array',
    minItems: 2,
    maxItems: 8,
    items: {
      oneOf: [
        { type: 'string' },
        {
          type: 'object',
          properties: {
            id: { type: 'string' },
            label: { type: 'string', minLength: 1 },
            description: { type: 'string' },
          },
          required: ['label'],
          additionalProperties: false,
        },
      ],
    },
  };
}
function questionSchema() {
  return {
    type: 'object',
    properties: {
      id: { type: 'string', description: 'Stable question identifier.' },
      question: { type: 'string', minLength: 1, description: 'Question shown to the user.' },
      context: {
        type: 'string',
        description: 'Optional decision context shown below the question.',
      },
      type: {
        type: 'string',
        enum: ['single_select', 'multi_select', 'text'],
        description: 'Input mode for this question.',
      },
      options: {
        ...optionArraySchema(),
        description: 'Selectable string labels or labelled option objects for this question.',
      },
      recommendedOption: {
        type: 'string',
        description: 'Recommended option id or label for one-choice questions.',
      },
      recommendedOptions: {
        type: 'array',
        items: { type: 'string' },
        description: 'Recommended option ids or labels for multi-select questions.',
      },
      recommendedText: {
        type: 'string',
        description: 'Suggested initial answer for a text question.',
      },
      recommendationReason: {
        type: 'string',
        description: 'Brief rationale for the recommended answer.',
      },
      isMultiSelect: { type: 'boolean', description: 'Legacy alias for type: multi_select.' },
      is_multi_select: {
        type: 'boolean',
        description: 'Legacy snake_case alias for type: multi_select.',
      },
      allowCustomResponse: {
        type: 'boolean',
        description: 'Allow a write-in answer in addition to listed options.',
      },
      required: { type: 'boolean', description: 'Whether the user must answer before submitting.' },
      placeholder: { type: 'string', description: 'Placeholder text for a text response.' },
    },
    required: ['question'],
    additionalProperties: false,
  };
}
function slug(value: string, fallback: string): string {
  return (
    value
      .toLocaleLowerCase('tr-TR')
      .replace(/[ıİ]/g, 'i')
      .replace(/ğ/g, 'g')
      .replace(/ü/g, 'u')
      .replace(/ş/g, 's')
      .replace(/ö/g, 'o')
      .replace(/ç/g, 'c')
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '') || fallback
  );
}
function normalizeRequest(input: ClarifyQuestionInput): UserInputRequest {
  const sourceTabs: ClarifyTabInput[] =
    input.tabs !== undefined
      ? input.tabs
      : [
          {
            label: 'Questions',
            questions:
              input.questions !== undefined ? input.questions : [input as ClarifyQuestionItem],
          },
        ];
  if (sourceTabs.length === 0) throw new Error('clarify requires at least one tab.');
  const seen = new Set<string>();
  const tabs: UserInputTab[] = sourceTabs.map((tab, tabIndex) => {
    if (!tab.label?.trim()) throw new Error('Every clarify tab requires a non-empty `label`.');
    if (!Array.isArray(tab.questions) || tab.questions.length === 0) {
      throw new Error(`clarify tab "${tab.label}" requires at least one question.`);
    }
    return {
      id: tab.id ?? slug(tab.label, `tab_${tabIndex + 1}`),
      label: tab.label,
      description: tab.description,
      questions: tab.questions.map((question, questionIndex) => {
        if (!question.question?.trim())
          throw new Error('Every clarify question requires non-empty `question`.');
        const id = question.id ?? slug(question.question, `question_${questionIndex + 1}`);
        if (seen.has(id)) throw new Error(`Duplicate clarify question id: ${id}`);
        seen.add(id);
        const legacyMulti = resolveLegacyMultiSelect(question);
        if (
          question.type !== undefined &&
          legacyMulti !== undefined &&
          (question.type === 'text' || (question.type === 'multi_select') !== legacyMulti)
        ) {
          throw new Error(
            `clarify question "${question.question}" has conflicting \`type\` and \`isMultiSelect\` values. Use \`type\` as the canonical field or remove the legacy flag.`,
          );
        }
        const kind = question.type ?? (legacyMulti ? 'multi_select' : 'single_select');
        const seenOptions = new Set<string>();
        const options = (question.options ?? []).map((option, index) => {
          const value = typeof option === 'string' ? { label: option } : option;
          if (!value?.label?.trim()) {
            throw new Error(
              `clarify question "${question.question}" option ${index + 1} requires a non-empty \`label\`; \`description\` alone is not selectable.`,
            );
          }
          const normalized = {
            id: value.id ?? slug(value.label, `option_${index + 1}`),
            label: value.label,
            description: value.description,
          };
          if (seenOptions.has(normalized.id)) {
            throw new Error(
              `clarify question "${question.question}" has duplicate option id: ${normalized.id}`,
            );
          }
          seenOptions.add(normalized.id);
          return normalized;
        });
        if (kind !== 'text' && options.length < 2)
          throw new Error(`clarify question "${question.question}" requires at least 2 options.`);
        const explicitRecommended =
          question.recommendedOptions ??
          (question.recommendedOption ? [question.recommendedOption] : []);
        const recommended =
          explicitRecommended.length > 0
            ? explicitRecommended
            : options
                .filter((option) => /^\s*\(?recommended\)?\b/i.test(option.label))
                .slice(0, kind === 'single_select' ? 1 : undefined)
                .map((option) => option.id);
        const recommendedOptionIds = recommended.map(
          (value) =>
            options.find((option) => option.id === value || option.label === value)?.id ?? value,
        );
        const unknownRecommendation = recommendedOptionIds.find(
          (recommendedId) => !options.some((option) => option.id === recommendedId),
        );
        if (unknownRecommendation) {
          throw new Error(
            `clarify question "${question.question}" recommends unknown option: ${unknownRecommendation}`,
          );
        }
        if (kind === 'single_select' && recommendedOptionIds.length > 1)
          throw new Error(
            `Single-select question "${question.question}" can recommend only one option.`,
          );
        if (
          kind === 'single_select' &&
          recommendedOptionIds.length > 0 &&
          question.recommendedText?.trim()
        ) {
          throw new Error(
            `Single-select question "${question.question}" cannot recommend both an option and a custom text answer.`,
          );
        }
        return {
          id,
          prompt: question.question,
          description: question.context,
          kind,
          required: question.required ?? true,
          options: kind === 'text' ? undefined : options,
          recommendedOptionIds,
          recommendedText: question.recommendedText,
          recommendationReason: question.recommendationReason,
          allowCustomResponse: kind === 'text' ? undefined : (question.allowCustomResponse ?? true),
          placeholder: question.placeholder,
        } satisfies UserInputQuestion;
      }),
    };
  });
  return {
    id: `clarify_${randomUUID()}`,
    title: input.title?.trim() || 'A few decisions are needed',
    description: input.description,
    submitLabel: input.submitLabel ?? 'Submit answers',
    tabs,
  };
}
function recommendedResponse(request: UserInputRequest): UserInputResponse {
  return {
    requestId: request.id,
    status: 'submitted',
    answers: request.tabs.flatMap((tab) =>
      tab.questions.map((question) => ({
        questionId: question.id,
        selectedOptionIds: question.recommendedOptionIds?.length
          ? question.recommendedOptionIds
          : question.kind === 'text'
            ? []
            : (question.options?.slice(0, 1).map((option) => option.id) ?? []),
        text: question.recommendedText,
        delegated: false,
        usedRecommendation: Boolean(
          question.recommendedOptionIds?.length || question.recommendedText,
        ),
      })),
    ),
  };
}
function materializeAnswers(
  request: UserInputRequest,
  answers: UserInputAnswer[],
): ClarifyAnswerItem[] {
  const byId = new Map(answers.map((answer) => [answer.questionId, answer]));
  return request.tabs.flatMap((tab) =>
    tab.questions.map((question) => {
      const answer = byId.get(question.id) ?? {
        questionId: question.id,
        selectedOptionIds: [],
        usedRecommendation: false,
      };
      if (answer.delegated) {
        return {
          questionId: question.id,
          question: question.prompt,
          selectedOptions: [],
          delegatedToModel: true,
          usedRecommendation: false,
        };
      }
      return {
        questionId: question.id,
        question: question.prompt,
        selectedOptions: answer.selectedOptionIds.map(
          (id) => question.options?.find((option) => option.id === id)?.label ?? id,
        ),
        customResponse: answer.text,
        delegatedToModel: false,
        usedRecommendation: matchesRecommendation(question, answer),
      };
    }),
  );
}

function resolveLegacyMultiSelect(question: ClarifyQuestionItem): boolean | undefined {
  if (
    question.isMultiSelect !== undefined &&
    question.is_multi_select !== undefined &&
    question.isMultiSelect !== question.is_multi_select
  ) {
    throw new Error(
      `clarify question "${question.question}" has conflicting \`isMultiSelect\` and \`is_multi_select\` values.`,
    );
  }
  return question.isMultiSelect ?? question.is_multi_select;
}

function matchesRecommendation(question: UserInputQuestion, answer: UserInputAnswer): boolean {
  if (answer.delegated) return false;
  const recommendedOptions = question.recommendedOptionIds ?? [];
  const recommendedText = question.recommendedText?.trim() ?? '';
  if (recommendedOptions.length === 0 && recommendedText.length === 0) return false;
  const selected = answer.selectedOptionIds;
  return (
    selected.length === recommendedOptions.length &&
    selected.every((id) => recommendedOptions.includes(id)) &&
    (answer.text?.trim() ?? '') === recommendedText
  );
}
async function legacyHostResponse(
  ctx: unknown,
  request: UserInputRequest,
): Promise<UserInputResponse | undefined> {
  type Ask = (
    question: string,
    options: string[],
    config?: object,
  ) => Promise<{ selected: string[]; custom?: string }>;
  const ask = (ctx as { askUserChoices?: Ask }).askUserChoices;
  if (typeof ask !== 'function') return undefined;
  const answers: UserInputAnswer[] = [];
  for (const question of request.tabs.flatMap((tab) => tab.questions)) {
    const result = await ask(
      question.prompt,
      question.options?.map((option) => option.label) ?? [],
      {
        isMultiSelect: question.kind === 'multi_select',
        context: question.description,
        recommendedOption: question.recommendedOptionIds?.[0],
        allowCustomResponse: question.allowCustomResponse,
      },
    );
    const ids = result.selected.map(
      (value) =>
        question.options?.find((option) => option.label === value || option.id === value)?.id ??
        value,
    );
    answers.push({
      questionId: question.id,
      selectedOptionIds: ids,
      text: result.custom,
      usedRecommendation:
        ids.length === (question.recommendedOptionIds?.length ?? 0) &&
        ids.every((id) => question.recommendedOptionIds?.includes(id)),
    });
  }
  return { requestId: request.id, status: 'submitted', answers };
}
function skipped(request: UserInputRequest, error: string): ClarifyOutput {
  return {
    status: 'skipped',
    question: request.tabs[0]?.questions[0]?.prompt ?? '',
    selectedOptions: [],
    decisionSummary: '',
    error,
  };
}
