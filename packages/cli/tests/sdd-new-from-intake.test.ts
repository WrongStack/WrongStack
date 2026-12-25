import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { ensureProjectIdentity, resolveWstackPaths } from '@wrongstack/core/utils';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildIntakeCommand } from '../src/slash-commands/intake.js';
import { buildSddCommand } from '../src/slash-commands/sdd.js';

let root: string;
let home: string;

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'sdd-from-intake-'));
  home = await fs.mkdtemp(path.join(os.tmpdir(), 'sdd-from-intake-home-'));
  await ensureProjectIdentity(root);
});

afterEach(async () => {
  await sdd('cancel');
  for (const dir of [root, home])
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const options = () => ({
  sddSessionTransport: 'legacy-file',
  projectRoot: root,
  context: { projectRoot: root, meta: {} },
  paths: resolveWstackPaths({ projectRoot: root, globalRoot: path.join(home, '.wrongstack') }),
});
const intake = (args: string) => buildIntakeCommand(options() as never).run(args);
const sdd = (args: string) => buildSddCommand(options() as never).run(args, {} as never);

describe('/sdd new --from', () => {
  it('starts the interview from the record /intake printed', async () => {
    const recorded = (await intake('Add email-based password reset for customers.'))?.message ?? '';
    const id = recorded.match(/reqi_\w+/)?.[0];
    expect(recorded).toContain(`/sdd new --from ${id}`);
    const file = path.join(options().paths.projectRequirementIntakes, `${id}.json`);
    const record = JSON.parse(await fs.readFile(file, 'utf8')) as Record<string, unknown>;
    await fs.writeFile(file, JSON.stringify({ ...record, constraints: ['Must not require SMS'] }));

    const result = await sdd(`new --from ${id}`);
    expect(result?.message).toContain(`Requirement: ${id}`);
    expect(result?.runText).toContain('Add email-based password reset for customers.');
    expect(result?.runText).toContain('Constraint: Must not require SMS');
  }, 20_000);

  it('takes the newest submitted record without an id', async () => {
    await intake('Export the audit log as CSV.');
    const result = await sdd('new --from');
    expect(result?.runText).toContain('Export the audit log as CSV.');
  }, 20_000);

  it('says so when there is no such record, and starts nothing', async () => {
    expect((await sdd('new --from'))?.message).toContain('No submitted requirement');
    const missing = await sdd('new --from reqi_missing');
    expect(missing?.message).toContain('reqi_missing was not found');
    expect(missing?.runText).toBeUndefined();
  }, 20_000);
});
