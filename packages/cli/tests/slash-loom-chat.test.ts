import { existsSync, mkdirSync, mkdtempSync, promises as fsp, rmSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { RunStore, type RunMeta } from '@wrongstack/loom';
import { buildLoomCommand } from '../src/slash-commands/loom.js';
import type { LoomChatDeps } from '../src/slash-commands/loom-chat.js';

const RUN_ID = /lr_[0-9]{14}_[0-9a-f]{6}$/;

let root: string;
let projectDir: string;
let command: ReturnType<typeof buildLoomCommand>;
let spawned: { args: string[] }[];
let registered: boolean;

const defaultDeps = (): LoomChatDeps => ({
  spawn: (_command, args) => {
    spawned.push({ args: [...args] });
    return { unref() {} };
  },
  runDirExists: () => registered,
  delay: async () => {},
});

/** Build the command for one conversation (`sessionId`), or a host without one. */
const buildCommand = (sessionId?: string) => {
  const projectRoot = path.join(root, 'project');
  command = buildLoomCommand(
    {
      paths: { globalRoot: path.join(root, 'home'), projectDir },
      projectRoot,
      cwd: projectRoot,
      ...(sessionId === undefined ? {} : { sessionRef: { current: { id: sessionId } } }),
    } as never,
    defaultDeps(),
  );
};

beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), 'slash-loom-chat-'));
  projectDir = path.join(root, 'home', 'p');
  mkdirSync(projectDir, { recursive: true });
  spawned = [];
  registered = true;
  buildCommand('s1');
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const store = () => new RunStore(path.join(projectDir, 'loom', 'runs'));
const run = async (args: string) =>
  ((await command.run(args, {} as never)) as { message: string }).message;

async function seed(
  over: Partial<RunMeta> & { runId?: string; detail?: string } = {},
): Promise<string> {
  const { detail, ...rest } = over;
  const runId = rest.runId ?? RunStore.newRunId();
  const at = new Date().toISOString();
  const meta: RunMeta = {
    runId,
    pipelineId: 'demo',
    pipelineRef: null,
    revision: 'rev',
    pipelineText: '',
    tier: 'project',
    projectRoot: '/x',
    inputs: {},
    trigger: { kind: 'manual', detail: detail ?? 'chat:s1' },
    status: 'running',
    createdAt: at,
    updatedAt: at,
  };
  await store().create({ ...meta, ...rest });
  return runId;
}

/** A run parked on an approval whose journal seq is `seq`. */
async function seedWaiting(detail = 'chat:s1', seq = 7): Promise<string> {
  const runId = await seed({ status: 'waiting', detail });
  await store().append(runId, {
    seq,
    at: new Date().toISOString(),
    type: 'approval.requested',
    request: { node: 'review', attempt: 1, message: 'Ship it?', options: ['approve', 'reject'] },
  });
  return runId;
}

