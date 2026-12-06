import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { SubcommandDeps } from '../src/subcommands/contracts.js';
import { loomCmd } from '../src/subcommands/handlers/loom.js';

let root: string;
let out: string[];
let deps: SubcommandDeps;

beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), 'loom-lib-cli-'));
  const projectRoot = path.join(root, 'project');
  mkdirSync(projectRoot, { recursive: true });
  out = [];
  deps = {
    renderer: { write: (text: string) => void out.push(text) },
    paths: {
      globalRoot: path.join(root, 'home'),
      projectDir: path.join(root, 'home', 'projects', 'p'),
    },
    projectRoot,
    cwd: projectRoot,
    flags: {},
  } as unknown as SubcommandDeps;
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const text = () => out.join('');
const run = (args: string[], flags: Record<string, string | boolean> = {}) =>
  loomCmd(args, { ...deps, flags });

const pipeline = (id: string, cmd: string) =>
  `loom: 1\nid: ${id}\nnodes:\n  say: { type: check, run: "echo ${cmd}" }\nedges:\n  - say -> end.success\n`;

function file(name: string, body: string): string {
  writeFileSync(path.join(deps.projectRoot, name), body);
  return name;
}

describe('wstack loom library writes', () => {
  it('saves pinned to the version that was opened', async () => {
    file('a.yaml', pipeline('hello', 'one'));
    expect(await run(['save', 'hello'], { file: 'a.yaml', base: 'new', json: true })).toBe(0);
    const { hash } = JSON.parse(text().trim()) as { hash: string };
    expect(hash).toMatch(/^[0-9a-f]{16}$/);

    file('b.yaml', pipeline('hello', 'two'));
    out = [];
    expect(await run(['save', 'hello'], { file: 'b.yaml', base: 'new' })).toBe(2);
    expect(text()).toContain('changed since it was opened');
    expect(await run(['save', 'hello'], { file: 'b.yaml', base: hash })).toBe(0);
    out = [];
    // The first hash is stale now.
    expect(await run(['save', 'hello'], { file: 'a.yaml', base: hash })).toBe(2);
    // A pipeline with errors, or a mismatched id, is never written.
    file('bad.yaml', 'loom: 1\nid: other\nnodes:\n  x: { type: check }\n');
    expect(await run(['save', 'hello'], { file: 'bad.yaml' })).toBe(2);
    out = [];
    expect(await run(['show', 'user:hello'])).toBe(0);
    expect(text()).toContain('echo two');
  });

  it('deletes only with --yes and the hash it was shown', async () => {
    file('a.yaml', pipeline('gone', 'x'));
    await run(['save', 'gone'], { file: 'a.yaml', json: true });
    const { hash } = JSON.parse(text().trim()) as { hash: string };
    expect(await run(['delete', 'gone'])).toBe(1);
    expect(await run(['delete', 'gone'], { yes: true, expect: 'abc' })).toBe(2);
    expect(await run(['delete', 'gone'], { yes: true, expect: hash })).toBe(0);
    expect(existsSync(path.join(root, 'home', 'loom', 'pipelines', 'gone.loom.yaml'))).toBe(false);
    out = [];
    expect(await run(['history', 'gone'])).toBe(0);
    expect(text()).toContain(hash);
  });

  it('exports a bundle and imports it into the project after review', async () => {
    file('p.yaml', 'id: helper\ntools: [read]\n');
    await run(['save', 'helper'], { file: 'p.yaml', kind: 'profile' });
    file(
      'a.yaml',
      'loom: 1\nid: shared\nnodes:\n  work: { type: agent, profile: "user:helper", prompt: "do it" }\n  say: { type: check, run: "echo shared" }\nedges:\n  - work -> say -> end.success\n',
    );
    await run(['save', 'shared'], { file: 'a.yaml' });
    expect(await run(['export', 'shared'], { out: 'shared.loom.json' })).toBe(0);
    const bundle = JSON.parse(
      readFileSync(path.join(deps.projectRoot, 'shared.loom.json'), 'utf8'),
    );
    expect(bundle.items).toHaveLength(2);

    out = [];
    expect(await run(['import', 'shared.loom.json'], { tier: 'project' })).toBe(1);
    expect(text()).toMatch(/pipeline\s+shared\s+new/);
    expect(text()).toContain('shared.say: runs shell command: echo shared');
    expect(text()).toContain('profile user:helper');
    expect(text()).toContain('Not imported');
    expect(
      await run(['import', 'shared.loom.json'], { tier: 'project', yes: true, expect: 'nope' }),
    ).toBe(2);
    out = [];
    expect(
      await run(['import', 'shared.loom.json'], {
        tier: 'project',
        yes: true,
        expect: bundle.hash,
      }),
    ).toBe(0);
    expect(text()).toContain('Imported 2 item(s).');
    expect(text()).toContain('wstack loom trust shared');
    const saved = readFileSync(
      path.join(deps.projectRoot, '.wrongstack', 'loom', 'pipelines', 'shared.loom.yaml'),
      'utf8',
    );
    expect(saved).toContain('profile: "project:helper"');
  });

  it('trusts only the review that was shown', async () => {
    const dir = path.join(deps.projectRoot, '.wrongstack', 'loom', 'pipelines');
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, 'team.loom.yaml'), pipeline('team', 'ok'));
    expect(await run(['trust', 'team'], { yes: true, expect: 'deadbeefdeadbeef' })).toBe(2);
    expect(text()).toContain('changed since it was reviewed');
    out = [];
    expect(await run(['trusted'])).toBe(0);
    expect(text()).toContain('No project items are approved');
  });

  it('skips a failed node with a value and finishes the run', async () => {
    file(
      'gate.loom.yaml',
      `loom: 1
id: gate
nodes:
  gate: { type: check, run: "node -e \\"process.exit(1)\\"" }
  after: { type: check, run: "echo after-{{ gate.output.note }}" }
edges:
  - { from: gate, to: after, when: "gate.ok" }
  - { from: gate, to: end.failure, when: else }
  - after -> end.success
`,
    );
    expect(await run(['run', 'gate.loom.yaml'], { json: true })).toBe(1);
    const { runId } = JSON.parse(text().trim().split('\n').pop() as string) as { runId: string };
    out = [];
    expect(await run(['skip', runId], { value: 'not json' })).toBe(2);
    expect(await run(['skip', runId], { value: '{"note":"given"}' })).toBe(0);
    expect(text()).toContain(`Skipping 'gate' in ${runId}`);
    expect(text()).toContain('■ success');
  }, 60_000);
});
