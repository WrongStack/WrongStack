import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  promises as fsp,
  rmSync,
  writeFileSync,
} from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { SubcommandDeps } from '../src/subcommands/contracts.js';
import { loomCmd } from '../src/subcommands/handlers/loom.js';

const FAKE_WSTACK = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../loom/tests/fixtures/fake-wstack.mjs',
);

let root: string;
let out: string[];
let deps: SubcommandDeps;
const savedEnv = { ...process.env };

beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), 'loom-cli-'));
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
  process.env['WRONGSTACK_LOOM_WSTACK'] = FAKE_WSTACK;
  process.env['FAKE_WSTACK_STRUCTURED'] = JSON.stringify({ verdict: 'pass', issues: [] });
});

afterEach(() => {
  process.env = { ...savedEnv };
  rmSync(root, { recursive: true, force: true });
});

const text = () => out.join('');

describe('wstack loom', () => {
  it('lists the bundled library and validates a pipeline', async () => {
    expect(await loomCmd(['list', 'pipelines'], deps)).toBe(0);
    expect(text()).toMatch(/pipeline\s+bundled:implement-review/);
    out = [];
    expect(await loomCmd(['validate', 'implement-review'], deps)).toBe(0);
    expect(text()).toContain('implement-review: valid');
    out = [];
    expect(await loomCmd(['show', 'reviewer'], { ...deps, flags: { kind: 'profile' } })).toBe(0);
    expect(text()).toContain('id: reviewer');
  });

  it('runs the bundled pipeline end to end through real child processes', async () => {
    const code = await loomCmd(
      ['run', 'implement-review', 'task=Write a haiku', 'checks=echo checks-ran'],
      deps,
    );
    expect(text()).toContain('■ success');
    expect(code).toBe(0);
    expect(text()).toMatch(/▶ implement[\s\S]*▶ checks[\s\S]*▶ review/);
    out = [];
    expect(await loomCmd(['runs'], deps)).toBe(0);
    const runId = /^(lr_\S+)/.exec(text())?.[1] as string;
    expect(text()).toContain('success');
    out = [];
    expect(await loomCmd(['logs', runId], deps)).toBe(0);
    expect(text()).toContain('✓ review');
  }, 60_000);

  it('shows a prune plan, then deletes only with --yes', async () => {
    expect(
      await loomCmd(['run', 'implement-review', 'task=x', 'checks=echo checks-ran'], deps),
    ).toBe(0);
    const runId = /(lr_[0-9]{14}_[0-9a-f]{6})/.exec(text())?.[1] as string;
    expect(runId).toBeTruthy();

    out = [];
    expect(await loomCmd(['prune'], { ...deps, flags: { days: '0', keep: '0' } })).toBe(0);
    expect(text()).toContain(runId);
    expect(text()).toContain('would be removed');
    out = [];
    expect(await loomCmd(['runs'], deps)).toBe(0);
    expect(text()).toContain(runId);

    out = [];
    expect(await loomCmd(['prune'], { ...deps, flags: { days: '0', keep: '0', yes: true } })).toBe(
      0,
    );
    expect(text()).toContain(`removed ${runId}`);
    expect(text()).toContain('Pruned 1 run');
    out = [];
    expect(await loomCmd(['runs'], deps)).toBe(0);
    expect(text()).not.toContain(runId);
  }, 60_000);

  it('reports a failing run with exit 1 and JSON output', async () => {
    process.env['FAKE_WSTACK_STRUCTURED'] = JSON.stringify({ verdict: 'nope' });
    const code = await loomCmd(['run', 'implement-review', 'task=x'], {
      ...deps,
      flags: { json: true },
    });
    expect(code).toBe(1);
    const result = JSON.parse(out.at(-1) as string) as { status: string; error: { kind: string } };
    expect(result.status).toBe('failure');
    expect(result.error.kind).toBe('output-schema');
  }, 60_000);

  it('runs a pipeline file and duplicates into the user library', async () => {
    const file = path.join(deps.projectRoot, 'hello.loom.yaml');
    writeFileSync(
      file,
      'loom: 1\nid: hello\nnodes:\n  say: { type: check, run: "echo hello-loom" }\n',
    );
    expect(await loomCmd(['run', 'hello.loom.yaml'], deps)).toBe(0);
    out = [];
    expect(await loomCmd(['duplicate', 'implement-review', 'mine'], deps)).toBe(0);
    expect(text()).toContain('Saved user:mine');
    out = [];
    expect(await loomCmd(['history', 'mine'], deps)).toBe(0);
    expect(text()).toMatch(/^[0-9a-f]{16} /);
  }, 60_000);

  it('rejects misuse with exit 2', async () => {
    expect(await loomCmd(['run'], deps)).toBe(2);
    expect(await loomCmd(['run', 'implement-review'], deps)).toBe(2);
    expect(text()).toContain('task: required');
    expect(await loomCmd(['show', 'ghost'], deps)).toBe(2);
    expect(await loomCmd(['frobnicate'], deps)).toBe(2);
    expect(await loomCmd(['help'], deps)).toBe(0);
    expect(await loomCmd(['run', 'implement-review', 'novalue'], deps)).toBe(2);
    expect(text()).toContain("Inputs are name=value, got 'novalue'");
  });

  it('keeps name=value inputs when a switch precedes them on the real command line', async () => {
    const { parseArgs } = await import('../src/arg-parser.js');
    const parsed = parseArgs(['loom', 'run', 'hello.loom.yaml', '--json', 'greeting=a=b']);
    writeFileSync(
      path.join(deps.projectRoot, 'hello.loom.yaml'),
      [
        'loom: 1',
        'id: hello',
        'inputs:',
        '  greeting: { type: string, required: true }',
        'nodes:',
        '  say: { type: check, run: "echo {{ inputs.greeting }}" }',
        '',
      ].join('\n'),
    );
    const code = await loomCmd(parsed.positional.slice(1), { ...deps, flags: parsed.flags });
    expect(code).toBe(0);
    const result = JSON.parse(out.at(-1) as string) as {
      status: string;
      nodes: { say: { output: { log: string } } };
    };
    expect(result.status).toBe('success');
    expect(result.nodes.say.output.log).toContain('a=b');
    const valueFlags = parseArgs(['loom', 'history', 'reviewer', '--kind', 'profile']);
    expect(valueFlags.flags['kind']).toBe('profile');
    expect(valueFlags.positional).toEqual(['loom', 'history', 'reviewer']);
    // `--tier` takes a value, so it never swallows (or reorders) a positional.
    const dup = parseArgs([
      'loom',
      'duplicate',
      '--tier',
      'project',
      'implement-review',
      'team-loop',
    ]);
    out = [];
    expect(await loomCmd(dup.positional.slice(1), { ...deps, flags: dup.flags })).toBe(0);
    expect(text()).toContain('Saved project:team-loop');
    expect(
      await loomCmd(['duplicate', 'implement-review', 'x'], { ...deps, flags: { tier: 'cloud' } }),
    ).toBe(2);
    // `--allow` and `--port` take values, so they leave the positionals alone.
    const allowed = parseArgs(['loom', 'run', '--allow', 'fs.write', 'hello.loom.yaml', 'x=1']);
    expect(allowed.flags['allow']).toBe('fs.write');
    expect(allowed.positional).toEqual(['loom', 'run', 'hello.loom.yaml', 'x=1']);
    const serve = parseArgs(['loom', 'serve', '--port', '8787', '--allow', 'fs.write,shell.exec']);
    expect(serve.flags['port']).toBe('8787');
    expect(serve.flags['allow']).toBe('fs.write,shell.exec');
    expect(serve.positional).toEqual(['loom', 'serve']);
  }, 60_000);

  it('prints loop rounds and the resume hint in logs', async () => {
    process.env['FAKE_WSTACK_STRUCTURED'] = JSON.stringify({ verdict: 'fix', issues: ['again'] });
    expect(
      await loomCmd(['run', 'implement-review', 'task=x', 'checks=echo ok', 'maxFix=1'], deps),
    ).toBe(1);
    expect(text()).toMatch(/⟲ collect → implement \(round 2\)/);
    expect(text()).toMatch(/■ failure: (stalled|loop-exhausted)/);
  }, 60_000);

  it('parks on an approval, lists it, and continues after approve', async () => {
    writeFileSync(
      path.join(deps.projectRoot, 'gate.loom.yaml'),
      [
        'loom: 1',
        'id: gate',
        'nodes:',
        '  ask: { type: approval, message: "Go?", options: [go, stop] }',
        '  after: { type: check, run: "echo {{ ask.output.choice }}" }',
        'edges:',
        '  - ask -> after',
        '',
      ].join('\n'),
    );
    expect(await loomCmd(['run', 'gate.loom.yaml'], deps)).toBe(3);
    expect(text()).toContain('? ask: Go? [go|stop]');
    out = [];
    expect(await loomCmd(['pending'], deps)).toBe(0);
    const runId = /^(lr_\S+)/.exec(text())?.[1] as string;
    expect(text()).toContain(`wstack loom approve ${runId} <go|stop>`);
    out = [];
    expect(await loomCmd(['approve', runId, 'nope'], deps)).toBe(2);
    out = [];
    expect(await loomCmd(['approve', runId, 'go'], { ...deps, flags: { by: 'tester' } })).toBe(0);
    expect(text()).toContain("Recorded 'go'");
    expect(text()).toContain('■ success');
    out = [];
    expect(await loomCmd(['pending'], deps)).toBe(0);
    expect(text()).toContain('No approvals are waiting.');
  }, 60_000);

  it('refuses a stale --approval-seq and continues on the current one', async () => {
    writeFileSync(
      path.join(deps.projectRoot, 'gate.loom.yaml'),
      [
        'loom: 1',
        'id: gate',
        'nodes:',
        '  ask: { type: approval, message: "Go?", options: [go, stop] }',
        '  after: { type: check, run: "echo {{ ask.output.choice }}" }',
        'edges:',
        '  - ask -> after',
        '',
      ].join('\n'),
    );
    expect(await loomCmd(['run', 'gate.loom.yaml'], deps)).toBe(3);
    out = [];
    expect(await loomCmd(['pending'], deps)).toBe(0);
    const runId = /^(lr_\S+)/.exec(text())?.[1] as string;
    const journal = (
      await fsp.readFile(
        path.join(deps.paths.projectDir, 'loom', 'runs', runId, 'events.jsonl'),
        'utf8',
      )
    )
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as { type: string; seq: number });
    const seq = journal.findLast((event) => event.type === 'approval.requested')?.seq as number;

    out = [];
    // A seq the run never issued is a refused request (exit 2, like a bad
    // choice), and the run keeps waiting.
    expect(
      await loomCmd(['approve', runId, 'go'], { ...deps, flags: { 'approval-seq': '99999' } }),
    ).toBe(2);
    expect(text()).toContain('stale');
    out = [];
    expect(await loomCmd(['pending'], deps)).toBe(0);
    expect(text()).toContain(runId);

    out = [];
    expect(
      await loomCmd(['approve', runId, 'go'], {
        ...deps,
        flags: { 'approval-seq': String(seq) },
      }),
    ).toBe(0);
    expect(text()).toContain('■ success');
  }, 60_000);

  it('runs a project pipeline only after trust, and arms its triggers explicitly', async () => {
    const dir = path.join(deps.projectRoot, '.wrongstack', 'loom', 'pipelines');
    mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'team.loom.yaml');
    const body = (cmd: string) =>
      [
        'loom: 1',
        'id: team',
        'triggers:',
        '  - cron: { expression: "0 9 * * 1-5" }',
        'nodes:',
        `  say: { type: check, run: "echo ${cmd}" }`,
        '',
      ].join('\n');
    writeFileSync(file, body('team-ok'));

    expect(await loomCmd(['run', 'team'], deps)).toBe(1);
    expect(text()).toContain('wstack loom trust project:team');
    out = [];
    // The library file path runs as the library item, so it is gated too.
    expect(await loomCmd(['run', '.wrongstack/loom/pipelines/team.loom.yaml'], deps)).toBe(1);
    expect(text()).toContain('not approved');
    expect(await loomCmd(['arm', 'team'], deps)).toBe(1);

    out = [];
    expect(await loomCmd(['trust', 'team'], deps)).toBe(1);
    expect(text()).toContain('team.say: runs shell command: echo team-ok');
    expect(text()).toContain('Not approved');
    expect(await loomCmd(['trust', 'team'], { ...deps, flags: { yes: true } })).toBe(0);
    out = [];
    expect(await loomCmd(['trusted'], deps)).toBe(0);
    expect(text()).toMatch(/pipeline\s+project:team/);
    expect(await loomCmd(['run', 'team'], deps)).toBe(0);

    out = [];
    expect(await loomCmd(['arm', 'team'], deps)).toBe(0);
    expect(text()).toContain('Armed project:team trigger 0 (cron)');
    out = [];
    expect(await loomCmd(['armed'], deps)).toBe(0);
    expect(text()).toMatch(/project:team trigger 0 {2}armed/);
    writeFileSync(file, body('changed'));
    out = [];
    expect(await loomCmd(['armed'], deps)).toBe(0);
    expect(text()).toContain('paused: pipeline changed');
    expect(await loomCmd(['run', 'team'], deps)).toBe(1);
    out = [];
    expect(await loomCmd(['disarm', 'team'], deps)).toBe(0);
    expect(text()).toContain('Disarmed 1 trigger(s).');
    expect(await loomCmd(['untrust', 'team'], deps)).toBe(0);
    expect(await loomCmd(['arm', 'implement-review'], deps)).toBe(2);
    expect(await loomCmd(['arm', 'implement-review'], { ...deps, flags: { trigger: 'x' } })).toBe(
      2,
    );
    // Changed since approval and no longer trusted: arming is refused.
    expect(await loomCmd(['arm', 'team'], deps)).toBe(1);
  }, 60_000);

  it('runs script nodes through the read-only tool gateway; writes need --allow', async () => {
    const withConfig = {
      ...deps,
      config: { tools: {}, features: {} },
    } as unknown as SubcommandDeps;
    writeFileSync(path.join(deps.projectRoot, 'hello.txt'), 'hi loom\n');
    writeFileSync(
      path.join(deps.projectRoot, 'read.loom.yaml'),
      `loom: 1
id: read
nodes:
  s:
    type: script
    code: |
      const text = await tools.read({ path: input.file });
      return { has: text.includes('hi loom') };
    with: { file: hello.txt }
edges:
  - { from: s, to: end.success, when: "s.output.value.has" }
  - { from: s, to: end.failure, when: else }
`,
    );
    expect(await loomCmd(['run', 'read.loom.yaml'], { ...withConfig, flags: { json: true } })).toBe(
      0,
    );
    const result = JSON.parse(text().trim().split('\n').pop() as string);
    expect(result.nodes.s.output.value).toEqual({ has: true });
    expect(result.nodes.s.output.calls).toBe(1);

    writeFileSync(
      path.join(deps.projectRoot, 'write.loom.yaml'),
      `loom: 1
id: write
nodes:
  s:
    type: script
    code: |
      await tools.call('write', { path: 'out.txt', content: 'written' });
      return 'ok';
`,
    );
    out = [];
    expect(await loomCmd(['run', 'write.loom.yaml'], withConfig)).toBe(1);
    expect(text()).toMatch(/withheld: it needs fs.write/);
    expect(existsSync(path.join(deps.projectRoot, 'out.txt'))).toBe(false);
    out = [];
    expect(
      await loomCmd(['run', 'write.loom.yaml'], { ...withConfig, flags: { allow: 'bogus' } }),
    ).toBe(2);
    out = [];
    expect(
      await loomCmd(['run', 'write.loom.yaml'], { ...withConfig, flags: { allow: 'fs.write' } }),
    ).toBe(0);
    expect(existsSync(path.join(deps.projectRoot, 'out.txt'))).toBe(true);
  }, 120_000);

  it('runs script nodes side by side in a map', async () => {
    const withConfig = {
      ...deps,
      config: { tools: {}, features: {} },
    } as unknown as SubcommandDeps;
    for (const name of ['a', 'b', 'c']) {
      writeFileSync(path.join(deps.projectRoot, `${name}.txt`), `file ${name}\n`);
    }
    const pipelines = path.join(deps.paths.globalRoot, 'loom', 'pipelines');
    mkdirSync(pipelines, { recursive: true });
    writeFileSync(
      path.join(pipelines, 'one.loom.yaml'),
      `loom: 1
id: one
inputs:
  file: { type: string, required: true }
nodes:
  s:
    type: script
    code: |
      const files = await tools.glob({ pattern: '*.txt' });
      const text = await tools.read({ path: input.file });
      return { ok: files.includes(input.file) && text.includes('file') };
    with: { file: "{{ inputs.file }}" }
edges:
  - { from: s, to: end.success, when: "s.output.value.ok" }
  - { from: s, to: end.failure, when: else }
`,
    );
    writeFileSync(
      path.join(deps.projectRoot, 'fan.loom.yaml'),
      `loom: 1
id: fan
nodes:
  each:
    type: map
    items: "{{ ['a.txt', 'b.txt', 'c.txt'] }}"
    pipeline: "user:one"
    concurrency: 2
    with: { file: "{{ item }}" }
`,
    );
    const code = await loomCmd(['run', 'fan.loom.yaml'], withConfig);
    expect(code, text()).toBe(0);
  }, 120_000);

  it('retries a failed run from the node that failed', async () => {
    writeFileSync(
      path.join(deps.projectRoot, 'gate.loom.yaml'),
      `loom: 1
id: gate
nodes:
  first: { type: check, run: "echo first" }
  gate: { type: check, run: "node -e \\"process.exit(require('fs').existsSync('ok.flag') ? 0 : 1)\\"" }
edges:
  - first -> gate
  - { from: gate, to: end.success, when: "gate.ok" }
  - { from: gate, to: end.failure, when: else }
`,
    );
    expect(await loomCmd(['run', 'gate.loom.yaml'], { ...deps, flags: { json: true } })).toBe(1);
    const { runId } = JSON.parse(text().trim().split('\n').pop() as string) as { runId: string };
    writeFileSync(path.join(deps.projectRoot, 'ok.flag'), '');
    out = [];
    expect(await loomCmd(['retry', runId], deps)).toBe(0);
    expect(text()).toContain(`Retrying ${runId} from 'gate'`);
    expect(text()).toMatch(/▶ gate \(attempt 2\)/);
    expect(text()).not.toMatch(/▶ first/);
    out = [];
    expect(await loomCmd(['retry', runId], deps)).toBe(2);
    expect(text()).toMatch(/only failed or cancelled/);
  }, 60_000);

  it('serve rejects a bad --port and is listed in help', async () => {
    expect(await loomCmd(['serve'], { ...deps, flags: { port: 'abc' } })).toBe(2);
    expect(text()).toMatch(/--port is a TCP port number/);
    expect(await loomCmd(['help'], deps)).toBe(0);
    expect(text()).toMatch(/serve \[--port <n>\]/);
  });
});
