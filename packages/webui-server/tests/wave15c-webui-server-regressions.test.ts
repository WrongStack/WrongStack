import { execFileSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { handleGitHistory } from '../src/server/git-history.js';
import { chatStateFor } from '../src/server/loom-chat-view.js';
import { projectSideEffectsSummary } from '../src/server/session-journal-side-effects.js';
import { SpecsWebSocketHandler } from '../src/server/specs-ws-handler.js';

const tempDirs: string[] = [];
afterEach(async () => {
  while (tempDirs.length > 0) {
    const d = tempDirs.pop();
    if (d) await fs.rm(d, { recursive: true, force: true }).catch(() => {});
  }
});

describe('Wave 15C webui-server regressions (F1266-F1269)', () => {
  it('F1266: handleGitHistory falls back to defaults on NaN limit/skip', async () => {
    const base = await fs.mkdtemp(path.join(os.tmpdir(), 'w15c-f1266-'));
    tempDirs.push(base);
    execFileSync('git', ['init', '-b', 'main'], { cwd: base, stdio: 'pipe' });
    execFileSync(
      'git',
      [
        '-c',
        'user.name=Test',
        '-c',
        'user.email=test@example.com',
        'commit',
        '--allow-empty',
        '-m',
        'init',
      ],
      { cwd: base, stdio: 'pipe' },
    );
    let sent: { payload?: { commits?: unknown[]; error?: string } } = {};
    const ws = {
      readyState: 1,
      send: (raw: string) => {
        sent = JSON.parse(raw);
      },
    } as never;
    await handleGitHistory(ws, base, { limit: Number.NaN, skip: Number.NaN });
    expect(sent.payload?.error).toBeUndefined();
    expect(sent.payload?.commits).toHaveLength(1);
  });

  it('F1267: chatStateFor handles prototype-key sessionId without crashing', async () => {
    const base = await fs.mkdtemp(path.join(os.tmpdir(), 'w15c-f1267-'));
    tempDirs.push(base);
    const res = await chatStateFor(
      { engine: { runs: { getMeta: async () => null } } } as never,
      'toString',
      'tok-1',
      path.join(base, 'chat.json'),
    );
    expect(res.runs).toEqual([]);
  });

  it('F1268: projectSideEffectsSummary counts prototype-key tool and risk names numerically', async () => {
    const store = {
      list: async () => [{ id: 's1' }],
      load: async () => ({
        events: [
          {
            type: 'side_effect',
            toolUseId: '1',
            toolName: 'toString',
            risk: 'constructor',
            ts: '2026-01-01T00:00:00Z',
            input: {},
          },
        ],
      }),
    } as never;
    const summary = await projectSideEffectsSummary(store, {});
    expect(summary.byTool['toString']).toBe(1);
    expect(summary.byRisk['constructor']).toBe(1);
  });

  it('F1269: SpecsWebSocketHandler.dispose detaches close and error listeners', async () => {
    const base = await fs.mkdtemp(path.join(os.tmpdir(), 'w15c-f1269-'));
    tempDirs.push(base);
    const handler = new SpecsWebSocketHandler(path.join(base, 'specs'), path.join(base, 'graphs'));
    const ws = Object.assign(new EventEmitter(), { readyState: 1, send: () => {} });
    handler.addClient(ws as never);
    expect(ws.listenerCount('close')).toBe(1);
    expect(ws.listenerCount('error')).toBe(1);
    handler.dispose();
    expect(ws.listenerCount('close')).toBe(0);
    expect(ws.listenerCount('error')).toBe(0);
  });
});
