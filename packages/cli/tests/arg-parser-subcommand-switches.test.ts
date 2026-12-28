import { describe, expect, it } from 'vitest';
import { parseArgs } from '../src/arg-parser.js';
import { parseUpArgs } from '../src/subcommands/handlers/up.js';

describe('subcommand switches do not take the next word', () => {
  it.each([
    ['no-open', ['up', '--no-open', 'status'], ['up', 'status']],
    ['no-hq', ['up', '--no-hq', 'status'], ['up', 'status']],
    ['again', ['hq', 'keys', 'push', '--again', 'openai'], ['hq', 'keys', 'push', 'openai']],
    ['replace', ['hq', 'enroll', '--replace', 'http://h', 't'], ['hq', 'enroll', 'http://h', 't']],
    ['remove-keys', ['hq', '--remove-keys', 'unenroll'], ['hq', 'unenroll']],
    ['keep-sandbox', ['bench', '--keep-sandbox', 'run'], ['bench', 'run']],
    ['docker', ['bench', '--docker', 'run'], ['bench', 'run']],
    ['restart-service', ['sage', '--restart-service', 'sync'], ['sage', 'sync']],
  ])('--%s', (name, argv, positional) => {
    const parsed = parseArgs(argv);
    expect(parsed.flags[name]).toBe(true);
    expect(parsed.positional).toEqual(positional);
  });

  it('`up --no-open status` probes; it does not start the servers', () => {
    const { positional, flags } = parseArgs(['up', '--no-open', 'status']);
    expect(parseUpArgs(positional.slice(1), flags)).toMatchObject({
      action: 'status',
      open: false,
    });
  });
});
