import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import type { WireFamily } from '@wrongstack/contracts/types';
import { DefaultSecretVault } from '@wrongstack/core/security';
import { AutomationStore } from '@wrongstack/runtime';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { parseArgs } from '../src/arg-parser.js';
import type { SubcommandDeps, SubcommandHandler } from '../src/subcommands/contracts.js';
import { automationCmd } from '../src/subcommands/handlers/automation.js';
import { exportCmd } from '../src/subcommands/handlers/export.js';
import { modelsCmd, providersCmd } from '../src/subcommands/handlers/providers-models.js';
import { parseSchemaArgs } from '../src/subcommands/handlers/tools-cli-args.js';
import { runUpCommand, type UpServiceHost } from '../src/subcommands/handlers/up.js';

let dir: string;
beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cli-flag-values-'));
});
afterEach(() => fs.rm(dir, { recursive: true, force: true }));

/** Run a handler the way the CLI does: argv → parseArgs → handler. */
async function cli(handler: SubcommandHandler, argv: string[], extra: object = {}) {
  const { flags, positional } = parseArgs(argv);
  const out: string[] = [];
  const write = (text: string) => void out.push(text);
  const renderer = { write, writeLine: write, writeError: write, writeInfo: write };
  const deps = { renderer, flags, cwd: dir, projectRoot: dir, ...extra };
  const code = await handler(positional.slice(1), deps as unknown as SubcommandDeps);
  return { code, text: out.join('\n') };
}

async function addModel(...argv: string[]) {
  const file = path.join(dir, 'config.json');
  await fs.writeFile(file, '{"version":1}');
  const { code, text } = await cli(modelsCmd, ['models', 'add', 'm1', ...argv], {
    config: { version: 1 },
    vault: new DefaultSecretVault({ keyFile: path.join(dir, '.key') }),
    paths: { globalRoot: dir, globalConfig: file, profileConfig: () => file },
  });
  return { code, text, saved: JSON.parse(await fs.readFile(file, 'utf8')).models?.m1 };
}

it('models add refuses a size it cannot read and saves nothing', async () => {
  for (const argv of [
    ['--max-context', '128kb'],
    ['--max-output', 'lots'],
    ['--max-context'],
    ['--max-output='],
  ]) {
    const result = await addModel(...argv);
    expect(result.code, argv.join(' ')).toBe(1);
    expect(result.text).toContain(argv[0]?.replace('=', ''));
    expect(result.saved).toBeUndefined();
  }
  const good = await addModel('--max-context', '128k', '--max-output', '8000');
  expect(good.saved).toEqual({ capabilities: { maxContext: 128_000 }, maxOutput: 8000 });
});

it('models add honors --<capability>=false', async () => {
  expect((await addModel('--tools=false')).saved.capabilities).toEqual({ tools: false });
  expect((await addModel('--no-tools=false')).saved.capabilities).toBeUndefined();
  expect((await addModel('--no-tools')).saved.capabilities).toEqual({ tools: false });
  expect((await addModel('--tools=true')).saved.capabilities).toEqual({ tools: true });
});

it('providers --all prints every wire family of the catalog', async () => {
  const families: WireFamily[] = [
    'anthropic',
    'anthropic-oauth',
    'openai',
    'openai-compatible',
    'openai-codex',
    'github-copilot',
    'google',
    'google-antigravity',
    'kiro',
    'unsupported',
  ];
  const providers = families.map((family) => ({
    id: `p-${family}`,
    name: family,
    envVars: [],
    family,
  }));
  const { text } = await cli(providersCmd, ['providers', '--all'], {
    config: {},
    modelsRegistry: { listProviders: async () => providers },
  });
  for (const { id } of providers) expect(text).toContain(` ${id} `);
});

it('automation prune refuses --days without a number and keeps the metadata', async () => {
  const store = new AutomationStore(path.join(dir, 'state'));
  const job = await store.add({
    name: 'n',
    projectRoot: dir,
    image: 'trusted:1',
    prompt: 'x',
    envNames: [],
    yolo: false,
    enabled: true,
    timeoutMs: 1000,
  });
  await store.cancel((await store.enqueue(job.id)).id);
  await new Promise((resolve) => setTimeout(resolve, 5));
  for (const days of ['--days=', '--days']) {
    const argv = ['automation', 'prune', days, '--data-dir', store.directory];
    expect((await cli(automationCmd, argv)).code, days).toBe(1);
  }
  expect((await store.snapshot()).runs).toHaveLength(1);
});

it('tools run adds up repeated array fields, also when a value starts with "["', () => {
  const schema = {
    type: 'object',
    properties: { p: { type: 'array', items: { type: 'string' } } },
  };
  const parse = (...values: string[]) =>
    parseSchemaArgs(
      values.flatMap((value) => ['--p', value]),
      schema as never,
    )['p'];
  expect(parse('foo', '[a-z]+')).toEqual(['foo', '[a-z]+']);
  expect(parse('[a-z]+', 'foo')).toEqual(['[a-z]+', 'foo']);
  // A real JSON array still states the whole field.
  expect(parse('foo', '["x","y"]')).toEqual(['x', 'y']);
});

it('up probes an IPv6 host at a valid URL', async () => {
  const urls: string[] = [];
  const host = {
    probeHealth: async (name: string, url: string) => {
      urls.push(url);
      return { name, url, healthy: true };
    },
  } as unknown as UpServiceHost;
  for (const value of ['::1', '[::1]', '127.0.0.1']) {
    await cli(
      (args, deps) => runUpCommand(args, deps, host),
      ['up', 'status', '--no-hq', '--host', value],
    );
  }
  expect(urls).toEqual([
    'http://[::1]:3847/api/health',
    'http://[::1]:3847/api/health',
    'http://127.0.0.1:3847/api/health',
  ]);
});

it('export reports the size of the file it wrote in bytes', async () => {
  const ts = '2026-01-01T00:00:00.000Z';
  const metadata = { id: 's1', startedAt: ts, model: 'm', provider: 'p' };
  const events = [{ type: 'user_input', ts, content: 'şğüöçı 🚀' }];
  const { text } = await cli(exportCmd, ['export', 's1', '--out', 'o.md'], {
    sessionStore: { load: async () => ({ metadata, messages: [], events, usage: {} }) },
  });
  const { size } = await fs.stat(path.join(dir, 'o.md'));
  expect(text).toContain(`Wrote ${size} bytes`);
});
