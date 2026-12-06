import { describe, expect, it } from 'vitest';
import type { SubcommandDeps } from '../src/subcommands/contracts.js';
import {
  DEFAULT_UP_HOST,
  DEFAULT_UP_HQ_PORT,
  DEFAULT_UP_WEBUI_PORT,
  parseUpArgs,
  runUpCommand,
  type UpServiceHost,
} from '../src/subcommands/handlers/up.js';

function makeDeps(flags: Record<string, unknown> = {}) {
  const out: string[] = [];
  const err: string[] = [];
  const deps = {
    cwd: '/repo',
    projectRoot: '/repo',
    flags,
    renderer: {
      write(text: string) {
        out.push(text);
      },
      writeError(text: string) {
        err.push(text);
      },
    },
  } as unknown as SubcommandDeps;
  return { deps, out, err };
}

describe('wstack up subcommand', () => {
  it('parses defaults, flags, and rejects invalid ports or unknown subcommands', () => {
    expect(parseUpArgs([], {})).toEqual({
      action: 'start',
      host: DEFAULT_UP_HOST,
      port: DEFAULT_UP_WEBUI_PORT,
      hqPort: DEFAULT_UP_HQ_PORT,
      withHq: true,
      open: true,
      json: false,
    });
    expect(parseUpArgs(['status', '--port=4000', '--no-hq', '--json'], {})).toEqual({
      action: 'status',
      host: DEFAULT_UP_HOST,
      port: 4000,
      hqPort: DEFAULT_UP_HQ_PORT,
      withHq: false,
      open: false,
      json: true,
    });
    expect(() => parseUpArgs(['--port', '70000'], {})).toThrow(RangeError);
    expect(() => parseUpArgs(['bogus'], {})).toThrow(/Unknown subcommand/);
  });

  it('starts HQ and WebUI, emits JSON summary, and stops services in reverse order on shutdown', async () => {
    const lifecycle: string[] = [];
    const host: UpServiceHost = {
      async startHq({ host: h, port }) {
        lifecycle.push(`start:hq:${h}:${port}`);
        return {
          name: 'hq',
          url: `http://${h}:${port}`,
          async stop() {
            lifecycle.push('stop:hq');
          },
        };
      },
      async startWebui({ host: h, port }) {
        lifecycle.push(`start:webui:${h}:${port}`);
        return {
          name: 'webui',
          url: `http://${h}:${port}`,
          async stop() {
            lifecycle.push('stop:webui');
          },
        };
      },
      async probeHealth(name, url) {
        return { name, url, healthy: true, statusCode: 200 };
      },
      async waitForShutdown() {
        lifecycle.push('shutdown');
      },
    };

    const { deps, out, err } = makeDeps({ json: true });
    const code = await runUpCommand(['--port', '4100', '--hq-port', '4101'], deps, host);
    expect(code).toBe(0);
    expect(err).toEqual([]);
    const parsed = JSON.parse(out.join('')) as {
      ok: boolean;
      services: Array<{ name: string; url: string }>;
    };
    expect(parsed.ok).toBe(true);
    expect(parsed.services).toEqual([
      { name: 'hq', url: 'http://127.0.0.1:4101' },
      { name: 'webui', url: 'http://127.0.0.1:4100' },
    ]);
    expect(lifecycle).toEqual([
      'start:hq:127.0.0.1:4101',
      'start:webui:127.0.0.1:4100',
      'shutdown',
      'stop:webui',
      'stop:hq',
    ]);
  });

  it('rolls back already-started HQ if WebUI fails to start', async () => {
    const stopped: string[] = [];
    const host: UpServiceHost = {
      async startHq() {
        return {
          name: 'hq',
          url: 'http://127.0.0.1:3848',
          async stop() {
            stopped.push('hq');
          },
        };
      },
      async startWebui() {
        throw new Error('EADDRINUSE');
      },
      async probeHealth(name, url) {
        return { name, url, healthy: false };
      },
      async waitForShutdown() {},
    };

    const { deps, err } = makeDeps();
    const code = await runUpCommand([], deps, host);
    expect(code).toBe(1);
    expect(stopped).toEqual(['hq']);
    expect(err.join('')).toContain('EADDRINUSE');
  });

  it('probes WebUI and HQ health in status mode and exits 1 when both are down', async () => {
    const host: UpServiceHost = {
      async startHq() {
        throw new Error('unused');
      },
      async startWebui() {
        throw new Error('unused');
      },
      async probeHealth(name, url) {
        return { name, url, healthy: false, error: 'ECONNREFUSED' };
      },
      async waitForShutdown() {},
    };

    const { deps, out } = makeDeps({ json: true });
    const code = await runUpCommand(['status'], deps, host);
    expect(code).toBe(1);
    const payload = JSON.parse(out.join('')) as {
      ok: boolean;
      services: Array<{ name: string; healthy: boolean }>;
    };
    expect(payload.ok).toBe(false);
    expect(payload.services.map((s) => s.name)).toEqual(['webui', 'hq']);
  });
});
