import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  linkSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { companion } from './temp-companion.mjs';
import plugin from './temp-companion-plugin.mjs';

const allocation = { action: 'allocate', category: 'scratch', purpose: 'test comparison' };
const finish = (id) => ({ action: 'finish', id, disposable: true });
const hour = 3600000;
function clock(t) {
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  return (hours) => {
    now += hours * hour;
  };
}

test('plugin: observe, expire, govern one canonical line and verify history', async (t) => {
  const { cwd, opts, cli } = fixture(t);
  const advance = clock(t);
  const old = process.env.WRONGSTACK_TEMP_MODE;
  t.after(() => {
    if (old === undefined) delete process.env.WRONGSTACK_TEMP_MODE;
    else process.env.WRONGSTACK_TEMP_MODE = old;
  });
  delete process.env.WRONGSTACK_TEMP_MODE;
  let tool;
  let menu;
  plugin.setup({
    slashCommands: {
      register: (value) => {
        menu = value;
      },
    },
    tools: {
      register: (value) => {
        tool = value;
      },
    },
  });
  const ctx = { projectRoot: cwd, session: { id: 'session' }, agentId: 'one' };
  const run = (input) =>
    tool.execute(input, ctx, { signal: new AbortController().signal, toolUseId: 'parent' });
  const { id, path } = await run(allocation);
  assert.match(path, /^\.temp_files\/wrongstack\/[0-9a-f]{32}\/output\.tmp$/);
  writeFileSync(join(cwd, path), 'abc');
  ctx.agentId = 'two';
  await assert.rejects(run(finish(id)), /owner/);
  ctx.agentId = 'one';
  assert.equal((await run(finish(id))).largest[0].reason, 'retention');
  assert.equal(cli().bytes, 3);
  assert.match((await menu.run('status', { cwd })).message, /observe · 1 registered · 3 bytes/);
  advance(1);
  const cycle = { action: 'cycle' };
  const calls = [];
  ctx.nestedToolCall = async (call) => {
    calls.push(call);
    const code = "require('fs').rmSync(process.argv[1],{recursive:true,force:true})";
    assert.deepEqual(call, {
      name: 'bash',
      input: { command: `node -e "${code}" ${path}` },
      parentToolUseId: 'parent',
      index: 1,
    });
    execFileSync(process.execPath, ['-e', code, path], opts);
    return { isError: false };
  };
  assert.equal((await run(cycle)).eligible, 1);
  assert.equal(calls.length, 0);
  process.env.WRONGSTACK_TEMP_MODE = 'auto';
  assert.equal((await run(cycle)).entries, 0);
  assert.equal(calls.length, 1);
  assert.equal(cli('--history').history[0].status, 'cleaned');
  assert.ok(existsSync(join(cwd, '.temp_files/wrongstack/alien/output.log')));
});

test('LLM gets bounded metadata only; malformed or uncertain advice never authorizes', async (t) => {
  const { cwd } = fixture(t);
  const host = { root: cwd, owner: 'owner' };
  const advance = clock(t);
  const a = await companion({ ...allocation, category: 'ambiguous' }, host);
  writeFileSync(join(cwd, a.path), 'private contents');
  await companion(finish(a.id), host);
  advance(170);
  const analyze = () => companion({ action: 'analyze' }, host);
  assert.equal((await analyze()).eligible, 0);
  let text = 'bad';
  const prompts = [];
  host.llm = {
    complete: async (prompt) => {
      prompts.push(JSON.parse(prompt));
      return { text };
    },
  };
  assert.equal((await analyze()).eligible, 0);
  text = '{"confidence":1,"purpose":"transient","command":"unsafe"}';
  assert.equal((await analyze()).eligible, 0);
  text = '{"confidence":0.96,"purpose":"transient"}';
  assert.equal((await analyze()).eligible, 1);
  await analyze();
  assert.equal(prompts.length, 3);
  assert.deepEqual(prompts[0], { purpose: allocation.purpose, bytes: 16 });
  const b = await companion({ ...allocation, category: 'ambiguous' }, host);
  text = '{"confidence":0.94,"purpose":"transient"}';
  await companion(finish(b.id), host);
  advance(170);
  assert.equal((await analyze()).eligible, 1);
});

