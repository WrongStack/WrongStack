// Real CLI process + the official ACP SDK, with a loopback-only synthetic model provider.
// From the repo root, after building @wrongstack/acp, @wrongstack/runtime and @wrongstack/cli:
//   bun packages/cli/tests/acp-cli-built-smoke.mts
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable, Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { client, ndJsonStream } from '@wrongstack/acp/sdk';

const fast = 'acp-smoke-fast';
const reasoning = 'acp-smoke-reasoning';
const marker = 'ACP_LOCAL_PROVIDER_OK';
type FixtureRequest = {
  model?: string;
  messages?: Array<{ role: string; content: string | Array<{ text?: string }> }>;
};
const requests: FixtureRequest[] = [];
const gateway = Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  async fetch(req) {
    const path = new URL(req.url).pathname;
    if (req.method === 'GET' && path.endsWith('/models')) {
      return Response.json({ data: [{ id: fast }, { id: reasoning }] });
    }
    if (req.method !== 'POST' || !path.endsWith('/chat/completions')) {
      return new Response('Unknown fixture route', { status: 404 });
    }
    const body = (await req.json()) as FixtureRequest;
    requests.push(body);
    const chunk = (choice: object) =>
      `data: ${JSON.stringify({ id: 'smoke', model: body.model, choices: [choice] })}\n\n`;
    return new Response(
      chunk({ index: 0, delta: { role: 'assistant', content: marker } }) +
        chunk({ index: 0, delta: {}, finish_reason: 'stop' }) +
        'data: [DONE]\n\n',
      { headers: { 'content-type': 'text/event-stream' } },
    );
  },
});
const root = await mkdtemp(join(tmpdir(), 'wstack-acp-cli-smoke-'));
const home = join(root, 'profile-home');
const cwd = join(root, 'project');
const entry = fileURLToPath(new URL('../dist/index.js', import.meta.url));
const profile = join(home, 'profiles', 'default');
const cache = join(home, 'cache');
const summary = (text: string) => process.stdout.write(`PASS: ${text}\n`);

function systemText(request: FixtureRequest | undefined): string {
  return (
    request?.messages
      ?.filter(({ role }) => role === 'system')
      .map(({ content }) =>
        Array.isArray(content) ? content.map((block) => block.text ?? '').join('') : content,
      )
      .join('\n') ?? ''
  );
}

async function eventually(check: () => boolean): Promise<void> {
  const deadline = Date.now() + 5000;
  while (!check()) {
    assert.ok(Date.now() < deadline, 'Timed out waiting for ACP session/update');
    await Bun.sleep(25);
  }
}

async function connect() {
  // These are the only inherited OS values the real CLI needs for local processes.
  // No host provider credentials, active profile or project settings are inherited.
  const env = Object.fromEntries(
    ['PATH', 'Path', 'PATHEXT', 'SystemRoot', 'SYSTEMROOT', 'ComSpec', 'COMSPEC', 'TMP', 'TEMP']
      .map((key) => [key, process.env[key]])
      .filter((item): item is [string, string] => typeof item[1] === 'string'),
  );
  const child = spawn(process.execPath, [entry, 'acp'], {
    cwd,
    env: {
      ...env,
      HOME: root,
      USERPROFILE: root,
      WRONGSTACK_HOME: home,
      WRONGSTACK_KANBAN_SERVER: '0',
      WRONGSTACK_SAGE_INLINE: '1',
    },
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  });
  const closed = once(child, 'close');
  const watchdog = setTimeout(() => child.kill(), 20_000);
  let stderr = '';
  child.stderr.on('data', (chunk) => {
    stderr = (stderr + String(chunk)).slice(-6000);
  });
  const updates: { sessionId: string; update: Record<string, unknown> }[] = [];
  const permissions: string[] = [];
  const connection = client()
    .onNotification('session/update', ({ params }) => {
      updates.push({ sessionId: params.sessionId, update: params.update });
    })
    .onRequest('session/request_permission', ({ params }) => {
      permissions.push(params.toolCall.title ?? '');
      const reject = params.options.find(({ kind }) => kind === 'reject_once');
      assert.ok(reject);
      return { outcome: { outcome: 'selected', optionId: reject.optionId } };
    })
    .connect(ndJsonStream(Writable.toWeb(child.stdin), Readable.toWeb(child.stdout)));
  const rpc = connection.agent;
  const stop = async () => {
    clearTimeout(watchdog);
    connection.close();
    child.stdin.end();
    const timer = setTimeout(() => child.kill(), 3000);
    try {
      await closed;
    } finally {
      clearTimeout(timer);
    }
  };
  try {
    const info = await rpc.request('initialize', { protocolVersion: 1 });
    assert.equal(info.protocolVersion, 1);
    assert.equal(info.agentInfo?.name, 'wrongstack');
  } catch (error) {
    await stop();
    throw new Error(`Could not initialize the built CLI: ${stderr}`, { cause: error });
  }
  const prompt = async (sessionId: string, text: string) => {
    const offset = updates.length;
    const result = await rpc.request('session/prompt', {
      sessionId,
      prompt: [{ type: 'text', text }],
    });
    assert.equal(result.stopReason, 'end_turn', stderr);
    return updates
      .slice(offset)
      .filter(
        ({ sessionId: id, update }) =>
          id === sessionId && update['sessionUpdate'] === 'agent_message_chunk',
      )
      .map(({ update }) => (update['content'] as { text?: string }).text ?? '')
      .join('');
  };
  return {
    rpc,
    updates,
    permissions,
    prompt,
    stop,
    get stderr() {
      return stderr;
    },
  };
}

