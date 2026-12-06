import type { AgentResult } from '../ports.js';

/** The `result` line a headless `wstack --output-format stream-json` child prints last. */
interface ResultLine {
  type: 'result';
  status?: string;
  sessionId?: string;
  finalText?: string;
  error?: unknown;
  usage?: {
    input?: number;
    output?: number;
    iterations?: number;
    cost?: number;
    elapsedMs?: number;
  };
  structuredOutput?: unknown;
  schemaErrors?: unknown;
}

export function parseLines(text: string): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('{')) continue;
    try {
      const value = JSON.parse(trimmed) as unknown;
      if (value && typeof value === 'object' && !Array.isArray(value))
        out.push(value as Record<string, unknown>);
    } catch {
      // Partial line while the child is still writing.
    }
  }
  return out;
}

export function sessionIdOf(lines: readonly Record<string, unknown>[]): string | undefined {
  for (const line of lines) {
    if (typeof line['sessionId'] === 'string' && line['sessionId']) return line['sessionId'];
  }
  return undefined;
}

function errorText(value: unknown): string | undefined {
  if (value === null || value === undefined) return undefined;
  if (typeof value === 'string') return value;
  if (typeof value === 'object' && typeof (value as { message?: unknown }).message === 'string') {
    return (value as { message: string }).message;
  }
  return JSON.stringify(value);
}

/** The child's final result, or null when the output has no result line yet. */
export function resultFrom(lines: readonly Record<string, unknown>[]): AgentResult | null {
  const last = [...lines].reverse().find((line) => line['type'] === 'result') as
    | ResultLine
    | undefined;
  if (!last) return null;
  const schemaErrors = Array.isArray(last.schemaErrors)
    ? last.schemaErrors.map((e) => (typeof e === 'string' ? e : JSON.stringify(e)))
    : undefined;
  const failed = last.status !== 'done';
  const usage = last.usage;
  return {
    status: failed ? 'error' : 'done',
    ...(last.sessionId ? { sessionId: last.sessionId } : {}),
    finalText:
      typeof last.finalText === 'string'
        ? last.finalText.replace(/\s*<nextsteps-complete\/>\s*$/, '').trim()
        : '',
    ...('structuredOutput' in last && last.structuredOutput !== undefined
      ? { structuredOutput: last.structuredOutput }
      : {}),
    ...(schemaErrors?.length ? { schemaErrors } : {}),
    ...(failed
      ? { error: errorText(last.error) ?? `child finished with status ${String(last.status)}` }
      : {}),
    ...(usage
      ? {
          usage: {
            ...(usage.cost !== undefined ? { costUsd: usage.cost } : {}),
            ...(usage.input !== undefined ? { inputTokens: usage.input } : {}),
            ...(usage.output !== undefined ? { outputTokens: usage.output } : {}),
            ...(usage.iterations !== undefined ? { iterations: usage.iterations } : {}),
            ...(usage.elapsedMs !== undefined ? { elapsedMs: usage.elapsedMs } : {}),
          },
        }
      : {}),
  };
}
