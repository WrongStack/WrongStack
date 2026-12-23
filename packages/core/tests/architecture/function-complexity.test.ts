import { describe, expect, it } from 'vitest';
import { measureFunctions } from '../../../../scripts/lib/function-complexity.js';

describe('function complexity report', () => {
  it('attributes branches to their own functions, not to the enclosing function', () => {
    const code = [
      'function outer(x: number) {',
      '  const inner = () => x ? 1 : 0;',
      '  if (x && inner()) return true;',
      '  return false;',
      '}',
    ].join('\r\n');
    expect(measureFunctions('example.ts', code)).toEqual([
      { file: 'example.ts', name: 'outer', line: 1, lines: 5, complexity: 3 },
      { file: 'example.ts', name: 'inner', line: 2, lines: 1, complexity: 2 },
    ]);
  });

  it('ignores declarations, comments and string contents', () => {
    expect(measureFunctions('empty.ts', 'declare function f(): void;')).toEqual([]);
    expect(
      measureFunctions('literal.ts', 'const say = () => "if (a || b)"; // while'),
    ).toMatchObject([{ name: 'say', complexity: 1 }]);
  });
});
