/** Characters after which a `/` starts a regular expression, not a division. */
const BEFORE_REGEX = /(?:^|[(,=:[!&|?{};+*%<>~^\n]|\b(?:return|typeof|case|in|of))\s*$/;

/** Index just past the string, template or regex literal that starts at `start`. */
function literalEnd(source: string, start: number): number {
  const quote = source[start]!;
  let inClass = false;
  for (let i = start + 1; i < source.length; i++) {
    const ch = source[i]!;
    if (ch === '\\') i++;
    // Only a template spans lines. An unpaired quote (JSX text: `Don't`) ends here.
    else if (ch === '\n' && quote !== '`') return i;
    else if (quote === '/' && ch === '[') inClass = true;
    else if (quote === '/' && ch === ']') inClass = false;
    else if (ch === quote && !inClass) return i + 1;
    else if (quote === '`' && ch === '$' && source[i + 1] === '{') {
      let depth = 1;
      for (i += 2; i < source.length && depth > 0; i++) {
        const inner = source[i]!;
        if (inner === '{') depth++;
        else if (inner === '}') depth--;
        else if (inner === '"' || inner === "'" || inner === '`') i = literalEnd(source, i) - 1;
      }
      i--;
    }
  }
  return source.length;
}

/**
 * JavaScript/TypeScript source with every comment replaced by spaces. Line
 * breaks stay, so offsets and line numbers still point into the original.
 * Comment markers inside a string, template or regex are left alone.
 */
export function blankComments(source: string): string {
  let out = '';
  let copied = 0;
  const lastClose = source.lastIndexOf('*/');
  let i = 0;
  while (i < source.length) {
    const ch = source[i]!;
    if (ch === '"' || ch === "'" || ch === '`') {
      i = literalEnd(source, i);
      continue;
    }
    if (ch !== '/') {
      i++;
      continue;
    }
    const next = source[i + 1];
    let end = -1;
    if (next === '/') {
      end = source.indexOf('\n', i);
      if (end === -1) end = source.length;
    } else if (next === '*') {
      // An opener nothing closes is not a comment; do not search for each one.
      end = lastClose < i + 2 ? -1 : source.indexOf('*/', i + 2) + 2;
    } else if (BEFORE_REGEX.test(source.slice(Math.max(0, i - 24), i))) {
      i = literalEnd(source, i);
      continue;
    }
    if (end === -1) {
      i++;
      continue;
    }
    out += source.slice(copied, i) + source.slice(i, end).replace(/[^\r\n]/g, ' ');
    copied = end;
    i = end;
  }
  return out + source.slice(copied);
}
