import { expect, it } from 'vitest';

import { lineCommentMarker } from '../src/editor-comment';

import {
  indentLines,
  newlineWithIndent,
  outdentLines,
  replacementRange,
} from '../src/editor-indent';

import { deleteLines, smartHome, toggleBlockComment } from '../src/editor-language';

import { backspacePair, moveLines, pairEdit } from '../src/editor-pairs';

it('leave ordinary end-of-file deletion to the textarea (F4343)', () => {
  const read = (x: string) => backspacePair(x, x.length, x.length, true) === null;
  for (const [input, expected] of [
    ['(', true],
    ['🚀', true],
    ['z', true],
    ['é', true],
  ] as const)
    expect(read(input)).toBe(expected);
});

it('suppress automatic quotes after astral letters and digits (F4344)', () => {
  const read = (x: string) => pairEdit("'", x, x.length, x.length, true) === null;
  for (const [input, expected] of [
    ['a', true],
    ['𐐀', true],
    ['𝟙', true],
    [' ', false],
  ] as const)
    expect(read(input)).toBe(expected);
});

it('move the second line above an empty first line (F4345)', () => {
  const read = (x: string) => moveLines(x, x.indexOf('\n') + 1, x.indexOf('\n') + 1, 'up')?.text;
  for (const [input, expected] of [
    ['a\nb', 'b\na'],
    ['\nb', 'b\n'],
    ['\nb\nc', 'b\n\nc'],
    ['abc\nd', 'd\nabc'],
  ] as const)
    expect(read(input)).toBe(expected);
});

it('keep the selection inside the buffer on a move to EOF (F4346)', () => {
  const read = (x: string) =>
    (() => {
      const edit = moveLines(x, 0, 2, 'down')!;
      return edit.end <= edit.text.length;
    })();
  for (const [input, expected] of [
    ['a\nb\nc', true],
    ['a\nb', true],
    ['a\n', true],
    ['a\nabc', true],
  ] as const)
    expect(read(input)).toBe(expected);
});

it('delete the first empty line without retaining its newline (F4347)', () => {
  const read = (x: string) => deleteLines(x, 0, 0).text;
  for (const [input, expected] of [
    ['a\nb', 'b'],
    ['\nb', 'b'],
    ['\n', ''],
    ['\n\nc', '\nc'],
  ] as const)
    expect(read(input)).toBe(expected);
});

it('keep Home on the first empty line (F4348)', () => {
  const read = (x: string) => smartHome(x, 0);
  for (const [input, expected] of [
    ['a', 0],
    ['\nb', 0],
    ['\n  b', 0],
    ['  a', 2],
  ] as const)
    expect(read(input)).toBe(expected);
});

it('include a selected leading empty line exactly once (F4349)', () => {
  const read = (x: string) => toggleBlockComment(x, 0, x.length, ['/*', '*/']).text;
  for (const [input, expected] of [
    ['a', '/* a */'],
    ['\na', '/* \na */'],
    ['\n\nb', '/* \n\nb */'],
    ['ab', '/* ab */'],
  ] as const)
    expect(read(input)).toBe(expected);
});

it('retain a collapsed caret before the block opening (F4350)', () => {
  const read = (x: string) =>
    (() => {
      const edit = toggleBlockComment(x, 0, 0, ['/*', '*/']);
      return edit.end - edit.start;
    })();
  for (const [input, expected] of [
    ['/* x */', 0],
    ['x', 0],
    ['  x', 0],
    ['abc', 0],
  ] as const)
    expect(read(input)).toBe(expected);
});

it('keep indentation offsets when unwrapping block comments (F4351)', () => {
  const read = (x: string) => toggleBlockComment(x, 0, 0, ['/*', '*/']).start;
  for (const [input, expected] of [
    ['/* x */', 0],
    ['  /* x */', 0],
    ['\t/* x */', 0],
    ['/* a */', 0],
  ] as const)
    expect(read(input)).toBe(expected);
});

it('avoid selecting inserted spaces for an empty selection (F4352)', () => {
  const read = (x: string) =>
    (() => {
      const edit = indentLines(x, 0, 0, '  ');
      return edit.end - edit.start;
    })();
  for (const [input, expected] of [
    ['', 0],
    ['x', 0],
    ['y\nz', 0],
    ['  a', 0],
  ] as const)
    expect(read(input)).toBe(expected);
});

it('keep a selection endpoint in removed indentation at the correct line (F4353)', () => {
  const read = (x: string) => outdentLines(x, 0, 3, '  ').end;
  for (const [input, expected] of [
    ['a\n b', 2],
    ['a\n  b', 2],
    ['a\n    z', 2],
    ['a\nb', 3],
  ] as const)
    expect(read(input)).toBe(expected);
});

it('do not reopen a bracket from a previous line (F4354)', () => {
  const read = (x: string) => newlineWithIndent(x, x.length, x.length, '  ').text.slice(x.length);
  for (const [input, expected] of [
    ['a\n  ', '\n  '],
    ['{\n  ', '\n  '],
    ['[\n\t', '\n\t'],
    ['  {', '\n    '],
  ] as const)
    expect(read(input)).toBe(expected);
});

it('do not confuse unrelated dotfiles with environment files (F4355)', () => {
  const read = (x: string) => lineCommentMarker(x);
  for (const [input, expected] of [
    ['.env', '#'],
    ['.envoy.json', null],
    ['.envscript.ts', '//'],
    ['.env.local', '#'],
  ] as const)
    expect(read(input)).toBe(expected);
});

it('keep inserted characters intact when two emoji share a surrogate (F4356)', () => {
  const read = (x: string) => !/[\uD800-\uDFFF]/u.test(replacementRange('😀', x).insert);
  for (const [input, expected] of [
    ['a', true],
    ['🚀', true],
    ['😁', true],
    ['🌏', true],
  ] as const)
    expect(read(input)).toBe(expected);
});
