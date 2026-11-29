/**
 * Minimal unified-diff reader shared by the diff-aware evidence analyzers.
 *
 * Only what the analyzers need: which file each changed line belongs to, and
 * whether a pasted text is a diff at all. Context lines never count as a
 * change — a risk keyword sitting next to an edit is not a risky edit.
 *
 * Header detection is hunk-aware, matching the canonical rule in
 * `packages/core/src/utils/countUnifiedDiffLines`: only a `--- `/`+++ ` pair
 * OUTSIDE a hunk is a file header. Inside a hunk those lines are CONTENT —
 * `git diff` renders a removed `-- i;` as `--- i;` and an added `++ i;` as
 * `+++ i;`. Reading them as headers invented a phantom file (path `i;`),
 * dropped the changed line, and attributed every following line of the real
 * file to it. A header that declares its line counts also bounds the hunk, so
 * the next file's header pair is recognised again in plain unified diffs that
 * carry no `diff --git` lines.
 */
import { isTestPath } from './project.js';

export interface DiffFile {
  /** Path after the change (`+++ b/…`), or the old path for a deletion. */
  path: string;
  added: Array<{ line: number; text: string }>;
  removed: string[];
}

/** Does the text look like `git diff` output? */
export function looksLikeDiff(content: string): boolean {
  return /^(?:diff --git |@@ -\d)/m.test(content) && /^\+\+\+ /m.test(content);
}

function stripPrefix(path: string): string {
  const trimmed = path.trim().replace(/^"(.*)"$/, '$1');
  if (trimmed === '/dev/null') return '';
  return trimmed.replace(/^[ab]\//, '');
}

/** One classified input line. `text` is the original line with its `\r` removed. */
type ClassifiedLine =
  | { kind: 'file' }
  | { kind: 'old-header'; path: string }
  | { kind: 'new-header'; path: string }
  | { kind: 'hunk'; newStart: number }
  | { kind: 'added'; text: string }
  | { kind: 'removed'; text: string }
  | { kind: 'context' }
  | { kind: 'other' };

interface DiffLine {
  line: ClassifiedLine;
  text: string;
}

/** Hunk header; an omitted line count means one line, per unified-diff convention. */
const HUNK_RE = /^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

/**
 * Single pass over a diff, yielding the role of every line. Both exported
 * readers below run on this one classifier: a second copy of the header /
 * hunk rules is how this family drifted seven times.
 */
function classifyDiffLines(content: string): DiffLine[] {
  const out: DiffLine[] = [];
  let inHunk = false;
  let countsDeclared = false;
  let oldRemaining = 0;
  let newRemaining = 0;
  for (const raw of content.split('\n')) {
    const text = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
    const push = (line: ClassifiedLine): void => {
      out.push({ line, text });
    };

    if (text.startsWith('diff --git ')) {
      inHunk = false;
      countsDeclared = false;
      oldRemaining = 0;
      newRemaining = 0;
      push({ kind: 'file' });
      continue;
    }
    // A declared hunk ends once both sides are consumed; only then can the next
    // `--- `/`+++ ` pair be a file header again.
    if (inHunk && countsDeclared && oldRemaining <= 0 && newRemaining <= 0) {
      inHunk = false;
      countsDeclared = false;
    }
    if (!inHunk && text.startsWith('--- ')) {
      push({ kind: 'old-header', path: stripPrefix(text.slice(4)) });
      continue;
    }
    if (!inHunk && text.startsWith('+++ ')) {
      push({ kind: 'new-header', path: stripPrefix(text.slice(4)) });
      continue;
    }
    const hunk = HUNK_RE.exec(text);
    if (hunk) {
      inHunk = true;
      countsDeclared = true;
      oldRemaining = hunk[1] === undefined ? 1 : Number(hunk[1]);
      newRemaining = hunk[3] === undefined ? 1 : Number(hunk[3]);
      push({ kind: 'hunk', newStart: Number(hunk[2]) });
      continue;
    }
    if (!inHunk) {
      push({ kind: 'other' });
      continue;
    }
    if (text.startsWith('+')) {
      newRemaining -= 1;
      push({ kind: 'added', text: text.slice(1) });
      continue;
    }
    if (text.startsWith('-')) {
      oldRemaining -= 1;
      push({ kind: 'removed', text: text.slice(1) });
      continue;
    }
    if (text.startsWith(' ') || text === '') {
      // A blank source line's context marker is a single space, which some
      // producers deliver as an empty string. It still consumes one line from
      // BOTH sides.
      oldRemaining -= 1;
      newRemaining -= 1;
      push({ kind: 'context' });
      continue;
    }
    push({ kind: 'other' });
  }
  return out;
}

/** Split a unified diff into per-file added/removed lines. */
export function parseUnifiedDiff(content: string): DiffFile[] {
  const files: DiffFile[] = [];
  let current: DiffFile | null = null;
  let oldPath = '';
  let newLine = 0;
  for (const { line } of classifyDiffLines(content)) {
    switch (line.kind) {
      case 'file':
        current = null;
        oldPath = '';
        break;
      case 'old-header':
        oldPath = line.path;
        break;
      case 'new-header':
        current = { path: line.path || oldPath, added: [], removed: [] };
        files.push(current);
        break;
      case 'hunk':
        newLine = line.newStart;
        break;
      case 'added':
        if (!current) break;
        current.added.push({ line: newLine, text: line.text });
        newLine += 1;
        break;
      case 'removed':
        if (!current) break;
        current.removed.push(line.text);
        break;
      case 'context':
        if (!current) break;
        newLine += 1;
        break;
      case 'other':
        break;
    }
  }
  return files;
}

/**
 * Keep only the changed lines of a pasted diff (same line count, so reported
 * line numbers still point into the paste). Lines of files the predicate
 * rejects are blanked too. A non-diff text is returned unchanged.
 */
export function keepChangedLines(
  content: string,
  includeFile: (path: string) => boolean = () => true,
): string {
  if (!looksLikeDiff(content)) return content;
  let include = true;
  let oldPath = '';
  return classifyDiffLines(content)
    .map(({ line, text }) => {
      switch (line.kind) {
        case 'file':
          include = true;
          return text;
        case 'old-header':
          oldPath = line.path;
          return text;
        case 'new-header':
          include = includeFile(line.path || oldPath);
          return text;
        case 'added':
        case 'removed':
          return include ? text : '';
        default:
          return '';
      }
    })
    .join('\n');
}

/** Blank changed lines of test files: risk words in fixtures are not risk. */
export function keepNonTestChanges(content: string): string {
  return keepChangedLines(content, (path) => !isTestPath(path));
}
