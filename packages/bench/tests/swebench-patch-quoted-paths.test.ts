import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  extractModelPatch,
  extractPatchPaths,
  filterPatchExcludingPaths,
} from '../src/suites/swebench-patch.js';

let dir: string;
const git = (...args: string[]) => execFileSync('git', args, { cwd: dir, encoding: 'utf8' });
const write = (name: string, text: string) => fs.writeFileSync(path.join(dir, name), text);
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'swe-quoted-'));
  git('init', '-q');
  for (const [key, value] of [
    ['user.name', 't'],
    ['user.email', 't@test.invalid'],
    ['core.autocrlf', 'false'],
    ['core.quotePath', 'true'],
  ])
    git('config', key as string, value as string);
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('paths that git quotes', () => {
  it('keeps the fix and drops the held-out test in non-ASCII files', async () => {
    fs.mkdirSync(path.join(dir, 'src'));
    fs.mkdirSync(path.join(dir, 'tests'));
    write('src/é.py', 'old\n');
    write('tests/ü.py', 'old\n');
    git('add', '-A');
    git('commit', '-qm', 'base');
    write('tests/ü.py', 'held out\n');
    const testPatch = git('diff');
    write('.gitignore', '.wrongstack/\n');
    write('src/é.py', 'the fix\n');
    write('tests/ü.py', 'model test edit\n');
    const patch = await extractModelPatch({ workdir: dir, testPatch, timeoutMs: 20_000 });
    expect(patch).toContain('+the fix');
    expect(patch).not.toContain('model test edit');
    expect(patch).not.toContain('.gitignore');
    git('reset', '-q', '--hard');
    execFileSync('git', ['apply', '--check'], { cwd: dir, input: patch });
  });

  it('decodes octal bytes, escapes and a header with one quoted side', () => {
    const patch = [
      'diff --git "a/\\304\\237 b.py" "b/\\304\\237 b.py"',
      '--- "a/\\304\\237 b.py"',
      '+++ "b/\\304\\237 b.py"',
      'diff --git a/plain.py "b/q\\"\\t\\\\.py"',
      '',
    ].join('\n');
    expect([...extractPatchPaths(patch)].sort()).toEqual(['plain.py', 'q"\t\\.py', 'ğ b.py']);
    expect(filterPatchExcludingPaths(patch, new Set(['ğ b.py']))).toBe(
      'diff --git a/plain.py "b/q\\"\\t\\\\.py"\n',
    );
  });
});
