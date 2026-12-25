import type { Specification } from '@wrongstack/contracts/types';

/** Spec metadata: what the person asked for, with the facts of the requirement. */
export const SPEC_REQUEST_KEY = 'request';

const MAX_REQUEST_CHARS = 2_500;
const MAX_OVERVIEW_CHARS = 1_500;

function bounded(text: string, max: number): string {
  const clean = text.trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max)}\n(cut: ${clean.length - max} more characters)`;
}

/**
 * Why the work is done: the request with its goal, constraints and scope, and
 * the overview of the specification. A task names only its own piece, so without
 * this a worker and its reviewer never saw a constraint the planner left out.
 */
export function describeWorkContext(spec: Specification | null | undefined): string | undefined {
  if (!spec) return undefined;
  const request = spec.metadata?.[SPEC_REQUEST_KEY];
  const parts: string[] = [];
  if (typeof request === 'string' && request.trim())
    parts.push(`Request:\n${bounded(request, MAX_REQUEST_CHARS)}`);
  if (typeof spec.overview === 'string' && spec.overview.trim())
    parts.push(`Specification "${spec.title}":\n${bounded(spec.overview, MAX_OVERVIEW_CHARS)}`);
  return parts.length > 0 ? parts.join('\n\n') : undefined;
}
