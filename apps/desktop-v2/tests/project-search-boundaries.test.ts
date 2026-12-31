import { expect, it } from 'vitest';
import { replaceAllMatches } from '../src/editor-find';
import { projectPath } from '../src/project-path';

it('normalize extended UNC roots and file names together (F4357)', () => {
  const read = (x: string) => projectPath(x, '\\\\host\\share\\repo');
  for (const [input, expected] of [
    ['//host/share/repo/a', 'a'],
    ['\\\\?\\UNC\\host\\share\\repo\\a', 'a'],
    ['\\\\?\\unc\\host\\share\\repo\\a', 'a'],
    ['//host/share/other/a', '//host/share/other/a'],
  ] as const)
    expect(read(input)).toBe(expected);
});

it('keep differently cased POSIX sibling directories distinct (F4358)', () => {
  const read = (x: string) => projectPath(x, '/home/src');
  for (const [input, expected] of [
    ['/home/src/a', 'a'],
    ['/home/Src/a', '/home/Src/a'],
    ['/home/srcX/a', '/home/srcX/a'],
    ['/home/src/b', 'b'],
  ] as const)
    expect(read(input)).toBe(expected);
});

it('strip all redundant trailing separators on project roots (F4359)', () => {
  const read = (x: string) => projectPath('C:/work/src/file.ts', x);
  for (const [input, expected] of [
    ['c:/work/', 'src/file.ts'],
    ['C:/work//', 'src/file.ts'],
    ['C:\\work\\\\\\', 'src/file.ts'],
    ['C:/dir', 'C:/work/src/file.ts'],
  ] as const)
    expect(read(input)).toBe(expected);
});

it('avoid slicing through a path segment when lowercasing expands a character (F4360)', () => {
  const read = (x: string) => projectPath(x, 'C:/İ');
  for (const [input, expected] of [
    ['C:/İ/a', 'a'],
    ['C:/i̇/a', 'C:/i̇/a'],
    ['c:/İ/b', 'b'],
    ['C:/item/b', 'C:/item/b'],
  ] as const)
    expect(read(input)).toBe(expected);
});

it('match final sigma in case-insensitive search (F4361)', () => {
  const read = (x: string) => replaceAllMatches(x, 'Σ', 'X', false).text;
  for (const [input, expected] of [
    ['Σ', 'X'],
    ['ΟΣ', 'ΟX'],
    ['ος', 'οX'],
    ['σς', 'XX'],
  ] as const)
    expect(read(input)).toBe(expected);
});
