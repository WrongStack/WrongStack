import { displayWidth, truncateDisplay, truncateDisplayStart } from '../../terminal-width.js';

export function shortenPath(p: string, max: number): string {
  if (displayWidth(p) <= max) return p;
  return truncateDisplayStart(p, max);
}

export function fmtTok(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1000) {
    const k = (n / 1000).toFixed(n >= 10_000 ? 0 : 1);
    // 999_500 rounds to "1000k" — that is the next unit.
    return Number(k) < 1000 ? `${k}k` : `${(n / 1_000_000).toFixed(1)}M`;
  }
  return String(n);
}

export function fmtDuration(ms: number): string {
  const safeMs = Number.isFinite(ms) && ms > 0 ? ms : 0;
  if (safeMs < 1000) return `${safeMs}ms`;
  // 59.95 s and up would print "60.0s"; render those as the minute they round to.
  if (safeMs < 59_950) return `${(safeMs / 1000).toFixed(1)}s`;
  if (safeMs < 60_000) return '1m0s';
  const totalSec = Math.floor(safeMs / 1000);
  return `${Math.floor(totalSec / 60)}m${totalSec % 60}s`;
}

export function fmtBytes(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0B';
  if (n < 1024) return `${Math.round(n)}B`;
  // Promote on the rounded value: 1_048_575 B is "1.0MB", not "1024.0KB".
  const kb = (n / 1024).toFixed(1);
  if (Number(kb) < 1024) return `${kb}KB`;
  return `${(n / (1024 * 1024)).toFixed(1)}MB`;
}

export function truncMid(s: string, max: number): string {
  return truncateDisplay(s, max);
}

export function stringOf(v: unknown): string | undefined {
  return typeof v === 'string' && v.length > 0 ? v : undefined;
}

export function numOf(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

export function tryParseJson(s: string): unknown {
  const t = s.trimStart();
  if (!t.startsWith('{') && !t.startsWith('[')) return undefined;
  try {
    return JSON.parse(s);
  } catch {
    return undefined;
  }
}

export function scanNumberedRange(text: string): {
  first?: number | undefined;
  last?: number | undefined;
  count: number;
} {
  let first: number | undefined;
  let last: number | undefined;
  let count = 0;
  for (const line of text.split('\n')) {
    const m = line.match(/^\s*(\d+)→/);
    if (m?.[1]) {
      const n = Number.parseInt(m[1], 10);
      if (Number.isFinite(n)) {
        if (first === undefined) first = n;
        last = n;
        count++;
      }
    }
  }
  return { first, last, count };
}

export function countLines(text: string): number {
  if (!text) return 0;
  return text.replace(/\n$/, '').split('\n').length;
}

export function firstNonEmpty(text: string): string | undefined {
  if (!text) return undefined;
  const line = text.split('\n').find((l) => l.trim());
  return line ? line.replace(/\s+/g, ' ').trim() : undefined;
}

export function formatMatchHit(hit: unknown): string | undefined {
  if (typeof hit === 'string') {
    const m = hit.match(/^((?:[A-Za-z]:)?[^:]+):(\d+)[:-](.*)$/);
    if (m?.[1] && m[2]) {
      const head = `${shortenPath(m[1], 40)}:${m[2]}`;
      const snippet = m[3]?.trim();
      return snippet ? `${head}  ${truncMid(snippet.replace(/\s+/g, ' '), 40)}` : head;
    }
    return truncMid(hit, 70);
  }
  if (hit && typeof hit === 'object') {
    const o = hit as Record<string, unknown>;
    const file =
      stringOf(o['file']) ??
      stringOf(o['path']) ??
      stringOf(o['filename']) ??
      stringOf(o['Filename']);
    const line =
      numOf(o['line']) ??
      numOf(o['lineNumber']) ??
      numOf(o['line_number']) ??
      numOf(o['LineNumber']);
    const snippet =
      stringOf(o['text']) ??
      stringOf(o['match']) ??
      stringOf(o['preview']) ??
      stringOf(o['lineContent']) ??
      stringOf(o['LineContent']) ??
      stringOf(o['line_content']);
    if (file) {
      const head = line !== undefined ? `${shortenPath(file, 40)}:${line}` : shortenPath(file, 50);
      return snippet ? `${head}  ${truncMid(snippet.replace(/\s+/g, ' '), 40)}` : head;
    }
    if (snippet) return truncMid(snippet, 70);
  }
  return undefined;
}

/** Tool failures arrive as plain errors, nested messages or process diagnostics. */
export function toolErrorMessage(obj: Record<string, unknown>): string | undefined {
  const error = obj['error'];
  const nested =
    error && typeof error === 'object'
      ? stringOf((error as Record<string, unknown>)['message'])
      : undefined;
  return stringOf(error) ?? nested ?? stringOf(obj['stderr']) ?? stringOf(obj['message']);
}

/** Prefer whole trailing path segments over a fragment of the parent directory. */
export function fitToolPath(path: string, width: number): string {
  if (displayWidth(path) <= width) return path;
  const base = path.slice(Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1);
  if (displayWidth(base) === width) return base;
  const clipped = truncateDisplayStart(path, width);
  const boundary = clipped.search(/[\\/]/u);
  return boundary > 0 && boundary < clipped.length - 1 ? '…' + clipped.slice(boundary) : clipped;
}