try {
  await Promise.all([
    mkdir(profile, { recursive: true }),
    mkdir(cache, { recursive: true }),
    mkdir(cwd),
  ]);
  await writeFile(
    join(profile, 'config.json'),
    JSON.stringify({
      provider: 'ollama',
      model: fast,
      providers: {
        ollama: {
          type: 'ollama',
          family: 'openai-compatible',
          baseUrl: `http://127.0.0.1:${gateway.port}/v1`,
          envVars: [],
        },
      },
    }),
  );
  // This CLI normally refreshes the catalog on startup. Fixture caches with a
  // future timestamp take the cache branch even with its zero TTL, so the smoke
  // never reaches the public catalog or overlay URLs.
  const fetchedAt = new Date(Date.now() + 10 * 60_000).toISOString();
  await writeFile(
    join(cache, 'models.dev.json'),
    JSON.stringify({
      fetchedAt,
      payload: {
        ollama: {
          id: 'ollama',
          name: 'Loopback fixture',
          npm: '@ai-sdk/openai-compatible',
          models: {
            [fast]: { id: fast, name: 'Fast fixture' },
            [reasoning]: {
              id: reasoning,
              name: 'Reasoning fixture',
              reasoning: true,
              reasoning_options: { type: 'effort', values: ['low', 'high'] },
            },
          },
        },
      },
    }),
  );
  await writeFile(join(cache, 'models-overlay.json'), JSON.stringify({ fetchedAt, payload: {} }));

  const peer = await connect();
  let sessionId: string;
  try {
    const session = await peer.rpc.request('session/new', { cwd, mcpServers: [] });
    sessionId = session.sessionId;
    assert.equal(session.modes?.currentModeId, 'default');
    const catalog = () =>
      peer.updates.find(
        ({ sessionId: id, update }) =>
          id === sessionId && update['sessionUpdate'] === 'available_commands_update',
      )?.update['availableCommands'] as { name: string }[] | undefined;
    await eventually(() => !!catalog());
    assert.deepEqual(
      ['git', 'init', 'sync'].filter(
        (name) => !catalog()?.some((command) => command.name === name),
      ),
      [],
    );
    assert.match(await peer.prompt(sessionId, '/git status'), /not a git repository/i);
    assert.equal(requests.length, 0);
    summary('ACP v1 initialize, real CLI command catalog and read-only slash command');

    assert.match(await peer.prompt(sessionId, '/init'), /request was rejected/i);
    assert.equal(peer.permissions.length, 1);
    await peer.rpc.request('session/set_mode', { sessionId, modeId: 'plan' });
    assert.match(await peer.prompt(sessionId, '/init'), /plan mode is read-only/i);
    assert.equal(peer.permissions.length, 1);
    assert.equal(await Bun.file(join(cwd, '.wrongstack', 'AGENTS.md')).exists(), false);
    summary('Default approval rejected; Plan denies without an approval request');

    const model = await peer.rpc.request('session/set_config_option', {
      sessionId,
      configId: 'model',
      value: `ollama/${reasoning}`,
    });
    const effort = model.configOptions.find(({ id }) => id === 'thought_level');
    assert.ok(effort, peer.stderr);
    await peer.rpc.request('session/set_config_option', {
      sessionId,
      configId: 'thought_level',
      value: 'high',
    });
    assert.equal(await peer.prompt(sessionId, 'Review the importer. :plan: :solo:'), marker);
    const request = requests.at(-1);
    assert.equal(request?.model, reasoning);
    const content = request?.messages?.findLast(({ role }) => role === 'user')?.content;
    const submitted = Array.isArray(content)
      ? content.map((block) => block.text ?? '').join('')
      : content;
    assert.ok(submitted?.includes('Review the importer.\n\n:plan: :solo:'));
    assert.match(
      systemText(request),
      /## Starting a task/,
      'The ACP system prompt must include the task-start instructions',
    );
    summary('ACP editor workflow tags and task-start instructions reach the provider');
    summary(
      'Changing the model refreshes reasoning choices and routes the real turn to the selected model',
    );

    const override = 'Use the editor-provided instructions.';
    const overrideParams = { cwd, mcpServers: [], systemPrompt: { override } };
    const customSession = await peer.rpc.request('session/new', overrideParams);
    assert.equal(await peer.prompt(customSession.sessionId, 'Confirm the override.'), marker);
    const customInstructions = systemText(requests.at(-1));
    assert.ok(customInstructions.includes(override));
    assert.doesNotMatch(customInstructions, /## Starting a task/);
    summary('An explicit ACP system prompt override replaces the bundled instructions');
  } catch (error) {
    throw new Error(peer.stderr, { cause: error });
  } finally {
    await peer.stop();
  }

  const reopened = await connect();
  try {
    const loaded = await reopened.rpc.request('session/load', { sessionId, cwd, mcpServers: [] });
    assert.equal(loaded.modes?.currentModeId, 'plan');
    assert.deepEqual(
      loaded.configOptions
        ?.filter(({ id }) => id === 'model' || id === 'thought_level')
        .map(({ id, currentValue }) => [id, currentValue]),
      [
        ['model', `ollama/${reasoning}`],
        ['thought_level', 'high'],
      ],
    );
    assert.equal(await reopened.prompt(sessionId, 'Confirm the fixture still answers.'), marker);
    assert.equal(requests.at(-1)?.model, reasoning);
    summary('Mode, model and reasoning effort survive a CLI process restart');
  } finally {
    await reopened.stop();
  }
} finally {
  gateway.stop(true);
  await rm(root, { recursive: true, force: true });
}
