import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { type AgoraDoctorOptions, agoraDoctorChecks } from '../src/agora/doctor.js';
import { resetAgoraHostForTests } from '../src/agora/host-protocol.js';
import type { SubcommandDeps } from '../src/subcommands/contracts.js';
import { doctorCmd } from '../src/subcommands/handlers/diag-doctor.js';

const HOST = { source: 'env' as const, socket: '/run/agora.sock', token: 't' };
const MESH_CONFIG = {
  mcpServers: {
    'agora-mesh': {
      name: 'agora-mesh',
      transport: 'stdio' as const,
      command: 'agora',
      args: ['mesh', 'stdio'],
      enabled: true,
    },
  },
  mesh: { onNotify: 'turn' as const },
};

let tempDir: string | undefined;
afterEach(async () => {
  resetAgoraHostForTests();
  if (tempDir) await rm(tempDir, { recursive: true, force: true });
  tempDir = undefined;
});

function checks(options: Partial<AgoraDoctorOptions> = {}) {
  return agoraDoctorChecks({
    host: HOST,
    config: MESH_CONFIG,
    cwd: '/tmp',
    platform: 'linux',
    socketProbe: async () => ({ ok: true }),
    meshProbe: async () => ({ ok: true }),
    ...options,
  });
}

describe('agoraDoctorChecks', () => {
  it('reports all three paths ok when the socket and mesh answer', async () => {
    const result = await checks();
    expect(result.map((check) => check.name)).toEqual([
      'agora report socket',
      'agora mesh',
      'agora wake',
    ]);
    expect(result.every((check) => check.status === 'ok')).toBe(true);
  });

  it('fails the socket check and warns the wake check when the socket is unreachable', async () => {
    const result = await checks({
      socketProbe: async () => ({ ok: false, error: 'ECONNREFUSED' }),
    });
    expect(result[0]).toMatchObject({ name: 'agora report socket', status: 'fail' });
    expect(result[0]?.detail).toContain('ECONNREFUSED');
    expect(result[2]).toMatchObject({ name: 'agora wake', status: 'warn' });
  });

  it('requires both socket and token', async () => {
    const result = await checks({
      host: { source: 'flag' },
      config: MESH_CONFIG,
    });
    expect(result[0]).toMatchObject({ status: 'fail' });
    expect(result[0]?.detail).toContain('AGORA_AGENT_SOCKET');
  });

  it('uses the Windows command fallback for a non-pipe socket', async () => {
    const host = {
      source: 'env' as const,
      socket: 'C:\\agora\\report',
      token: 't',
      agentBin: 'C:\\agora\\agora.exe',
    };
    const missing = await checks({
      host,
      platform: 'win32',
      fileExists: async () => false,
    });
    expect(missing[0]).toMatchObject({ status: 'fail' });
    expect(missing[0]?.detail).toContain('AGORA_AGENT_BIN not found');
    const present = await checks({
      host,
      platform: 'win32',
      fileExists: async () => true,
    });
    expect(present[0]).toMatchObject({ status: 'ok' });
    expect(present[0]?.detail).toContain('command fallback ready');
  });

  it('probes a Windows pipe socket directly', async () => {
    let probedPath: string | undefined;
    const result = await checks({
      host: { source: 'env', socket: '\\\\.\\pipe\\agora-1', token: 't' },
      platform: 'win32',
      socketProbe: async (socketPath) => {
        probedPath = socketPath;
        return { ok: true };
      },
    });
    expect(probedPath).toBe('\\\\.\\pipe\\agora-1');
    expect(result[0]?.status).toBe('ok');
  });

  it('reports mesh config absence and wake mode outcomes', async () => {
    const noMesh = await checks({
      config: { mcpServers: {}, mesh: { onNotify: 'turn' } },
    });
    expect(noMesh[1]).toMatchObject({ status: 'fail' });
    expect(noMesh[2]).toMatchObject({ status: 'fail' });

    const banner = await checks({ config: { ...MESH_CONFIG, mesh: { onNotify: 'banner' } } });
    expect(banner[2]).toMatchObject({ status: 'warn' });
    expect(banner[2]?.detail).toContain('banner only');

    const off = await checks({ config: { ...MESH_CONFIG, mesh: { onNotify: 'off' } } });
    expect(off[2]).toMatchObject({ status: 'warn' });
    expect(off[2]?.detail).toContain('disabled');
  });

  it('reports the mesh probe error and ignores non-Agora handlers', async () => {
    const result = await checks({
      meshProbe: async (name, server) => {
        expect(name).toBe('agora-mesh');
        expect(server.command).toBe('agora');
        return { ok: false, error: 'spawn ENOENT' };
      },
    });
    expect(result[1]).toMatchObject({ status: 'fail' });
    expect(result[1]?.detail).toContain('spawn ENOENT');
  });
});

describe('doctorCmd Agora checks', () => {
  function makeDeps(
    dir: string,
    flags: Record<string, string | boolean>,
  ): {
    deps: SubcommandDeps;
    output: string[];
  } {
    const output: string[] = [];
    const deps = {
      config: {
        version: 1,
        provider: 'p',
        model: 'm',
        providers: { p: { apiKey: 'k' } },
        context: {},
        tools: {},
        mcpServers: {},
      },
      renderer: { write: (text: string) => output.push(text) },
      reader: {},
      modelsRegistry: { ageSeconds: async () => 60 },
      paths: {
        secretsKey: path.join(dir, '.key'),
        projectSessions: path.join(dir, 'sessions'),
      },
      vault: {},
      cwd: dir,
      projectRoot: dir,
      userHome: dir,
      flags,
    } as unknown as SubcommandDeps;
    return { deps, output };
  }

  it('shows the Agora checks only when launched by Agora', async () => {
    tempDir = await mkdtemp(path.join(tmpdir(), 'agora-doctor-'));
    const hostRun = makeDeps(tempDir, { 'from-agora': true });
    resetAgoraHostForTests({ source: 'flag' });
    await doctorCmd([], hostRun.deps);
    const hostText = hostRun.output.join('');
    expect(hostText).toContain('agora report socket');
    expect(hostText).toContain('agora mesh');
    expect(hostText).toContain('agora wake');

    const plain = makeDeps(path.join(tempDir, 'plain'), {});
    resetAgoraHostForTests();
    await doctorCmd([], plain.deps);
    expect(plain.output.join('')).not.toContain('agora report socket');
  });
});