describe('/loom chat', () => {
  it('fails closed without a real session identity', async () => {
    buildCommand();
    expect(await run('chat')).toMatch(/needs this conversation's session identity/);
    expect(await run('chat approve approve')).toMatch(/needs this conversation's session identity/);
    expect(spawned).toHaveLength(0);
  });

  it('lists only runs started by this conversation', async () => {
    const mine = await seed();
    const other = await seed({ detail: 'chat:s2' });
    const web = await seed({ detail: 'webui' });
    const message = await run('chat');
    expect(message).toContain(mine);
    expect(message).not.toContain(other);
    expect(message).not.toContain(web);
  });

  it('shows the waiting request with its seq in scoped status', async () => {
    const runId = await seedWaiting();
    const message = await run(`chat status ${runId}`);
    expect(message).toContain('waiting');
    expect(message).toContain('review (seq 7)');
    expect(message).toContain('Ship it?');
    expect(message).toContain('/loom chat approve <approve|reject>');
  });

  it('includes the resulting output in scoped status', async () => {
    const runId = await seed({ status: 'success', output: { result: 'All good' } });
    const message = await run(`chat status ${runId}`);
    expect(message).toContain('output result: All good');
  });

  it('redirects foreign runs to the project-wide view', async () => {
    const foreign = await seed({ detail: 'webui' });
    const message = await run(`chat status ${foreign}`);
    expect(message).toMatch(/was not started from this conversation/);
    expect(message).toContain('/loom logs');
  });

  it('reports a missing run the way the store does', async () => {
    expect(await run('chat status lr_20990101000000_abc123')).toMatch(/^loom: No run/);
  });

  it('answers chat help for an unknown action', async () => {
    expect(await run('chat explode')).toMatch(/^Usage: \/loom chat/);
  });
});

describe('/loom chat approve', () => {
  it('sends the fenced approval for the single waiting run', async () => {
    const runId = await seedWaiting();
    const message = await run('chat approve approve');
    expect(spawned).toHaveLength(1);
    expect(spawned[0]?.args).toEqual(['loom', 'approve', runId, 'approve', '--approval-seq', '7']);
    expect(message).toContain(runId);
  });

  it('honors an explicit --approval-seq override', async () => {
    const runId = await seedWaiting();
    await run('chat approve approve --approval-seq 5');
    expect(spawned[0]?.args).toEqual(['loom', 'approve', runId, 'approve', '--approval-seq', '5']);
  });

  it('rejects a malformed --approval-seq', async () => {
    await seedWaiting();
    expect(await run('chat approve approve --approval-seq x')).toMatch(/--approval-seq must be/);
    expect(await run('chat approve approve --approval-seq 0')).toMatch(/--approval-seq must be/);
    expect(spawned).toHaveLength(0);
  });

  it('fast-fails a choice the request does not offer', async () => {
    await seedWaiting();
    const message = await run('chat approve banana');
    expect(spawned).toHaveLength(0);
    expect(message).toMatch(/'banana' is not one of approve, reject/);
  });

  it('shows the request with its seq when no choice is given', async () => {
    const runId = await seedWaiting();
    const message = await run('chat approve');
    expect(spawned).toHaveLength(0);
    expect(message).toContain(runId);
    expect(message).toContain('(seq 7)');
    expect(message).toContain('Ship it?');
    expect(message).toContain('<approve|reject>');
  });

  it('asks to disambiguate several waiting runs', async () => {
    const a = await seedWaiting();
    const b = await seedWaiting();
    const message = await run('chat approve');
    expect(spawned).toHaveLength(0);
    expect(message).toContain(a);
    expect(message).toContain(b);
    expect(message).toMatch(/name the run id/);
  });

  it('approves an explicit run id with the captured seq', async () => {
    const runId = await seedWaiting();
    await run(`chat approve ${runId} reject`);
    expect(spawned[0]?.args).toEqual(['loom', 'approve', runId, 'reject', '--approval-seq', '7']);
  });

  it('rejects run ids from other conversations', async () => {
    const foreign = await seedWaiting('webui');
    const message = await run(`chat approve ${foreign} approve`);
    expect(spawned).toHaveLength(0);
    expect(message).toMatch(/was not started from this conversation/);
    expect(message).toContain('/loom approve');
  });

  it('refuses a run that is not waiting', async () => {
    const runId = await seed();
    expect(await run(`chat approve ${runId} approve`)).toMatch(/is not waiting for an approval/);
    expect(spawned).toHaveLength(0);
  });

  it('says when nothing waits', async () => {
    await seed();
    expect(await run('chat approve approve')).toMatch(/Nothing in this conversation is waiting/);
  });
});

describe('/loom run from chat', () => {
  it('returns the preallocated run id and registers typed JSON inputs', async () => {
    const message = await run(`run demo topic=x --inputs-json '{"topic":"y","n":2}'`);
    const id = message.match(/lr_[0-9]{14}_[0-9a-f]{6}/)?.[0];
    expect(id).toBeDefined();
    expect(message).toMatch(/launched from this conversation and registered/);
    expect(spawned).toHaveLength(1);
    expect(spawned[0]?.args).toEqual([
      'loom',
      'run',
      'demo',
      'topic=x',
      '--run-id',
      id,
      '--trigger-detail',
      'chat:s1',
      '--inputs-file',
      expect.any(String),
    ]);
    const inputsFile = spawned[0]?.args.at(-1) ?? 'missing-inputs-file';
    expect(inputsFile).toContain(id);
    const inputs = JSON.parse(await fsp.readFile(inputsFile, 'utf8')) as Record<string, unknown>;
    expect(inputs).toEqual({ topic: 'y', n: 2 });
    expect(inputs['n']).toBe(2);
  });

  it('reports starting semantics before the run registers', async () => {
    registered = false;
    const message = await run('run demo');
    expect(message).toMatch(/has not registered yet/);
    expect(message).toMatch(/\/loom chat status /);
    expect(message).toMatch(/lr_[0-9]{14}_[0-9a-f]{6}/);
  });

  it('keeps the name=value syntax without materializing an inputs file', async () => {
    const message = await run('run demo topic=x');
    expect(spawned).toHaveLength(1);
    expect(spawned[0]?.args).toEqual([
      'loom',
      'run',
      'demo',
      'topic=x',
      '--run-id',
      expect.stringMatching(RUN_ID),
      '--trigger-detail',
      'chat:s1',
    ]);
    expect(existsSync(path.join(projectDir, 'loom', 'drivers', 'inputs'))).toBe(false);
    expect(message).toMatch(/registered/);
  });

  it('rejects flags the chat launch owns', async () => {
    expect(await run('run demo --run-id lr_20990101000000_abc123')).toMatch(
      /--run-id` is allocated by \/loom/,
    );
    expect(await run('run demo --trigger-detail webui')).toMatch(/--trigger-detail` is stamped/);
    expect(spawned).toHaveLength(0);
  });

  it('rejects conflicting input forms', async () => {
    expect(await run(`run demo --inputs-file x.json --inputs-json '{}'`)).toMatch(
      /either --inputs-file or --inputs-json/,
    );
    expect(spawned).toHaveLength(0);
  });

  it('rejects malformed JSON inputs', async () => {
    expect(await run(`run demo --inputs-json '{oops'`)).toMatch(/must be a JSON object/);
    expect(await run(`run demo --inputs-json '[1]'`)).toMatch(/must be a JSON object/);
    expect(await run('run demo --inputs-json')).toMatch(/must be a JSON object/);
    expect(spawned).toHaveLength(0);
  });

  it('demands a pipeline ref', async () => {
    expect(await run('run')).toMatch(/^Usage: \/loom run /);
    expect(spawned).toHaveLength(0);
  });
});

describe('/loom run without a session identity', () => {
  it('keeps the legacy launch verbatim', async () => {
    buildCommand();
    const message = await run('run demo topic=x');
    expect(spawned).toHaveLength(1);
    expect(spawned[0]?.args).toEqual(['loom', 'run', 'demo', 'topic=x']);
    expect(message).toMatch(/^Started `wstack loom run demo topic=x` in the background\./);
  });

  it('rejects typed JSON inputs outside a chat launch', async () => {
    buildCommand();
    expect(await run(`run demo --inputs-json '{}'`)).toMatch(/needs a chat launch/);
    expect(spawned).toHaveLength(0);
  });
});

describe('project-wide drives preserved', () => {
  it('keeps resume and retry launches exactly as before', async () => {
    const message = await run('resume lr_20990101000000_abc123');
    expect(spawned[0]?.args).toEqual(['loom', 'resume', 'lr_20990101000000_abc123']);
    expect(message).toMatch(
      /^Started `wstack loom resume lr_20990101000000_abc123` in the background\.\nFollow it with \/loom runs and \/loom logs <run-id>\.\nIts output: .+/s,
    );
    await run('retry lr_20990101000000_abc123 --node build');
    expect(spawned[1]?.args).toEqual([
      'loom',
      'retry',
      'lr_20990101000000_abc123',
      '--node',
      'build',
    ]);
  });
});
