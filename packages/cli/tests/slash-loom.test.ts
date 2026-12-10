import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildLoomCommand, parseSlashArgs } from '../src/slash-commands/loom.js';

let root: string;
let command: ReturnType<typeof buildLoomCommand>;

beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), 'slash-loom-'));
  const projectRoot = path.join(root, 'project');
  mkdirSync(projectRoot, { recursive: true });
  command = buildLoomCommand({
    paths: { globalRoot: path.join(root, 'home'), projectDir: path.join(root, 'home', 'p') },
    projectRoot,
    cwd: projectRoot,
  } as never);
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const run = async (args: string) =>
  ((await command.run(args, {} as never)) as { message: string }).message;

describe('/loom', () => {
  it('parses flags the way the CLI does', () => {
    expect(parseSlashArgs('retry lr_1 --node build --json')).toEqual({
      positional: ['retry', 'lr_1'],
      flags: { node: 'build', json: true },
    });
  });

  it('parses quoted values with spaces the way a shell would', () => {
    expect(parseSlashArgs(`run demo --inputs-json '{"a": 1}'`)).toEqual({
      positional: ['run', 'demo'],
      flags: { 'inputs-json': '{"a": 1}' },
    });
    expect(parseSlashArgs('run demo topic="two words"')).toEqual({
      positional: ['run', 'demo', 'topic=two words'],
      flags: {},
    });
    expect(parseSlashArgs("note 'it''s'")).toEqual({
      positional: ['note', 'its'],
      flags: {},
    });
  });

  it('answers reads in place', async () => {
    expect(await run('list pipelines')).toContain('implement-review');
    expect(await run('runs')).toBe('No Loom runs in this project yet.');
    expect(await run('pending')).toContain('No approvals are waiting.');
  });

  it('never takes tool grants from slash text', async () => {
    expect(await run('run implement-review --allow fs.write')).toMatch(/does not take --allow/);
  });

  it('shows help for an unknown verb', async () => {
    expect(await run('explode')).toMatch(/^Usage: \/loom/);
  });
});
