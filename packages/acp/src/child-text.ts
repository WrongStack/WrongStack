/** Keep a bounded text tail without starting on the low half of a surrogate pair. */
export function clipChildTextTail(value: string, max: number): string {
  if (value.length <= max) return value;
  let start = value.length - max;
  const first = value.charCodeAt(start);
  if (first >= 0xdc00 && first <= 0xdfff) start += 1;
  return value.slice(start);
}
