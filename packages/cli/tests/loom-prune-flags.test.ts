import { mkdtempSync, rmSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { parseArgs } from '../src/arg-parser.js';
import type { SubcommandDeps } from '../src/subcommands/contracts.js';
import { loomCmd } from '../src/subcommands/handlers/loom.js';

let root: string;
beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), 'loom-prune-'));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

/** `wstack loom prune …` through the real argv parser; without --yes it only prints the plan. */
async function prune(...argv: string[]) {
  const parsed = parseArgs(['loom', 'prune', ...argv, '--json']);
  const out: string[] = [];
  const code = await loomCmd(parsed.positional.slice(1), {
    renderer: { write: (text: string) => void out.push(text) },
    paths: { globalRoot: path.join(root, 'home'), projectDir: path.join(root, 'home', 'p') },
    projectRoot: root,
    cwd: root,
    flags: parsed.flags,
  } as unknown as SubcommandDeps);
  return { code, text: out.join('') };
}

it('keeps the number of runs given as `--keep <n>`, not one', async () => {
  // `--keep` is a switch for `wstack remote`, so the parser leaves the number behind.
  for (const argv of [['--keep', '5'], ['--keep=5'], ['--days', '3', '--keep', '5']]) {
    const { code, text } = await prune(...argv);
    expect(code).toBe(0);
    expect(JSON.parse(text)).toMatchObject({ dryRun: true, keep: 5 });
  }
  expect(JSON.parse((await prune()).text)).toMatchObject({ keep: 20 });
  expect(JSON.parse((await prune('--keep', '0', '--days', '0')).text)).toMatchObject({ keep: 0 });
});

it('refuses a retention flag without a usable number', async () => {
  for (const argv of [['--keep'], ['--keep='], ['--days'], ['--days='], ['--keep', 'all']]) {
    expect((await prune(...argv)).code, argv.join(' ')).toBe(2);
  }
  expect((await prune('5')).code, 'a number that belongs to no flag').toBe(2);
});
