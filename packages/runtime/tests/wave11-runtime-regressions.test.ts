import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { publishLeaderContext } from '../src/acp-leader/acp-leader-context.js';
import { readLeaderSession, writeLeaderSession } from '../src/acp-leader/acp-leader-resume.js';
import { buildPluginOptions } from '../src/plugin-host/external-plugins.js';
import { checkPluginUpdates } from '../src/plugin-management/update-check.js';
import { buildAcpCommand } from '../src/portable-commands/acp.js';
import { buildGitIdCommand } from '../src/portable-commands/gitid.js';

describe('Wave 11 runtime regressions (F1141-F1147)', () => {
  it('F1141: checkPluginUpdates handles Object.prototype plugin names without TypeError', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'ws-f1141-test-'));
    try {
      const p = path.join(dir, 'plugins', 'node_modules', 'toString');
      mkdirSync(p, { recursive: true });
      writeFileSync(
        path.join(p, 'package.json'),
        JSON.stringify({ name: 'toString', version: '1.0.0' }),
      );
      const updates = await checkPluginUpdates({
        config: { plugins: [{ name: 'toString', path: p }] } as never,
        globalRoot: dir,
        fetchImpl: (async () =>
          new Response(JSON.stringify({ version: '2.0.0' }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          })) as never,
      });
      expect(updates).toEqual([{ name: 'toString', current: '1.0.0', latest: '2.0.0' }]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('F1142: buildPluginOptions defines __proto__ extension as own property without mutating prototype', () => {
    const res = buildPluginOptions(
      JSON.parse('{"extensions":{"__proto__":{"polluted":true}}}'),
      [],
    );
    expect(Object.hasOwn(res, '__proto__')).toBe(true);
    expect(Object.getPrototypeOf(res)).toBe(Object.prototype);
    expect((res as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('F1143: /acp children handles cyclic child session graphs without stack overflow', async () => {
    const cmd = buildAcpCommand({} as never);
    const res = await cmd.run('children', {
      model: 'claude-code',
      session: { id: 's1' },
      provider: {
        listNativeChildren: async () => [
          { id: 'c1', parentId: 'leader', state: 'running' },
          { id: 'c1', parentId: 'c1', state: 'running' },
        ],
      },
    } as never);
    expect(res?.message).toBeDefined();
    expect(res?.message).not.toContain('Maximum call stack');
  });

  it('F1144: writeLeaderSession preserves __proto__ sessionId', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'ws-f1144-test-'));
    try {
      await writeLeaderSession(dir, '__proto__', { agentId: 'claude', agentSessionId: 'a2' });
      expect(await readLeaderSession(dir, '__proto__', 'claude')).toBe('a2');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('F1146: publishLeaderContext guards NaN used and negative size', () => {
    const emitted: Array<{ load: number; maxContext: number }> = [];
    const events = {
      emit(_name: string, payload: { load: number; maxContext: number }) {
        emitted.push(payload);
      },
    };
    publishLeaderContext(events as never, 's1', { used: Number.NaN, size: 1000 }, 200_000);
    publishLeaderContext(events as never, 's1', { used: 500, size: -1 }, 200_000);
    expect(Number.isFinite(emitted[0]?.load)).toBe(true);
    expect(emitted[1]?.maxContext).toBe(200_000);
  });

  it('F1147: /gitid set ... --session works without patchProfileConfig', async () => {
    const res = await buildGitIdCommand({} as never).run(
      'set Alice alice@example.com --session',
      {} as never,
    );
    expect(res?.message).toContain('session only');
  });
});