test('mixed, replaced, linked, tracked, protected and orphaned entries are preserved', async (t) => {
  const { cwd, opts } = fixture(t);
  const host = { root: cwd, owner: 'one' };
  const advance = clock(t);
  const files = [];
  for (const category of [
    'log',
    'scratch',
    'scratch',
    'build',
    'verification',
    'evidence',
    'backup',
    'diagnostic',
    'scratch',
  ]) {
    const item = await companion({ ...allocation, category }, host);
    files.push(join(cwd, item.path));
    if (files.length < 9) await companion(finish(item.id), host);
  }
  writeFileSync(join(dirname(files[0]), 'alien'), 'other');
  renameSync(files[1], join(cwd, 'original'));
  writeFileSync(files[1], '');
  linkSync(files[2], join(cwd, 'alias'));
  execFileSync('git', ['add', '-f', '--', files[3]], opts);
  renameSync(dirname(files[4]), join(cwd, 'original-dir'));
  symlinkSync(join(cwd, 'original-dir'), dirname(files[4]), 'junction');
  writeFileSync(files[7], 'changed');
  advance(200);
  const status = await companion(
    { action: 'cycle' },
    { ...host, mode: () => 'auto', remove: () => assert.fail() },
  );
  assert.equal(status.eligible, 0);
  assert.deepEqual(status.largest.map((r) => r.reason).sort(), [
    ...Array(5).fill('conflict'),
    'orphaned',
    'protected',
    'protected',
    'tracked',
  ]);
});

test('two coordinators cannot issue overlapping deletes; denial stops batch', async (t) => {
  const { cwd } = fixture(t);
  const advance = clock(t);
  const host = { root: cwd, owner: 'a' };
  for (const owner of ['a', 'b']) {
    const h = { ...host, owner };
    await companion(finish((await companion(allocation, h)).id), h);
  }
  advance(3);
  let calls = 0;
  host.mode = () => 'auto';
  host.remove = async () => {
    calls++;
    const other = await companion({ action: 'cycle' }, { ...host, remove: () => assert.fail() });
    assert.equal(other.outcomes[0].result, 'busy');
    return false;
  };
  const report = await companion({ action: 'cycle' }, host);
  assert.equal(calls, 1);
  assert.equal(report.outcomes[0].result, 'failed');
  assert.equal(report.entries, 2);
});

test('off, cancellation, lost identity and corrupt registry never reach removal', async (t) => {
  const { cwd } = fixture(t);
  const host = { root: cwd, owner: 'a', mode: () => 'auto', remove: () => assert.fail() };
  const advance = clock(t);
  assert.deepEqual(await companion(allocation, { ...host, mode: () => 'off' }), { mode: 'off' });
  assert.equal(existsSync(join(cwd, '.wrongstack/state')), false);
  const { id, path } = await companion(allocation, host);
  advance(0.75);
  await companion({ action: 'renew', id }, host);
  advance(0.5);
  await companion(finish(id), host);
  advance(2);
  const cycle = { action: 'cycle' };
  await assert.rejects(companion(cycle, { ...host, signal: AbortSignal.abort() }), {
    name: 'AbortError',
  });
  const project = join(cwd, '.wrongstack/project.json');
  renameSync(project, `${project}.saved`);
  writeFileSync(project, JSON.stringify({ projectId: `proj_${'A'.repeat(26)}` }));
  await assert.rejects(companion(cycle, host), /scope mismatch/);
  renameSync(`${project}.saved`, project);
  writeFileSync(join(cwd, '.wrongstack/state/temp-companion/registry.sqlite'), 'invalid');
  await assert.rejects(companion(cycle, host), /database/);
  assert.ok(existsSync(join(cwd, path)));
});

function fixture(t) {
  mkdirSync('.temp_files', { recursive: true });
  assert.ok(lstatSync('.temp_files').isDirectory());
  const cwd = mkdtempSync(resolve('.temp_files/temp companion-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const opts = { cwd, encoding: 'utf8', timeout: 10000 };
  execFileSync('git', ['init', '-q'], opts);
  mkdirSync(join(cwd, '.wrongstack'));
  writeFileSync(
    join(cwd, '.wrongstack/project.json'),
    JSON.stringify({ projectId: 'proj_01KY5W8B8YQVCTFZ1CAEVT5HM2' }),
  );
  writeFileSync(join(cwd, '.gitignore'), '.wrongstack/state/\n.temp_files/\n');
  mkdirSync(join(cwd, '.temp_files/wrongstack/alien'), { recursive: true });
  writeFileSync(join(cwd, '.temp_files/wrongstack/alien/output.log'), 'foreign');
  const cli = (...args) =>
    JSON.parse(
      execFileSync(process.execPath, [resolve('scripts/temp-companion.mjs'), ...args], opts),
    );
  return { cwd, opts, cli };
}

test('no registry: ignore even lookalikes, without creating state', (t) => {
  const { cwd, cli } = fixture(t);
  assert.equal(cli('--all').entries, 0);
  assert.equal(existsSync(join(cwd, '.wrongstack/state')), false);
});
