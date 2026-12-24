import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BOOLEAN_FLAGS, parseArgs } from '../../src/arg-parser.js';
import { checkLaunchInput, LAUNCH_VALUE_FLAGS } from '../../src/boot/unknown-launch-input.js';

const COMMANDS = ['config', 'update', 'sessions', 'auth', 'help', 'quick'];
const check = (...argv: string[]) => checkLaunchInput({ ...parseArgs(argv), commands: COMMANDS });

describe('mistyped launch input', () => {
  it('stops a mistyped flag instead of dropping the task it swallowed', () => {
    expect(check('--restrictd', 'fix it')).toEqual({
      message: 'Unknown option --restrictd. Did you mean --restricted?\n',
      stop: true,
    });
    expect(check('--safemode', 'fix it')?.message).toContain('--safe-mode');
    expect(check('--modle', 'gpt', 'fix it')?.message).toContain('--model');
  });

  it('only reports an unknown flag that resembles none, with the value it took', () => {
    expect(check('--nosuchflag', 'fix it')).toEqual({
      message: 'Unknown option --nosuchflag is ignored, with its value "fix it".\n',
      stop: false,
    });
  });

  it('does not send a mistyped command to the model', () => {
    expect(check('confg')).toMatchObject({ stop: true });
    expect(check('confg')?.message).toContain('Did you mean "wstack config"?');
    expect(check('udpate')?.message).toContain('"wstack update"');
  });

  it('lets tasks, commands and known flags through', () => {
    for (const argv of [
      [],
      ['hello'],
      ['confg is broken, fix it'],
      ['fix', 'the', 'confg'],
      ['--', '--restrictd'],
      ['config', '--restrictd'],
      ['--yolo', '--model', 'x', 'fix it'],
      ['--webui', '--webui-port', '4000'],
      ['-c', 'next step'],
    ]) {
      expect(check(...argv), argv.join(' ')).toBeUndefined();
    }
  });

  const root = resolve(import.meta.dirname, '../../../..');
  const known = new Set([...BOOLEAN_FLAGS, ...LAUNCH_VALUE_FLAGS, 'simpleui-retired']);

  it('knows every flag that the launch code reads', () => {
    const src = join(root, 'packages/cli/src');
    const missing = new Set<string>();
    for (const file of readdirSync(src, { recursive: true, encoding: 'utf8' })) {
      const path = file.replaceAll('\\', '/');
      if (!path.endsWith('.ts') || /(^|\/)(slash-commands|subcommands)\//.test(path)) continue;
      const text = readFileSync(join(src, file), 'utf8');
      const names = [
        ...text.matchAll(/[fF]lags\??\.?\[\s*'([a-z][a-z0-9-]+)'/g),
        ...text.matchAll(/pick\(flags, '([a-z-]+)'/g),
        ...[...text.matchAll(/flag(?:Value|Boolean)\(\[([^\]]*)\]/g)].flatMap((call) => [
          ...(call[1] ?? '').matchAll(/'([a-z-]+)'/g),
        ]),
      ];
      for (const [, name] of names) if (name && !known.has(name)) missing.add(name);
    }
    expect([...missing]).toEqual([]);
  });

  it('knows every flag that the docs show for a launch', () => {
    const missing = new Set<string>();
    for (const file of ['README.md', 'docs/webui.md', 'docs/subcommands/hq.md']) {
      const text = readFileSync(join(root, file), 'utf8');
      for (const [launch] of text.matchAll(
        /wstack(?: --[a-z][a-z-]*(?:[= ][^\s`|-][^\s`|]*)?)+/g,
      )) {
        for (const [, name] of launch.matchAll(/--([a-z][a-z-]*)/g)) {
          if (name && !known.has(name)) missing.add(name);
        }
      }
    }
    expect([...missing]).toEqual([]);
  });
});
