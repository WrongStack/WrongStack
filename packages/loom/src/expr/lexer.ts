import { LoomError } from '../errors.js';

export type TokenKind = 'num' | 'str' | 'ident' | 'op' | 'eof';

export interface Token {
  kind: TokenKind;
  value: string;
  pos: number;
}

const MAX_EXPRESSION_LENGTH = 4096;

/** Longest first so `==` is not read as `=`. */
const OPERATORS = [
  '&&',
  '||',
  '==',
  '!=',
  '<=',
  '>=',
  '<',
  '>',
  '!',
  '+',
  '-',
  '*',
  '/',
  '%',
  '?',
  ':',
  '.',
  ',',
  '(',
  ')',
  '[',
  ']',
];

function isIdentStart(ch: string): boolean {
  return /[A-Za-z_$]/.test(ch);
}

function isIdentPart(ch: string): boolean {
  return /[A-Za-z0-9_$-]/.test(ch);
}

export function tokenize(source: string): Token[] {
  if (source.length > MAX_EXPRESSION_LENGTH) {
    throw new LoomError('expression', `Expression longer than ${MAX_EXPRESSION_LENGTH} characters`);
  }
  const tokens: Token[] = [];
  let i = 0;
  while (i < source.length) {
    const ch = source.charAt(i);
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    if (/[0-9]/.test(ch)) {
      const start = i;
      while (i < source.length && /[0-9]/.test(source.charAt(i))) i += 1;
      if (source.charAt(i) === '.' && /[0-9]/.test(source.charAt(i + 1))) {
        i += 1;
        while (i < source.length && /[0-9]/.test(source.charAt(i))) i += 1;
      }
      tokens.push({ kind: 'num', value: source.slice(start, i), pos: start });
      continue;
    }
    if (ch === "'" || ch === '"') {
      const start = i;
      i += 1;
      let out = '';
      let closed = false;
      while (i < source.length) {
        const c = source.charAt(i);
        if (c === '\\') {
          const next = source.charAt(i + 1);
          out += next === 'n' ? '\n' : next === 't' ? '\t' : next;
          i += 2;
          continue;
        }
        if (c === ch) {
          closed = true;
          i += 1;
          break;
        }
        out += c;
        i += 1;
      }
      if (!closed) throw new LoomError('expression', `Unterminated string at ${start}`);
      tokens.push({ kind: 'str', value: out, pos: start });
      continue;
    }
    if (isIdentStart(ch)) {
      const start = i;
      i += 1;
      // `-` is allowed inside identifiers (node ids like `unit-tests`) but a
      // trailing or spaced minus stays an operator: `a - b`, `a-1` reads as ident `a-1`.
      while (i < source.length && isIdentPart(source.charAt(i))) i += 1;
      let value = source.slice(start, i);
      while (value.endsWith('-')) {
        value = value.slice(0, -1);
        i -= 1;
      }
      tokens.push({ kind: 'ident', value, pos: start });
      continue;
    }
    const op = OPERATORS.find((candidate) => source.startsWith(candidate, i));
    if (!op) throw new LoomError('expression', `Unexpected character '${ch}' at ${i}`);
    tokens.push({ kind: 'op', value: op, pos: i });
    i += op.length;
  }
  tokens.push({ kind: 'eof', value: '', pos: source.length });
  return tokens;
}
