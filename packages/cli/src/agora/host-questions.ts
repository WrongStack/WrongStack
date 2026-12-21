import type {
  UserInputAnswer,
  UserInputQuestion,
  UserInputRequest,
  UserInputResponse,
} from '@wrongstack/contracts/types';
import { record } from './host-answer-socket.js';

export function only(value: Record<string, unknown>, ...keys: string[]): boolean {
  return Object.keys(value).every((key) => keys.includes(key));
}

export function validText(value: unknown, limit: number): value is string {
  return typeof value === 'string' && !!value.trim() && Buffer.byteLength(value) <= limit;
}

function question(q: UserInputQuestion) {
  return {
    kind: q.kind === 'text' ? 'question' : 'choice',
    question: q.prompt,
    description: q.description,
    options: q.options?.map(({ id, label, description }) => ({ id, label, description })),
    multiple: q.kind === 'multi_select',
    required: !!q.required,
    allow_free_text: q.kind === 'text' || q.allowCustomResponse === true,
    recommended_options: q.recommendedOptionIds,
    recommended_text: q.recommendedText,
    recommendation_reason: q.recommendationReason,
    placeholder: q.placeholder,
  } as const;
}

type Question = ReturnType<typeof question>;
type FormCard = { title: string; context: string | undefined; expires_ms: number } & (
  | Question
  | { kind: 'question'; questions: (Question & { id: string; tab: string })[] }
);

export function formCard(form: UserInputRequest): FormCard | undefined {
  const questions = form.tabs.flatMap((tab) =>
    tab.questions.map((q) => ({
      id: q.id,
      tab: tab.label,
      ...question(q),
    })),
  );
  const first = questions[0];
  if (
    !first ||
    questions.length > 96 ||
    new Set(questions.map((q) => q.id)).size !== questions.length
  )
    return undefined;
  const common = { title: form.title, context: form.description, expires_ms: 0 };
  const { id: _id, ...single } = first;
  return questions.length === 1
    ? { ...common, ...single }
    : { ...common, kind: 'question', questions };
}

function readAnswer(
  q: UserInputQuestion,
  value: Record<string, unknown>,
): UserInputAnswer | undefined {
  const selected: string[] = [];
  let text: string | undefined;
  if (value.decision === 'answer') {
    if (
      !only(value, 'id', 'decision', 'text') ||
      !validText(value.text, 16384) ||
      (q.kind !== 'text' && !q.allowCustomResponse)
    )
      return undefined;
    text = value.text.trim();
  } else if (value.decision === 'choose' && q.kind !== 'text') {
    if (
      !only(value, 'id', 'decision', 'option', 'options') ||
      ('option' in value && 'options' in value)
    )
      return undefined;
    const ids = 'option' in value ? [value.option] : value.options;
    if (
      !Array.isArray(ids) ||
      !ids.length ||
      ids.length > 8 ||
      (q.kind !== 'multi_select' && ids.length !== 1)
    )
      return undefined;
    for (const id of ids) {
      if (typeof id !== 'string' || selected.includes(id) || !q.options?.some((o) => o.id === id))
        return undefined;
      selected.push(id);
    }
  } else return undefined;
  const recommended = q.recommendedOptionIds ?? [];
  return {
    questionId: q.id,
    selectedOptionIds: selected,
    ...(text ? { text } : {}),
    usedRecommendation:
      selected.length === recommended.length &&
      selected.every((id) => recommended.includes(id)) &&
      (text ?? '') === (q.recommendedText ?? ''),
  };
}

/** A form has one owner and one atomic submission, never partial writes. */
export function formResponse(
  form: UserInputRequest,
  params: Record<string, unknown>,
): UserInputResponse | undefined {
  const questions = form.tabs.flatMap((tab) => tab.questions);
  const answers: UserInputAnswer[] = [];
  if (questions.length === 1 && questions[0]) {
    const answer = readAnswer(questions[0], params);
    if (!answer) return undefined;
    answers.push(answer);
  } else {
    if (
      params.decision !== 'answer' ||
      !only(params, 'id', 'decision', 'answers') ||
      !Array.isArray(params.answers) ||
      params.answers.length > questions.length
    )
      return undefined;
    const rows = new Map<string, Record<string, unknown>>();
    for (const row of params.answers) {
      if (!record(row) || typeof row.id !== 'string' || rows.has(row.id)) return undefined;
      rows.set(row.id, row);
    }
    for (const q of questions) {
      const row = rows.get(q.id);
      if (!row && !q.required) continue;
      const answer = row && readAnswer(q, row);
      if (!answer) return undefined;
      answers.push(answer);
    }
    if (rows.size !== answers.length) return undefined;
  }
  return { requestId: form.id, status: 'submitted', answers };
}
