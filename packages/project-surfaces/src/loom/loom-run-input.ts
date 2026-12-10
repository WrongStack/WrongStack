import type { LoomInputView } from '@wrongstack/webui-protocol';

export const INVALID_INPUT = Symbol('invalid input');

/** Match the pipeline's input types before serializing a start request. */
export function inputValue(input: LoomInputView, raw: string | boolean): unknown {
  if (input.type === 'boolean') return raw === true;
  const text = String(raw);
  if (input.type === 'integer' || input.type === 'number') {
    if (!text.trim()) return undefined;
    const number = Number(text);
    return Number.isFinite(number) && (input.type !== 'integer' || Number.isInteger(number))
      ? number
      : INVALID_INPUT;
  }
  if (input.type === 'object' || input.type === 'array') {
    if (!text.trim()) return undefined;
    try {
      const value: unknown = JSON.parse(text);
      const matches =
        input.type === 'array'
          ? Array.isArray(value)
          : value !== null && typeof value === 'object' && !Array.isArray(value);
      return matches ? value : INVALID_INPUT;
    } catch {
      return INVALID_INPUT;
    }
  }
  return text === '' ? undefined : text;
}
