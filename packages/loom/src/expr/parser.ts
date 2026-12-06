import { LoomError } from '../errors.js';
import { type Token, tokenize } from './lexer.js';

export type Expr =
  | { t: 'lit'; v: unknown }
  | { t: 'id'; name: string }
  | { t: 'member'; obj: Expr; key: string }
  | { t: 'index'; obj: Expr; index: Expr }
  | { t: 'call'; fn: string; args: Expr[] }
  | { t: 'unary'; op: '!' | '-'; arg: Expr }
  | { t: 'bin'; op: string; left: Expr; right: Expr }
  | { t: 'cond'; test: Expr; then: Expr; else: Expr }
  | { t: 'array'; items: Expr[] };

const MAX_DEPTH = 64;

class Parser {
  private i = 0;
  private depth = 0;
  constructor(
    private readonly tokens: Token[],
    private readonly source: string,
  ) {}

  private peek(): Token {
    return this.tokens[this.i] as Token;
  }

  private next(): Token {
    const tok = this.tokens[this.i] as Token;
    this.i += 1;
    return tok;
  }

  private isOp(value: string): boolean {
    const tok = this.peek();
    return tok.kind === 'op' && tok.value === value;
  }

  private expectOp(value: string): void {
    const tok = this.next();
    if (tok.kind !== 'op' || tok.value !== value) {
      throw this.fail(`Expected '${value}'`, tok);
    }
  }

  private fail(message: string, tok: Token): LoomError {
    const found = tok.kind === 'eof' ? 'end of expression' : `'${tok.value}'`;
    return new LoomError(
      'expression',
      `${message} at ${tok.pos}, found ${found} in: ${this.source}`,
    );
  }

  parse(): Expr {
    const expr = this.ternary();
    const tok = this.peek();
    if (tok.kind !== 'eof') throw this.fail('Unexpected token', tok);
    return expr;
  }

  private enter(): void {
    this.depth += 1;
    if (this.depth > MAX_DEPTH) throw this.fail('Expression nested too deeply', this.peek());
  }

  private ternary(): Expr {
    this.enter();
    const test = this.or();
    let result = test;
    if (this.isOp('?')) {
      this.next();
      const then = this.ternary();
      this.expectOp(':');
      const otherwise = this.ternary();
      result = { t: 'cond', test, then, else: otherwise };
    }
    this.depth -= 1;
    return result;
  }

  private binary(next: () => Expr, ops: readonly string[]): Expr {
    let left = next();
    for (;;) {
      const tok = this.peek();
      if (tok.kind !== 'op' || !ops.includes(tok.value)) return left;
      this.next();
      const right = next();
      left = { t: 'bin', op: tok.value, left, right };
    }
  }

  private or(): Expr {
    return this.binary(() => this.and(), ['||']);
  }
  private and(): Expr {
    return this.binary(() => this.equality(), ['&&']);
  }
  private equality(): Expr {
    return this.binary(() => this.comparison(), ['==', '!=']);
  }
  private comparison(): Expr {
    return this.binary(() => this.additive(), ['<', '<=', '>', '>=']);
  }
  private additive(): Expr {
    return this.binary(() => this.multiplicative(), ['+', '-']);
  }
  private multiplicative(): Expr {
    return this.binary(() => this.unary(), ['*', '/', '%']);
  }

  private unary(): Expr {
    if (this.isOp('!') || this.isOp('-')) {
      const op = this.next().value as '!' | '-';
      this.enter();
      const arg = this.unary();
      this.depth -= 1;
      return { t: 'unary', op, arg };
    }
    return this.postfix();
  }

  private postfix(): Expr {
    let expr = this.primary();
    for (;;) {
      if (this.isOp('.')) {
        this.next();
        const tok = this.next();
        if (tok.kind !== 'ident' && tok.kind !== 'num')
          throw this.fail('Expected property name', tok);
        expr = { t: 'member', obj: expr, key: tok.value };
        continue;
      }
      if (this.isOp('[')) {
        this.next();
        const index = this.ternary();
        this.expectOp(']');
        expr = { t: 'index', obj: expr, index };
        continue;
      }
      return expr;
    }
  }

  private args(close: string): Expr[] {
    const items: Expr[] = [];
    if (this.isOp(close)) {
      this.next();
      return items;
    }
    for (;;) {
      items.push(this.ternary());
      if (this.isOp(',')) {
        this.next();
        continue;
      }
      this.expectOp(close);
      return items;
    }
  }

  private primary(): Expr {
    const tok = this.next();
    if (tok.kind === 'num') return { t: 'lit', v: Number(tok.value) };
    if (tok.kind === 'str') return { t: 'lit', v: tok.value };
    if (tok.kind === 'ident') {
      if (tok.value === 'true') return { t: 'lit', v: true };
      if (tok.value === 'false') return { t: 'lit', v: false };
      if (tok.value === 'null') return { t: 'lit', v: null };
      if (this.isOp('(')) {
        this.next();
        return { t: 'call', fn: tok.value, args: this.args(')') };
      }
      return { t: 'id', name: tok.value };
    }
    if (tok.kind === 'op' && tok.value === '(') {
      const inner = this.ternary();
      this.expectOp(')');
      return inner;
    }
    if (tok.kind === 'op' && tok.value === '[') {
      return { t: 'array', items: this.args(']') };
    }
    throw this.fail('Unexpected token', tok);
  }
}

const cache = new Map<string, Expr>();
const CACHE_LIMIT = 2048;

export function parseExpression(source: string): Expr {
  const hit = cache.get(source);
  if (hit) return hit;
  const expr = new Parser(tokenize(source), source).parse();
  if (cache.size >= CACHE_LIMIT) cache.clear();
  cache.set(source, expr);
  return expr;
}

/** Root identifiers an expression reads (used for validation and stall fingerprints). */
export function referencedRoots(expr: Expr, out = new Set<string>()): Set<string> {
  switch (expr.t) {
    case 'id':
      out.add(expr.name);
      break;
    case 'member':
      referencedRoots(expr.obj, out);
      break;
    case 'index':
      referencedRoots(expr.obj, out);
      referencedRoots(expr.index, out);
      break;
    case 'call':
      for (const arg of expr.args) referencedRoots(arg, out);
      break;
    case 'unary':
      referencedRoots(expr.arg, out);
      break;
    case 'bin':
      referencedRoots(expr.left, out);
      referencedRoots(expr.right, out);
      break;
    case 'cond':
      referencedRoots(expr.test, out);
      referencedRoots(expr.then, out);
      referencedRoots(expr.else, out);
      break;
    case 'array':
      for (const item of expr.items) referencedRoots(item, out);
      break;
    case 'lit':
      break;
  }
  return out;
}

/** Function names an expression calls. */
export function referencedFunctions(expr: Expr, out = new Set<string>()): Set<string> {
  const visit = (e: Expr): void => {
    if (e.t === 'call') {
      out.add(e.fn);
      for (const arg of e.args) visit(arg);
    } else if (e.t === 'member') visit(e.obj);
    else if (e.t === 'index') {
      visit(e.obj);
      visit(e.index);
    } else if (e.t === 'unary') visit(e.arg);
    else if (e.t === 'bin') {
      visit(e.left);
      visit(e.right);
    } else if (e.t === 'cond') {
      visit(e.test);
      visit(e.then);
      visit(e.else);
    } else if (e.t === 'array') for (const item of e.items) visit(item);
  };
  visit(expr);
  return out;
}
