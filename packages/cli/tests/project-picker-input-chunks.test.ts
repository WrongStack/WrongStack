/**
 * The raw-mode project picker (`/project switch` without arguments) receives
 * keys as stdin chunks. A terminal delivers pasted or fast-typed text as ONE
 * multi-character chunk; the old handler only understood one-character chunks
 * and escape sequences, kept any other chunk in its buffer forever, and from
 * then on ignored every key — Enter, Esc and Ctrl+C included — leaving the
 * terminal stuck in raw mode.
 */
import { EventEmitter } from 'node:events';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import stringWidth from 'string-width';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runProjectPicker } from '../src/project-picker.js';

class FakeStdin extends EventEmitter {
  isTTY = true;
  isRaw = false;
  setRawMode(value: boolean) {
    this.isRaw = value;
    return this;
  }
  isPaused() {
    return false;
  }
  resume() {
    return this;
  }
  pause() {
    return this;
  }
}

let dir: string;
let cfg: string;
let stdin: FakeStdin;

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'picker-chunks-'));
  cfg = path.join(dir, 'config.json');
  await fs.writeFile(
    path.join(dir, 'projects.json'),
    JSON.stringify({
      projects: [
        {
          name: 'alpha',
          // Project paths are searchable. A random temp suffix containing "be"
          // would also match alpha and make selection depend on the directory.
          root: path.resolve(path.parse(dir).root, 'projects', 'alpha'),
          slug: 'alpha-111111',
          lastSeen: '2026-01-02',
        },
        { name: 'beta', root: path.join(dir, 'beta'), slug: 'beta-222222', lastSeen: '2026-01-01' },
      ],
    }),
  );
  stdin = new FakeStdin();
  vi.spyOn(process, 'stdin', 'get').mockReturnValue(stdin as never);
  vi.spyOn(process, 'stdout', 'get').mockReturnValue({
    isTTY: true,
    columns: 80,
    rows: 24,
    write: () => true,
  } as never);
});

afterEach(async () => {
  vi.restoreAllMocks();
  await fs.rm(dir, { recursive: true, force: true });
});

/** Start the picker, feed the chunks, and report whether it settled in time. */
async function drive(chunks: string[]) {
  const pending = runProjectPicker({ globalConfigPath: cfg });
  await vi.waitFor(() => expect(stdin.listenerCount('data')).toBe(1));
  expect(stdin.isRaw).toBe(true);
  for (const chunk of chunks) stdin.emit('data', Buffer.from(chunk));
  return Promise.race([
    pending.then((value) => ({ settled: true as const, value })),
    new Promise<{ settled: false }>((resolve) =>
      setTimeout(() => resolve({ settled: false }), 300),
    ),
  ]);
}

describe('project picker input chunks', () => {
  it('reads a pasted q as filter text, not the quit shortcut', async () => {
    let output = '';
    Object.assign(process.stdout, {
      write: (text: string) => {
        output += text;
        return true;
      },
    });
    await expect(drive(['\x1b[200~q\x1b[201~', '\x7fbeta\r'])).resolves.toEqual({
      settled: true,
      value: { kind: 'project', key: 'beta-222222' },
    });
    expect(stripVTControlCharacters(output)).toContain('q█');
  });

  it('does not execute an action when a filter has no matches', async () => {
    await expect(drive(['does-not-exist\r', '\x03'])).resolves.toEqual({
      settled: true,
      value: undefined,
    });
  });

  it('lets the user deliberately navigate to actions after an empty result', async () => {
    await expect(drive(['does-not-exist\x1b[B\r'])).resolves.toEqual({
      settled: true,
      value: { kind: 'action', key: 'new-session', action: 'new-session' },
    });
  });

  it('cancels before a fast Enter can select a project', async () => {
    await expect(drive(['\x1b', '\r'])).resolves.toEqual({ settled: true, value: undefined });
  });

  it('keeps focus and long filters within a short, narrow screen', async () => {
    let output = '';
    const out = process.stdout;
    Object.assign(out, {
      columns: 24,
      rows: 8,
      write: (text: string) => {
        output += text;
        return true;
      },
    });
    await drive(['\x1b[B', '界'.repeat(50) + 'xyz', '\x03']);
    const frames = output
      .split('\x1b[2J')
      .slice(1)
      .map((s) => stripVTControlCharacters(s).trimEnd());
    expect(frames[1]).toMatch(/▸.*beta/);
    expect(frames.at(-1)).toContain('xyz█');
    expect(frames.at(-1)).toContain('No matches');
    for (const frame of frames) {
      const rows = frame.split('\n');
      expect(rows.length).toBeLessThanOrEqual(8);
      for (const row of rows) expect(stringWidth(row)).toBeLessThanOrEqual(24);
    }
  });

  it('restores cooked mode on selection', async () => {
    await expect(drive(['\r'])).resolves.toEqual({
      settled: true,
      value: { kind: 'project', key: 'alpha-111111' },
    });
    expect(stdin.isRaw).toBe(false);
  });

  it('releases the close handler when the user has left the picker', async () => {
    await expect(drive(['\x03'])).resolves.toEqual({ settled: true, value: undefined });
    expect(stdin.listenerCount('close')).toBe(0);
  });

  it('selects a filtered project when keys arrive one per chunk', async () => {
    await expect(drive(['b', 'e', '\r'])).resolves.toEqual({
      settled: true,
      value: { kind: 'project', key: 'beta-222222' },
    });
  });

  it('applies a pasted multi-character filter and still accepts Enter', async () => {
    await expect(drive(['be', '\r'])).resolves.toEqual({
      settled: true,
      value: { kind: 'project', key: 'beta-222222' },
    });
  });

  it('handles a whole "filter + Enter" burst delivered in one chunk', async () => {
    await expect(drive(['be\r'])).resolves.toEqual({
      settled: true,
      value: { kind: 'project', key: 'beta-222222' },
    });
  });

  it('still quits on Ctrl+C after a multi-character chunk', async () => {
    await expect(drive(['xy', '\x03'])).resolves.toEqual({ settled: true, value: undefined });
  });

  it.each([['\x1b[B\r'], ['\x1b', '[B\r'], ['\x1b[', 'B\r'], ['\x1b[C', '\x1b[B', '\r']])(
    'consumes exactly one escape sequence before processing the following keys: %j',
    async (...chunks) => {
      await expect(drive(chunks)).resolves.toEqual({
        settled: true,
        value: { kind: 'project', key: 'beta-222222' },
      });
      expect(stdin.isRaw).toBe(false);
      expect(stdin.listenerCount('data')).toBe(0);
    },
  );

  it('keeps arrow-key escape sequences and a lone Escape working', async () => {
    await expect(drive(['\x1b[B', '\r'])).resolves.toEqual({
      settled: true,
      value: { kind: 'project', key: 'beta-222222' },
    });
    await expect(drive(['\x1b'])).resolves.toEqual({ settled: true, value: undefined });
  });
});
