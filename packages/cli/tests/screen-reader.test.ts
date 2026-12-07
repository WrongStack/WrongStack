import { PassThrough } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { parseArgs } from '../src/arg-parser.js';
import { TerminalRenderer } from '../src/renderer.js';
import {
  applyScreenReaderFlags,
  isScreenReaderEnabled,
  stripScreenReaderNoise,
} from '../src/screen-reader.js';

describe('screen-reader accessibility mode', () => {
  it('parses --screen-reader and --ax-screen-reader as boolean flags without swallowing prompts', () => {
    const r1 = parseArgs(['--ax-screen-reader', 'explain this module']);
    expect(r1.flags['ax-screen-reader']).toBe(true);
    expect(r1.positional).toEqual(['explain this module']);

    const r2 = parseArgs(['--screen-reader', 'fix tests']);
    expect(r2.flags['screen-reader']).toBe(true);
    expect(r2.positional).toEqual(['fix tests']);
  });

  it('forces linear REPL flags and NO_COLOR when enabled via flag or env', () => {
    const env: NodeJS.ProcessEnv = {};
    const flags: Record<string, string | boolean> = { tui: true, 'ax-screen-reader': true };
    expect(applyScreenReaderFlags(flags, env)).toBe(true);
    expect(flags['tui']).toBe(false);
    expect(flags['no-tui']).toBe(true);
    expect(flags['no-banner']).toBe(true);
    expect(env['NO_COLOR']).toBe('1');

    expect(isScreenReaderEnabled({}, { WRONGSTACK_SCREEN_READER: '1' })).toBe(true);
    expect(isScreenReaderEnabled({}, {})).toBe(false);
  });

  it('emits linear plain text without box borders, ANSI escapes, or screen clears in TerminalRenderer', () => {
    const out = new PassThrough();
    const err = new PassThrough();
    let stdout = '';
    let stderr = '';
    out.on('data', (chunk) => {
      stdout += String(chunk);
    });
    err.on('data', (chunk) => {
      stderr += String(chunk);
    });

    const renderer = new TerminalRenderer({
      out: out as unknown as NodeJS.WriteStream,
      err: err as unknown as NodeJS.WriteStream,
    });
    renderer.setScreenReader(true);
    expect(renderer.isScreenReader()).toBe(true);

    renderer.clear();
    renderer.writeAgentSummary('\x1b[32mreviewer done\x1b[0m\nFound 2 issues', true);
    renderer.writeWarning('\x1b[33mSlow response\x1b[0m');
    renderer.writeError('Failed to connect');
    renderer.writeInfo('Ready');

    expect(stdout).not.toContain('\x1b[2J');
    expect(stdout).not.toContain('┌');
    expect(stdout).not.toContain('\x1b[');
    expect(stdout).toContain('Completed: reviewer done\nFound 2 issues\n');

    expect(stderr).toBe('Warning: Slow response\nError: Failed to connect\nInfo: Ready\n');
    expect(stripScreenReaderNoise('\x1b[1mhello\x1b[0m\rworld')).toBe('helloworld');
  });
});
