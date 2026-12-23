import { describe, expect, it, vi } from 'vitest';
import { parseArgs } from '../src/arg-parser.js';
import { handleHelpVersionShortCircuit } from '../src/boot/short-circuit-flags.js';
import {
  renderDeepHelpToString,
  renderFocusedHelpToString,
} from '../src/subcommands/handlers/per-subcommand-help.js';
import { helpCmd, versionCmd } from '../src/subcommands/handlers/version-help.js';

async function run(argv: string[]) {
  const { positional, flags } = parseArgs(argv);
  const handler = positional[0] === 'version' ? versionCmd : helpCmd;
  let out = '';
  const code = await handler(positional.slice(1), {
    flags,
    renderer: {
      write: (s: string) => {
        out += s;
      },
    },
  } as Parameters<typeof handler>[1]);
  expect(code).toBe(0);
  return out.trim();
}

describe('positional information commands', () => {
  it.each([
    ['version', '--json'],
    ['help', 'models', 'add'],
  ])('answers %s before profile boot', async (...argv) => {
    const expected = await run(argv);
    let output = '';
    const spy = vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      output += String(chunk);
      return true;
    });
    try {
      expect(await handleHelpVersionShortCircuit(argv)).toBe(0);
      expect(output.trim()).toBe(expected);
    } finally {
      spy.mockRestore();
    }
  });
  it('honors --json after parsing version flags', async () => {
    expect(JSON.parse(await run(['version', '--json']))).toMatchObject({
      name: 'wrongstack',
      version: expect.any(String),
    });
    expect(await run(['version', '--json=false'])).toMatch(/^WrongStack /);
  });
  it('uses the existing focused help for a command', async () => {
    expect(await run(['help', 'models'])).toBe(renderFocusedHelpToString('models')?.trim());
  });
  it('uses the delegated help body for a nested command', async () => {
    expect(await run(['help', 'models', 'add'])).toBe(renderDeepHelpToString('models:add')?.trim());
  });
});
