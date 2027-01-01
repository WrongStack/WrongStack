import { LoomError } from '../errors.js';

export type LoomFunction = (...args: unknown[]) => unknown;

const MAX_REGEX_SOURCE = 256;
const MAX_REGEX_INPUT = 100_000;

export function toText(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value);
}

function asList(value: unknown): unknown[] {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : [value];
}

function len(value: unknown): number {
  if (typeof value === 'string' || Array.isArray(value)) return value.length;
  if (value && typeof value === 'object') return Object.keys(value).length;
  return 0;
}

function contains(haystack: unknown, needle: unknown): boolean {
  if (typeof haystack === 'string') return haystack.includes(toText(needle));
  if (Array.isArray(haystack)) return haystack.some((item) => deepEqual(item, needle));
  if (haystack && typeof haystack === 'object') return Object.hasOwn(haystack, toText(needle));
  return false;
}

function matches(value: unknown, pattern: unknown, flags?: unknown): boolean {
  const source = toText(pattern);
  if (source.length > MAX_REGEX_SOURCE) {
    throw new LoomError(
      'expression',
      `matches(): pattern longer than ${MAX_REGEX_SOURCE} characters`,
    );
  }
  const flagText = toText(flags);
  if (!/^[imsu]*$/.test(flagText))
    throw new LoomError('expression', `matches(): unsupported flags '${flagText}'`);
  // Input is capped so a pathological pattern cannot spin on unbounded text.
  return new RegExp(source, flagText).test(toText(value).slice(0, MAX_REGEX_INPUT));
}

function tail(value: unknown, lines?: unknown): string {
  const count = typeof lines === 'number' && lines > 0 ? Math.floor(lines) : 50;
  const all = toText(value).split(/\r?\n/);
  const end = all.at(-1) === '' ? all.length - 1 : all.length;
  return all.slice(Math.max(0, end - count)).join('\n');
}

function head(value: unknown, lines?: unknown): string {
  const count = typeof lines === 'number' && lines > 0 ? Math.floor(lines) : 50;
  return toText(value).split(/\r?\n/).slice(0, count).join('\n');
}

export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') {
    // undefined and null compare equal so a missing field reads as null in guards.
    return (a === undefined || a === null) && (b === undefined || b === null);
  }
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, i) => deepEqual(item, b[i]));
  }
  const ak = Object.keys(a as object);
  const bk = Object.keys(b as object);
  return (
    ak.length === bk.length &&
    ak.every(
      (k) =>
        Object.hasOwn(b as object, k) &&
        deepEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]),
    )
  );
}

export const FUNCTIONS: Readonly<Record<string, LoomFunction>> = Object.freeze({
  len,
  contains,
  matches,
  tail,
  head,
  /** append(list, ...items): items that are lists are concatenated, others pushed. */
  append: (list: unknown, ...items: unknown[]) => {
    const out = [...asList(list)];
    for (const item of items) {
      if (item === undefined || item === null) continue;
      if (Array.isArray(item)) {
        for (const entry of item) out.push(entry);
      } else out.push(item);
    }
    return out;
  },
  merge: (...objects: unknown[]) => {
    const out: Record<string, unknown> = {};
    for (const obj of objects) {
      if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
        for (const [k, v] of Object.entries(obj)) {
          Object.defineProperty(out, k, {
            value: v,
            enumerable: true,
            writable: true,
            configurable: true,
          });
        }
      }
    }
    return out;
  },
  json: (value: unknown) => JSON.stringify(value ?? null, null, 2),
  default: (value: unknown, fallback: unknown) =>
    value === undefined || value === null || value === '' ? fallback : value,
  now: () => new Date().toISOString(),
  lower: (value: unknown) => toText(value).toLowerCase(),
  upper: (value: unknown) => toText(value).toUpperCase(),
  trim: (value: unknown) => toText(value).trim(),
  join: (list: unknown, sep?: unknown) =>
    asList(list)
      .map(toText)
      .join(sep === undefined ? ', ' : toText(sep)),
  keys: (value: unknown) =>
    value && typeof value === 'object' && !Array.isArray(value) ? Object.keys(value) : [],
  str: (value: unknown) => toText(value),
  num: (value: unknown) => {
    if (typeof value === 'number') return Number.isFinite(value) ? value : null;
    if (value === null || value === undefined) return null;
    const text = toText(value).trim();
    if (text === '') return null;
    const n = Number(text);
    return Number.isFinite(n) ? n : null;
  },
  first: (value: unknown) => asList(value)[0] ?? null,
  last: (value: unknown) => {
    const list = asList(value);
    return list.length ? list[list.length - 1] : null;
  },
  slice: (value: unknown, start: unknown, end?: unknown) => {
    const s = typeof start === 'number' ? start : 0;
    const e = typeof end === 'number' ? end : undefined;
    return typeof value === 'string' ? value.slice(s, e) : asList(value).slice(s, e);
  },
});

export function isKnownFunction(name: string): boolean {
  return Object.hasOwn(FUNCTIONS, name);
}
