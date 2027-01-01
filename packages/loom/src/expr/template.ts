import { evaluateSource, type Scope } from './eval.js';
import { toText } from './functions.js';

const PLACEHOLDER = /\{\{([\s\S]*?)\}\}/g;
const WHOLE = /^\s*\{\{([\s\S]*?)\}\}\s*$/;

/** Expressions inside a template string, in order. */
export function templateExpressions(text: string): string[] {
  const out: string[] = [];
  for (const match of text.matchAll(PLACEHOLDER)) out.push((match[1] ?? '').trim());
  return out;
}

export function hasTemplate(text: string): boolean {
  return text.includes('{{');
}

/**
 * Render a template. A string that is exactly one `{{ expr }}` returns the raw
 * value (so `{{ inputs.maxFix }}` stays a number); anything else interpolates
 * text, with objects rendered as JSON.
 */
export function renderTemplate(text: string, scope: Scope): unknown {
  const whole = WHOLE.exec(text);
  if (whole && templateExpressions(text).length === 1) {
    return evaluateSource((whole[1] ?? '').trim(), scope);
  }
  return text.replace(PLACEHOLDER, (_m, expr: string) => {
    const value = evaluateSource(expr.trim(), scope);
    return typeof value === 'object' && value !== null
      ? JSON.stringify(value, null, 2)
      : toText(value);
  });
}

export function renderText(text: string, scope: Scope): string {
  return toText(renderTemplate(text, scope));
}

/** Render every string leaf of a value (objects and arrays are walked). */
export function renderDeep(value: unknown, scope: Scope): unknown {
  if (typeof value === 'string') return hasTemplate(value) ? renderTemplate(value, scope) : value;
  if (Array.isArray(value)) return value.map((item) => renderDeep(item, scope));
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      Object.defineProperty(out, key, {
        value: renderDeep(item, scope),
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
    return out;
  }
  return value;
}
