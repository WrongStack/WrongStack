import { describe, expect, it } from 'vitest';
import { evaluateSource, truthy } from '../src/expr/eval.js';
import { FUNCTIONS } from '../src/expr/functions.js';
import { tokenize } from '../src/expr/lexer.js';
import { parseExpression, referencedFunctions, referencedRoots } from '../src/expr/parser.js';
import { renderDeep, renderTemplate, renderText } from '../src/expr/template.js';

const scope = {
  inputs: { maxFix: 3, title: 'Fix login', tags: ['a', 'b'] },
  vars: { notes: ['x'] },
  review: { ok: true, output: { verdict: 'pass', issues: [] } },
  checks: { ok: false, output: { exitCode: 1, tail: 'line1\nline2\nline3' } },
  'unit-tests': { ok: true },
  run: { iter: 2 },
};

describe('expression evaluation', () => {
  it.each([
    ["review.output.verdict == 'pass'", true],
    ['checks.ok && review.ok', false],
    ['checks.ok || review.ok', true],
    ['!checks.ok', true],
    ['inputs.maxFix > run.iter', true],
    ['inputs.maxFix - run.iter', 1],
    ['inputs.maxFix * 2 + 1', 7],
    ['10 / 4', 2.5],
    ['10 % 4', 2],
    ['1 / 0', null],
    ['-inputs.maxFix', -3],
    ["'a' + 'b'", 'ab'],
    ['inputs.tags[1]', 'b'],
    ['inputs.tags[-1]', 'b'],
    ['inputs.title[0]', 'F'],
    ['inputs.title[-1]', 'n'],
    ['inputs.title[-3]', 'g'],
    ['inputs.title[99]', undefined],
    ['inputs.title.length', 9],
    ['inputs.tags.length', 2],
    ['missing.deep.path', undefined],
    ['missing == null', true],
    ['run.iter >= 2 ? "late" : "early"', 'late'],
    ['unit-tests.ok', true],
    ['[1, 2] == [1, 2]', true],
    ['inputs.title != "Fix login"', false],
    ["'b' > 'a'", true],
    ["'x' < 3", false],
    ['len(vars.notes) == 1', true],
    ['contains(inputs.tags, "a")', true],
    ['contains(inputs.title, "login")', true],
    ['matches(inputs.title, "^fix", "i")', true],
    ['inputs.constructor', undefined],
    ['inputs.__proto__', undefined],
    ['"\\n".length', 1],
    ['[1] + 2', [1, 2]],
    ['true && null', null],
  ])('%s', (source, expected) => {
    expect(evaluateSource(source, scope)).toEqual(expected);
  });

  it('treats empty lists as falsy', () => {
    expect(truthy([])).toBe(false);
    expect(truthy([0])).toBe(true);
  });

  it('rejects unknown functions, bad syntax and oversized input', () => {
    expect(() => evaluateSource('nope(1)', scope)).toThrow(/Unknown function/);
    expect(() => parseExpression('a ==')).toThrow(/end of expression/);
    expect(() => parseExpression('a b')).toThrow(/Unexpected token/);
    expect(() => tokenize('a # b')).toThrow(/Unexpected character/);
    expect(() => tokenize("'open")).toThrow(/Unterminated/);
    expect(() => tokenize('x'.repeat(5000))).toThrow(/longer than/);
    expect(() => parseExpression(`${'('.repeat(80)}1${')'.repeat(80)}`)).toThrow(
      /nested too deeply/,
    );
    expect(() => evaluateSource(`matches("a", "${'a'.repeat(300)}")`, scope)).toThrow(
      /pattern longer/,
    );
    expect(() => evaluateSource('matches("a", "a", "g")', scope)).toThrow(/unsupported flags/);
  });

  it('reports referenced roots and functions', () => {
    const expr = parseExpression('len(review.output.issues) > 0 && checks.ok == inputs.x[vars.i]');
    expect([...referencedRoots(expr)].sort()).toEqual(['checks', 'inputs', 'review', 'vars']);
    expect([...referencedFunctions(expr)]).toEqual(['len']);
  });
});

describe('functions', () => {
  it('append flattens lists and skips nulls', () => {
    expect(FUNCTIONS['append']?.(['a'], ['b', 'c'], null, 'd')).toEqual(['a', 'b', 'c', 'd']);
    expect(FUNCTIONS['append']?.(undefined, 'a')).toEqual(['a']);
  });
  it('tail/head/join/default/merge', () => {
    expect(FUNCTIONS['tail']?.('1\n2\n3', 2)).toBe('2\n3');
    expect(FUNCTIONS['head']?.('1\n2\n3', 1)).toBe('1');
    expect(FUNCTIONS['join']?.(['a', 1], '|')).toBe('a|1');
    expect(FUNCTIONS['default']?.('', 'x')).toBe('x');
    expect(FUNCTIONS['merge']?.({ a: 1 }, { b: 2 }, null)).toEqual({ a: 1, b: 2 });
    expect(FUNCTIONS['num']?.('4')).toBe(4);
    expect(FUNCTIONS['num']?.('x')).toBeNull();
    expect(FUNCTIONS['keys']?.({ a: 1 })).toEqual(['a']);
    expect(FUNCTIONS['last']?.([1, 2])).toBe(2);
    expect(FUNCTIONS['slice']?.('abcd', 1, 3)).toBe('bc');
  });
  it('Object.prototype members are unknown functions, not callable', () => {
    // Trigger config inputs are rendered without validation, so the evaluator
    // itself must refuse inherited names the validator already rejects.
    for (const name of ['toString', 'constructor', 'hasOwnProperty', 'valueOf']) {
      expect(() => evaluateSource(`${name}('x')`, {})).toThrow(`Unknown function '${name}'`);
    }
    expect(() => renderDeep({ v: '{{ toString(firedAt) }}' }, { firedAt: 'now' })).toThrow(
      "Unknown function 'toString'",
    );
  });
});

describe('templates', () => {
  it('returns the raw value for a single placeholder', () => {
    expect(renderTemplate('{{ inputs.maxFix }}', scope)).toBe(3);
    expect(renderTemplate('  {{ inputs.tags }} ', scope)).toEqual(['a', 'b']);
  });
  it('interpolates text and renders objects as JSON', () => {
    expect(renderText('Task: {{ inputs.title }} ({{ run.iter }})', scope)).toBe(
      'Task: Fix login (2)',
    );
    expect(renderText('{{ review.output }}!', scope)).toContain('"verdict": "pass"');
    expect(renderText('{{ missing }}-', scope)).toBe('-');
  });
  it('renders nested structures', () => {
    expect(renderDeep({ a: ['{{ run.iter }}'], b: 'plain', c: 1 }, scope)).toEqual({
      a: [2],
      b: 'plain',
      c: 1,
    });
  });
});
