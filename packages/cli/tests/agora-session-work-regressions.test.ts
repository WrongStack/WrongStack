import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { AgoraLedger } from '../src/agora/ledger.js';
import { installAgoraSession } from '../src/agora/session.js';
import { AgoraWork } from '../src/agora/work.js';

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('agora session and work regressions', () => {
  it('keeps shared mesh startup alive when beforeRun preempts standby (F3104)', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agora-f3104-'));
    const startGate = deferred<void>();
    let startCalls = 0;
    let inboxCalls = 0;
    let startAborted = false;
    const notifications: string[] = [];
    let registeredExt: {
      beforeRun: (ctx: { signal?: AbortSignal }, input: { text: string }) => Promise<void>;
    } | null = null;

    const client = {
      async callTool(tool: string, _args: unknown, opts?: { signal?: AbortSignal }) {
        const signal = opts?.signal;
        if (tool === 'workspace_status') {
          startCalls++;
          if (startCalls === 1) {
            return await new Promise((resolve, reject) => {
              const onAbort = () => {
                startAborted = true;
                reject(new Error('aborted'));
              };
              signal?.addEventListener('abort', onAbort, { once: true });
              void startGate.promise.then(() => {
                signal?.removeEventListener('abort', onAbort);
                resolve({ content: [{ type: 'text', text: JSON.stringify({ phase: 'ready' }) }] });
              });
            });
          }
          return { content: [{ type: 'text', text: JSON.stringify({ phase: 'ready' }) }] };
        }
        if (tool === 'inbox') {
          inboxCalls++;
          return { content: [{ type: 'text', text: JSON.stringify({ messages: [] }) }] };
        }
        if (tool === 'inbox_wait') {
          return await new Promise((_resolve, reject) => {
            signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
          });
        }
        return { content: [{ type: 'text', text: '{}' }] };
      },
    };

    const registry = {
      describe: () => [{ name: 'agora-mesh', enabled: true }],
      describeTools: () => [
        { name: 'workspace_status' },
        { name: 'inbox' },
        { name: 'inbox_wait' },
      ],
      getHostToolPolicy: () => ({ permission: 'auto' }),
      ensureConnected: async () => client,
    };

    const agent = {
      ctx: { session: { id: 'sess-f3104' } },
      extensions: {
        registerSystemPromptContributor: () => () => {},
        register: (ext: typeof registeredExt) => {
          registeredExt = ext;
          return () => {};
        },
      },
      tools: {
        get: () => undefined,
        register() {},
        registerScoped: () => () => {},
        exposeToProvider() {},
        unregister() {},
        wrap: () => () => {},
      },
    };

    const handle = installAgoraSession({
      interactive: true,
      registry: registry as never,
      agent: agent as never,
      cwd: dir,
      stateDir: dir,
      notify: (msg) => notifications.push(msg),
    });
    expect(handle).toBeDefined();

    try {
      handle!.startup();
      for (let i = 0; i < 50 && startCalls === 0; i++) {
        await new Promise((r) => setImmediate(r));
      }
      expect(startCalls).toBe(1);

      const p = registeredExt!.beforeRun(
        { signal: new AbortController().signal },
        { text: 'read your agora-mesh inbox' },
      );
      startGate.resolve();
      await p;

      expect(startAborted).toBe(false);
      expect(inboxCalls).toBe(2);
      expect(notifications.some((n) => n.includes('unavailable'))).toBe(false);
    } finally {
      await handle!.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('clears local claim and leases on handoff even if lease_release fails (F3105)', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agora-f3105-'));
    try {
      fs.writeFileSync(path.join(dir, 'a.txt'), 'hello\n');
      const ledger = new AgoraLedger(dir, 'run1', dir);
      const work = new AgoraWork(dir, ledger, async (tool) => {
        if (tool === 'task_claim') return { ok: true };
        if (tool === 'lease_acquire') return { lease_id: 'L1' };
        if (tool === 'handoff') return { ok: true };
        if (tool === 'lease_release') throw new Error('lease already released');
        return { ok: true };
      });
      const opts = { signal: new AbortController().signal } as never;
      const tool = work.tool();
      await tool.execute({ action: 'claim', cardId: 'card-1' }, {} as never, opts);
      await tool.execute({ action: 'lease', path: 'a.txt' }, {} as never, opts);
      const res = (await tool.execute(
        { action: 'handoff', to: 'peer', message: 'take over' },
        {} as never,
        opts,
      )) as { outstandingLeases?: string[] };

      expect(res.outstandingLeases).toEqual(['a.txt']);
      const state = await ledger.read();
      expect(state.cardId).toBeUndefined();
      expect(state.files).toEqual([]);
      expect(state.leases).toEqual({});

      await tool.execute({ action: 'claim', cardId: 'card-2' }, {} as never, opts);
      expect((await ledger.read()).cardId).toBe('card-2');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
