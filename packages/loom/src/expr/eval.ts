import { LoomError } from '../errors.js';
import { deepEqual, FUNCTIONS, toText } from './functions.js';
import { type Expr, parseExpression } from './parser.js';

export type Scope = Readonly<Record<string, unknown>>;

/** Property names that must never be read through an expression. */
const BLOCKED_KEYS = new Set(['__proto__', 'prototype', 'constructor']);

function readProperty(obj: unknown, key: string): unknown {
  if (BLOCKED_KEYS.has(key)) return undefined;
  if (obj === null || obj === undefined) return undefined;
  if (typeof obj === 'string') {
    if (key === 'length') return obj.length;
    if (key.trim() === '') return undefined;
    const idx = Number(key);
    if (!Number.isInteger(idx)) return undefined;
    return obj.charAt(idx < 0 ? obj.length + idx : idx) || undefined;
  }
  if (Array.isArray(obj)) {
    if (key === 'length') return obj.length;
    if (key.trim() === '') return undefined;
    const idx = Number(key);
    if (!Number.isInteger(idx)) return undefined;
    return obj[idx < 0 ? obj.length + idx : idx];
  }
  if (typeof obj === 'object' && Object.hasOwn(obj, key)) {
    return (obj as Record<string, unknown>)[key];
  }
  return undefined;
}

export function truthy(value: unknown): boolean {
  if (Array.isArray(value)) return value.length > 0;
  return Boolean(value);
}

function compare(op: string, a: unknown, b: unknown): boolean {
  const bothStrings = typeof a === 'string' && typeof b === 'string';
  const left = bothStrings ? a : Number(a);
  const right = bothStrings ? b : Number(b);
  if (!bothStrings && (Number.isNaN(left) || Number.isNaN(right))) return false;
  switch (op) {
    case '<':
      return left < right;
    case '<=':
      return left <= right;
    case '>':
      return left > right;
    default:
      return left >= right;
  }
}

function arithmetic(op: string, a: unknown, b: unknown): unknown {
  if (op === '+') {
    if (typeof a === 'number' && typeof b === 'number') return a + b;
    if (Array.isArray(a)) return [...a, ...(Array.isArray(b) ? b : [b])];
    return toText(a) + toText(b);
  }
  const x = Number(a);
  const y = Number(b);
  if (Number.isNaN(x) || Number.isNaN(y)) return null;
  if (op === '-') return x - y;
  if (op === '*') return x * y;
  if (y === 0) return null;
  return op === '/' ? x / y : x % y;
}

export function evaluate(expr: Expr, scope: Scope): unknown {
  switch (expr.t) {
    case 'lit':
      return expr.v;
    case 'id':
      return readProperty(scope, expr.name);
    case 'member':
      return readProperty(evaluate(expr.obj, scope), expr.key);
    case 'index':
      return readProperty(evaluate(expr.obj, scope), toText(evaluate(expr.index, scope)));
    case 'array':
      return expr.items.map((item) => evaluate(item, scope));
    case 'call': {
      // Own keys only: FUNCTIONS is a plain object, so `toString`, `constructor`
      // and the rest of Object.prototype would otherwise resolve and run.
      const fn = Object.hasOwn(FUNCTIONS, expr.fn) ? FUNCTIONS[expr.fn] : undefined;
      if (!fn) throw new LoomError('expression', `Unknown function '${expr.fn}'`);
      return fn(...expr.args.map((arg) => evaluate(arg, scope)));
    }
    case 'unary': {
      const value = evaluate(expr.arg, scope);
      if (expr.op === '!') return !truthy(value);
      const n = Number(value);
      return Number.isNaN(n) ? null : -n;
    }
    case 'cond':
      return truthy(evaluate(expr.test, scope))
        ? evaluate(expr.then, scope)
        : evaluate(expr.else, scope);
    case 'bin': {
      if (expr.op === '&&') {
        const left = evaluate(expr.left, scope);
        return truthy(left) ? evaluate(expr.right, scope) : left;
      }
      if (expr.op === '||') {
        const left = evaluate(expr.left, scope);
        return truthy(left) ? left : evaluate(expr.right, scope);
      }
      const a = evaluate(expr.left, scope);
      const b = evaluate(expr.right, scope);
      if (expr.op === '==') return deepEqual(a, b);
      if (expr.op === '!=') return !deepEqual(a, b);
      if (expr.op === '<' || expr.op === '<=' || expr.op === '>' || expr.op === '>=') {
        return compare(expr.op, a, b);
      }
      return arithmetic(expr.op, a, b);
    }
  }
}

export function evaluateSource(source: string, scope: Scope): unknown {
  return evaluate(parseExpression(source), scope);
}
