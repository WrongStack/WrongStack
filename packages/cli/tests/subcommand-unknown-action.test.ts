import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { exportCmd } from '../src/subcommands/handlers/export.js';
import { modeldiagCmd } from '../src/subcommands/handlers/modeldiag.js';
import {
  renderDeepHelp,
  renderFocusedHelp,
} from '../src/subcommands/handlers/per-subcommand-help.js';
import { sessionsCmd } from '../src/subcommands/handlers/sessions-config.js';

let dir: string;
let out: string;
let err: string;

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ws-unknown-action-'));
  out = '';
  err = '';
});

afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

function deps(extra: object = {}) {
  return {
    cwd: dir,
    flags: {},
    config: { provider: 'p', model: 'm', providers: {} },
    paths: { cacheDir: dir, globalRoot: dir },
    renderer: {
      write: (s: string) => {
        out += s;
      },
      writeError: (s: string) => {
        err += s;
      },
    },
    sessionStore: {
      list: vi.fn(async () => [{ id: 's1', startedAt: 'now', tokenTotal: 1, title: 'First' }]),
    },
    ...extra,
  } as never;
}

// F3204: `wstack sessions delete <id>` printed the list and exited 0, so a
// script took the session for deleted.
describe('wstack sessions with an action it does not have', () => {
  it.each(['delete', 'show', 'config', 'resume'])('%s fails instead of listing', async (action) => {
    expect(await sessionsCmd([action, 's1'], deps())).toBe(1);
    expect(out).toBe('');
    expect(err).toContain(action);
  });

  it('points resume at the command that works', async () => {
    await sessionsCmd(['resume', 's1'], deps());
    expect(err).toContain('wstack resume s1');
  });

  it.each([[[]], [['list']]])('%j still lists', async (args) => {
    expect(await sessionsCmd(args, deps())).toBe(0);
    expect(out).toContain('First');
  });

  it('help offers only actions that exist', () => {
    const renderer = {
      write: (s: string) => {
        out += s;
      },
    } as never;
    renderFocusedHelp('sessions', renderer);
    for (const sub of ['list', 'fork', 'fleet']) renderDeepHelp(`sessions:${sub}`, renderer);
    renderDeepHelp('rewind:--resume', renderer);
    expect(out).toContain('wstack resume <id>');
    expect(out).not.toMatch(/sessions (show|resume|config)|\bshow <id>/);
  });
});

// F3205: a mistyped action ran the full report and exited 0.
it('wstack modeldiag refuses an unknown action', async () => {
  expect(await modeldiagCmd(['evla'], deps())).toBe(1);
  expect(err).toContain('evla');
  expect(out).toBe('');
});

// F3206: a failed write escaped the handler as a raw exception.
it('wstack export reports a file it cannot write', async () => {
  await fs.mkdir(path.join(dir, 'taken'));
  const sessionStore = {
    load: vi.fn(async () => ({
      metadata: { id: 's1', startedAt: '2026-01-01T00:00:00Z', model: 'm', provider: 'p' },
      messages: [],
      events: [],
      usage: { input: 0, output: 0 },
    })),
  };
  expect(await exportCmd(['s1', '--out', 'taken'], deps({ sessionStore }))).toBe(1);
  expect(err).toContain('Export failed');
  expect(out).toBe('');
});
