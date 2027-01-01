/**
 * Parsing of AI output for `AISpecBuilder`: locating a JSON object / array in
 * free text and validating + normalizing a specification object.
 */
import type { Specification, SpecRequirement, SpecSection } from '@wrongstack/contracts/types';
import { ERROR_CODES, SddError } from '@wrongstack/contracts/types';
import { toErrorMessage } from '@wrongstack/core/utils';

/**
 * Parse a spec from a JSON string (from AI output). Validates and normalizes
 * the structure; `fallbackTitle` applies when the JSON has none, `sessionId`
 * is recorded in the spec metadata.
 */
export function parseSpecificationJSON(
  jsonStr: string,
  fallbackTitle: string,
  sessionId: string,
): Specification {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonStr);
  } catch (e) {
    throw new SddError({
      message: 'Invalid JSON for spec',
      code: ERROR_CODES.SDD_PARSE_FAILED,
      cause: e,
      context: { detail: toErrorMessage(e) },
    });
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new SddError({
      message: 'Spec JSON must be an object',
      code: ERROR_CODES.SDD_VALIDATION_FAILED,
      context: { actualType: typeof parsed },
    });
  }

  const raw = parsed as Record<string, unknown>;
  const now = Date.now();

  const title = String(raw.title ?? fallbackTitle);
  const overview = String(raw.overview ?? '');

  // Validate overview is not empty
  if (!overview || overview === 'undefined') {
    throw new SddError({
      message: 'Spec must have an overview',
      code: ERROR_CODES.SDD_VALIDATION_FAILED,
      context: { field: 'overview', title },
    });
  }

  const rawSections = Array.isArray(raw.sections) ? raw.sections : [];
  const sections: SpecSection[] = rawSections
    .filter((s: unknown) => s && typeof s === 'object')
    .map((s: Record<string, unknown>) => ({
      type: ([
        'overview',
        'requirements',
        'architecture',
        'api',
        'data',
        'security',
        'acceptance',
      ].includes(String(s.type))
        ? String(s.type)
        : 'overview') as SpecSection['type'],
      title: String(s.title ?? ''),
      content: String(s.content ?? ''),
      level: Number.isInteger(Number(s.level)) && Number(s.level) >= 1 ? Number(s.level) : 1,
    }));

  const rawReqs = Array.isArray(raw.requirements) ? raw.requirements : [];
  const objects = rawReqs.filter((r: unknown) => r && typeof r === 'object');
  // A task is planned per id, so a missing or repeated one gets the next free number.
  const given = objects.map((r: Record<string, unknown>) => String(r.id ?? '').trim());
  const taken = new Set(given);
  const idOf = (i: number): string => {
    const id = given[i]!;
    if (id && given.indexOf(id) === i) return id;
    let n = 1;
    while (taken.has(`REQ-${n}`)) n++;
    taken.add(`REQ-${n}`);
    return `REQ-${n}`;
  };
  const requirements: SpecRequirement[] = objects.map((r: Record<string, unknown>, i: number) => ({
    id: idOf(i),
    type: (['functional', 'non-functional', 'security', 'performance', 'ux'].includes(
      String(r.type),
    )
      ? String(r.type)
      : 'functional') as SpecRequirement['type'],
    priority: (['critical', 'high', 'medium', 'low'].includes(String(r.priority))
      ? String(r.priority)
      : 'medium') as SpecRequirement['priority'],
    description: String(r.description ?? ''),
    acceptanceCriteria: Array.isArray(r.acceptanceCriteria) ? r.acceptanceCriteria.map(String) : [],
  }));

  const spec: Specification = {
    id: crypto.randomUUID(),
    title,
    version: '0.1.0',
    status: 'draft',
    overview,
    sections,
    requirements,
    createdAt: now,
    updatedAt: now,
    metadata: {
      generatedBy: 'AISpecBuilder',
      sessionId,
    },
  };

  return spec;
}

/**
 * Every top-level `{...}` / `[...]` group in `text`, in source order.
 *
 * Tracking string state here (not just depth) keeps a delimiter inside a
 * quoted value — or in quoted preamble prose — from opening or closing a
 * candidate. A greedy first-open/last-close regex instead extends the match
 * through trailing prose such as `{"a":1} Hope {that} helps.`, one big slice
 * that JSON.parse rejects even though a complete object is present.
 */
function* balancedContainers(text: string, open: '{' | '['): Generator<string> {
  const closingDelimiters: string[] = [];
  let inString = false;
  let escaped = false;
  let start = -1;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === '{' || ch === '[') {
      if (closingDelimiters.length === 0) start = i;
      closingDelimiters.push(ch === '{' ? '}' : ']');
    } else if ((ch === '}' || ch === ']') && closingDelimiters.length > 0) {
      if (closingDelimiters.pop() !== ch) {
        closingDelimiters.length = 0;
      } else if (closingDelimiters.length === 0 && text[start] === open) {
        yield text.slice(start, i + 1);
      }
    }
  }
}

/**
 * The content of a code block. A fence inside a JSON string (a code sample in a
 * spec) ends the match too early; the JSON then reaches as far as its brackets do.
 */
function fencedBlock(text: string, fence: RegExp): string | undefined {
  const match = fence.exec(text);
  const block = match?.[1]?.trim();
  if (!match || !block) return undefined;
  const open = block[0];
  if (open !== '{' && open !== '[') return block;
  const [whole] = balancedContainers(text.slice(text.indexOf(block, match.index)), open);
  if (whole === undefined || whole.length <= block.length) return block;
  try {
    JSON.parse(whole);
    return whole;
  } catch {
    return block;
  }
}

/** Extract JSON from AI output (handles ```json blocks and raw JSON). */
export function extractJSONFromText(text: string): string | null {
  // Try ```json ... ``` first
  const jsonBlock = fencedBlock(text, /```json\s*([\s\S]*?)```/);
  if (jsonBlock) return jsonBlock;

  // Try ``` ... ``` without language tag
  const block = fencedBlock(text, /```\s*([\s\S]*?)```/);
  if (block?.startsWith('{') || block?.startsWith('[')) return block;

  // Try raw JSON object one balanced group at a time, so trailing prose that
  // contains its own braces cannot extend the candidate past a complete object.
  for (const candidate of balancedContainers(text, '{')) {
    try {
      JSON.parse(candidate);
      return candidate;
    } catch {
      // not valid JSON — try the next group
    }
  }

  return null;
}

/** Extract a JSON array from AI output (for task lists). */
export function extractJSONArrayFromText(text: string): string | null {
  const block = fencedBlock(text, /```json\s*([\s\S]*?)```/);
  if (block?.startsWith('[')) return block;

  for (const candidate of balancedContainers(text, '[')) {
    try {
      const parsed = JSON.parse(candidate);
      if (Array.isArray(parsed)) return candidate;
    } catch {
      // not valid — try the next group
    }
  }

  return null;
}
