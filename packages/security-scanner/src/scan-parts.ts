import { basename } from 'node:path';
import { DefaultSecretScrubber } from '@wrongstack/core/security';
import { sanitizeJsonString } from '@wrongstack/core/utils';
import { readFileHead } from './file-gathering.js';
import { extractJsonBlock } from './json-extractor.js';

export type ScanDepth = 'quick' | 'standard' | 'deep';

/** How much of one file each depth sends to the model. */
const FILE_CHARS: Record<ScanDepth, number> = { quick: 2_000, standard: 20_000, deep: 400_000 };
/** File text in one request; a longer file is spread over several. */
const REQUEST_CHARS = 40_000;

const scrubber = new DefaultSecretScrubber();
/** A plain password has no shape to recognise; in an env file its name gives it away. */
const ENV_SECRET =
  /^(\s*(?:export\s+)?\w*(?:PASS|PWD|SECRET|TOKEN|KEY|CREDENTIAL)\w*\s*=[ \t]*)(?=[^\s#])(?!\[REDACTED:).+$/gim;

export interface ScanText {
  /** File text with its line numbers, in parts that each fit one request. */
  parts: string[];
  /** Characters sent when the file is longer than its depth allows. */
  cutAt?: number | undefined;
}

/**
 * The text of a file as the model gets it: secrets masked, because a scan reads
 * `.env` and `.npmrc`, and every line numbered, so that a finding in a later
 * part still names the right line.
 */
export async function readScanText(file: string, depth: ScanDepth): Promise<ScanText> {
  const limit = Object.hasOwn(FILE_CHARS, depth) ? FILE_CHARS[depth] : FILE_CHARS.standard;
  const head = await readFileHead(file, limit + 2);
  const cut = head.length > limit;
  let end = limit;
  if (cut && end > 0) {
    const last = head.charCodeAt(end - 1);
    if (last >= 0xd800 && last <= 0xdbff) end--;
  }
  let text = scrubber.scrub(cut ? head.slice(0, end) : head);
  if (basename(file).startsWith('.env')) text = text.replace(ENV_SECRET, '$1[REDACTED:env_secret]');
  const parts: string[] = [];
  let part = '';
  for (const [index, line] of text.split('\n').entries()) {
    // A minified bundle is one line: cut it to the size of a request as well.
    for (let at = 0; at === 0 || at < line.length; at += REQUEST_CHARS) {
      const row = `${index + 1}| ${line.slice(at, at + REQUEST_CHARS)}\n`;
      if (part && part.length + row.length > REQUEST_CHARS) {
        parts.push(part);
        part = '';
      }
      part += row;
    }
  }
  parts.push(part);
  return { parts, cutAt: cut ? end : undefined };
}

/** Joins blocks into requests of at most {@link REQUEST_CHARS}, in order. */
export function packRequests<T extends { text: string }>(blocks: readonly T[]): T[][] {
  const requests: T[][] = [];
  let size = 0;
  for (const block of blocks) {
    const current = requests.at(-1);
    if (!current || size + block.text.length > REQUEST_CHARS) {
      requests.push([block]);
      size = block.text.length;
    } else {
      current.push(block);
      size += block.text.length;
    }
  }
  return requests;
}

/** The complete `{…}` objects from the start of a list that never closes. */
function objectsOfOpenList(text: string): unknown[] {
  const start = text.search(/\[\s*\{/);
  if (start < 0) return [];
  const objects: unknown[] = [];
  let depth = 0;
  let from = -1;
  let inString = false;
  for (let i = start + 1; i < text.length; i++) {
    const char = text[i];
    if (inString) {
      if (char === '\\') i++;
      else if (char === '"') inString = false;
    } else if (char === '"') inString = true;
    else if (char === '{') {
      if (depth++ === 0) from = i;
    } else if (char === '}' && depth > 0 && --depth === 0) {
      const raw = text.slice(from, i + 1);
      try {
        objects.push(JSON.parse(sanitizeJsonString(raw) || raw));
      } catch {
        // Not readable: the caller reports the answer as incomplete anyway.
      }
    }
  }
  return objects;
}

/**
 * The findings in the model's answer. `problem` is set when the answer does not
 * show that everything was looked at: it has no list, or it was cut off. Both
 * read as "no findings" before.
 */
export function readFindings(
  text: string,
  cutOff: boolean,
): { items: unknown[]; problem?: string | undefined } {
  const block = extractJsonBlock(text, 'array');
  let items: unknown[] | undefined;
  if (block) {
    try {
      const parsed: unknown = JSON.parse(sanitizeJsonString(block) || block);
      if (Array.isArray(parsed)) items = parsed;
    } catch {
      // Falls through to the objects that are complete.
    }
  }
  const objects = items?.filter((item) => typeof item === 'object' && item !== null) ?? [];
  // `[]` can also be a field of a finding in a list that never closed.
  const isList = items !== undefined && (objects.length > 0 || !/\[\s*\{/.test(text));
  if (isList && !cutOff) return { items: objects };
  if (isList && objects.length > 0) return { items: objects, problem: 'the answer was cut off' };
  const complete = objectsOfOpenList(text);
  if (complete.length > 0 || cutOff || /\[\s*\{/.test(text)) {
    return { items: complete, problem: 'the answer was cut off' };
  }
  return { items: [], problem: 'the answer had no list of findings' };
}
