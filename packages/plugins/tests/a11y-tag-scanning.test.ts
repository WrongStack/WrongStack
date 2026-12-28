/** The auditor reads tags the way JSX is written: arrow props, several lines, data-* attributes. */
import { afterEach, beforeEach, expect, it } from 'vitest';
import { auditFile } from '../src/accessibility-auditor/a11y-audit.js';
import { type TempProject, tempProject } from './helpers/plugin-host.js';

let project: TempProject;
beforeEach(() => {
  project = tempProject();
});
afterEach(() => project.remove());

const audit = async (text: string) => {
  project.put('a.tsx', text);
  return (await auditFile(`${project.root}/a.tsx`, project.root)).map((f) => [f.rule, f.line]);
};

it('reads past a `=>` inside an attribute (F3723)', async () => {
  expect(await audit('<input onChange={(e) => set(e)} aria-label="x" />')).toEqual([]);
  expect(await audit('<input title="a > b" />')).toEqual([]);
  expect(await audit('<button onClick={() => go()}></button>')).toEqual([
    ['missing-button-text', 1],
  ]);
  expect(await audit('<input onChange={() => { if (a > b) { c(); } }} />')).toEqual([
    ['missing-input-label', 1],
  ]);
});

it('audits a tag written over several lines, on the line it starts (F3724)', async () => {
  expect(await audit('<div>\n  <img\n    src="a.png"\n  />\n</div>')).toEqual([['missing-alt', 2]]);
  expect(await audit('<img\r\n  src="a.png"\r\n  alt="Logo"\r\n/>')).toEqual([]);
  expect(await audit('<button\n  type="button"\n>\n  Save\n</button>')).toEqual([]);
  expect(await audit('<input\n  type="submit"\n/>')).toEqual([['missing-button-text', 1]]);
});

it('does not take data-type for the input type (F3725)', async () => {
  expect(await audit('<input data-type="hidden" type="text" />')).toEqual([
    ['missing-input-label', 1],
  ]);
  expect(await audit('<input data-type="text" type="hidden" />')).toEqual([]);
});

it('accepts a name that starts with a space, but not one that is only spaces (F3726)', async () => {
  expect(await audit('<input title=" Name" />')).toEqual([]);
  expect(await audit('<img src="a.png" alt=" Logo" />')).toEqual([]);
  expect(await audit('<input aria-label="  " />')).toEqual([['missing-input-label', 1]]);
});

it('survives a tag that never closes', async () => {
  expect(await audit('<img src="a.png"\n<input title="x" />')).toEqual([]);
  expect(await audit('<img '.repeat(20_000))).toEqual([]);
  const started = performance.now();
  expect(await audit('<button>'.repeat(60_000))).toEqual([]);
  expect(performance.now() - started).toBeLessThan(2000);
});
