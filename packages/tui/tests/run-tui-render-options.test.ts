import { PassThrough } from 'node:stream';
import { tuiStreamFlushMs } from '@wrongstack/core/utils';
import { type Instance, type RenderOptions, Text } from 'ink';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountInkApp, tuiRenderMaxFps, tuiRenderOptions } from '../src/run-tui-mount.js';

const ENV_KEYS = ['WRONGSTACK_PERF_PROFILE', 'WSTACK_PERF_PROFILE', 'WRONGSTACK_TUI_INCREMENTAL'];

vi.mock('ink', async (importOriginal) => {
  const ink = await importOriginal<typeof import('ink')>();
  return {
    ...ink,
    render: (node: Parameters<typeof ink.render>[0], options: RenderOptions) =>
      ink.render(node, { ...options, patchConsole: false }),
  };
});

it('repaints unchanged text after clearing a resized terminal', async () => {
  const stdout = Object.assign(new PassThrough(), { isTTY: true, columns: 60, rows: 24 });
  const stdin = Object.assign(new PassThrough(), { isTTY: true });
  let output = '';
  stdout.on('data', (data) => {
    output += String(data);
  });
  const mounted = mountInkApp({
    appElement: createElement(Text, null, 'Resize frame'),
    stdout: stdout as unknown as NodeJS.WriteStream,
    inkStdin: stdin as unknown as NodeJS.ReadStream,
    onRawCtrlC() {},
    onStartupFailure(error) {
      throw error;
    },
  });
  expect(mounted).not.toBeNull();
  const instance = mounted!.instance as Instance;
  try {
    await instance.waitUntilRenderFlush();
    expect(output).toContain('Resize frame');
    output = '';

    stdout.columns = 80;
    stdout.emit('resize');
    await instance.waitUntilRenderFlush();

    const eraseAt = output.indexOf('\x1b[J');
    expect(eraseAt).toBeGreaterThanOrEqual(0);
    expect(output.slice(eraseAt)).toContain('Resize frame');
  } finally {
    mounted!.detachResize();
    instance.unmount();
    await instance.waitUntilExit();
  }
});

describe('TUI render pacing', () => {
  const saved = new Map<string, string | undefined>();

  beforeEach(() => {
    for (const key of ENV_KEYS) {
      saved.set(key, process.env[key]);
      delete process.env[key];
    }
  });

  afterEach(() => {
    for (const key of ENV_KEYS) {
      const value = saved.get(key);
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  it('caps frames high enough that a keystroke is not held for a tenth of a second', () => {
    // Ink throttles every repaint to 1000/maxFps ms, typed characters included.
    expect(1000 / tuiRenderMaxFps()).toBeLessThanOrEqual(34);
    process.env['WRONGSTACK_PERF_PROFILE'] = 'frugal';
    expect(tuiRenderMaxFps()).toBe(15);
  });

  it('paces stream paints no faster than the frame ceiling allows', () => {
    // A flush faster than a frame would only queue renders Ink then drops.
    expect(tuiStreamFlushMs()).toBeGreaterThanOrEqual(1000 / tuiRenderMaxFps());
    process.env['WRONGSTACK_PERF_PROFILE'] = 'frugal';
    expect(tuiStreamFlushMs()).toBeGreaterThanOrEqual(1000 / tuiRenderMaxFps());
  });

  it('hands Ink the streams it was given and writes incrementally by default', () => {
    const inkStdin = {} as NodeJS.ReadStream;
    const stdout = {} as NodeJS.WriteStream;
    const options = tuiRenderOptions({ inkStdin, stdout });
    expect(options.stdin).toBe(inkStdin);
    expect(options.stdout).toBe(stdout);
    expect(options.interactive).toBe(false);
    expect(options.exitOnCtrlC).toBe(false);
    // Ink's console patch would undo silenceTerminal() and draw over the UI.
    expect(options.patchConsole).toBe(false);
    expect(options.maxFps).toBe(30);
    expect(options.incrementalRendering).toBe(true);
  });

  it('keeps a TTY interactive when Ink would infer non-interactive CI output', () => {
    const options = tuiRenderOptions({
      inkStdin: { isTTY: true } as NodeJS.ReadStream,
      stdout: { isTTY: true } as NodeJS.WriteStream,
    });
    expect(options.interactive).toBe(true);
  });

  it('falls back to whole-frame writes when WRONGSTACK_TUI_INCREMENTAL=0', () => {
    process.env['WRONGSTACK_TUI_INCREMENTAL'] = '0';
    const options = tuiRenderOptions({
      inkStdin: {} as NodeJS.ReadStream,
      stdout: {} as NodeJS.WriteStream,
    });
    expect(options.incrementalRendering).toBe(false);
  });
});
