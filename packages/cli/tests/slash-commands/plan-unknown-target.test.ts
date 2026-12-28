import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildPlanCommand } from '../../src/slash-commands/plan.js';

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'plan-unknown-target-'));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

describe('/plan with a target that matches nothing (F3711)', () => {
  it.each(['start', 'progress', 'done', 'complete'])('%s says so', async (verb) => {
    const planPath = join(dir, 'plan.json');
    const command = buildPlanCommand({ planPath } as never);
    const run = async (args: string) =>
      ((await command.run(args, {} as never)) as { message: string }).message;
    await run('add Ship it');
    const before = JSON.parse(await readFile(planPath, 'utf8'));
    expect(await run(`${verb} 99`)).toBe('No plan item matched "99".');
    expect(JSON.parse(await run(`${verb} 99 --json`))).toMatchObject({
      ok: false,
      error: { code: 'item_not_found' },
    });
    expect(JSON.parse(await readFile(planPath, 'utf8')).items).toEqual(before.items);
    expect(JSON.parse(await run(`${verb} 1 --json`))).toMatchObject({ ok: true });
  });
});
