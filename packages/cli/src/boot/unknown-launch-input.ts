import { BOOLEAN_FLAGS } from '../arg-parser.js';

/** Flags with a value that a launch reads; the switches are in `BOOLEAN_FLAGS`. */
export const LAUNCH_VALUE_FLAGS: readonly string[] = [
  'allow',
  'allowed-tools',
  'append-system-prompt',
  'append-system-prompt-file',
  'ask',
  'autonomy',
  'chimera-auto-fix',
  'cwd',
  'data-dir',
  'director',
  'disallowed-tools',
  'eternal',
  'family',
  'goal',
  'host',
  'hq-allowlist',
  'hq-public-url',
  'hq-token-ttl',
  'hq-trusted-proxy-hops',
  'http',
  'http-port',
  'icons',
  'json-schema',
  'max-budget-usd',
  'mcp-config',
  'metrics-port',
  'mode',
  'model',
  'only-tools',
  'output-format',
  'package-manager',
  'password',
  'pm',
  'port',
  'prompt',
  'provider',
  'public-url',
  'public-ws-url',
  'remote',
  'replay',
  'resume',
  'skills-dir',
  'system-prompt',
  'tls-cert',
  'tls-key',
  'token',
  'webui-host',
  'webui-port',
  'webui-public-url',
  'webui-public-ws-url',
  'webui-token',
  'ws-port',
  'wstack-bin',
];

/** Edit distance in which swapping two neighbouring letters counts as one edit. */
function typoDistance(a: string, b: string): number {
  const rows = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  const at = (i: number, j: number) => rows[i]?.[j] ?? 0;
  for (let j = 1; j <= b.length; j++) rows[0]![j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let best = Math.min(at(i - 1, j) + 1, at(i, j - 1) + 1, at(i - 1, j - 1) + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        best = Math.min(best, at(i - 2, j - 2) + 1);
      }
      rows[i]![j] = best;
    }
  }
  return at(a.length, b.length);
}

/** The name `typed` most likely stands for; undefined when none is close. */
function likelyMeant(typed: string, names: Iterable<string>): string | undefined {
  if (typed.length < 4) return undefined;
  let limit = typed.length < 7 ? 1 : 2;
  let found: string | undefined;
  for (const name of names) {
    if (name.length < 4 || Math.abs(name.length - typed.length) > limit) continue;
    const distance = typoDistance(typed, name);
    // A tie goes to the name of the same length: --modle is --model, not --mode.
    const sameLength = name.length === typed.length && found?.length !== typed.length;
    if (distance > limit || (found && distance === limit && !sameLength)) continue;
    found = name;
    limit = distance;
  }
  return found;
}

export interface LaunchInputProblem {
  /** Text for stderr. */
  message: string;
  /** True when the launch must not go on. */
  stop: boolean;
}

/**
 * Mistyped flags and commands of a launch (not of a subcommand, which checks
 * its own). An unknown flag takes the next word as its value, so
 * `wstack --restrictd "fix it"` dropped the task and started unrestricted, and
 * `wstack confg` sent "confg" to the model. A likely typo stops the launch;
 * any other unknown flag is only reported, because it may be read elsewhere.
 */
export function checkLaunchInput(input: {
  flags: Readonly<Record<string, string | boolean>>;
  positional: readonly string[];
  commands: readonly string[];
}): LaunchInputProblem | undefined {
  const { flags, positional, commands } = input;
  const first = positional[0];
  if (first !== undefined && commands.includes(first)) return undefined;
  const known = new Set([...BOOLEAN_FLAGS, ...LAUNCH_VALUE_FLAGS]);
  const ignored: string[] = [];
  for (const [name, value] of Object.entries(flags)) {
    if (name.length < 2 || name === 'simpleui-retired' || known.has(name)) continue;
    const meant = likelyMeant(name, known);
    if (meant) {
      return {
        message: `Unknown option --${name}. Did you mean --${meant}?\n`,
        stop: true,
      };
    }
    ignored.push(
      typeof value === 'string'
        ? `Unknown option --${name} is ignored, with its value ${JSON.stringify(value)}.\n`
        : `Unknown option --${name} is ignored.\n`,
    );
  }
  if (positional.length === 1 && first !== undefined && /^[a-z][a-z-]*$/.test(first)) {
    const meant = likelyMeant(first, commands);
    if (meant) {
      return {
        message:
          `Unknown command "${first}". Did you mean "wstack ${meant}"?\n` +
          `To send it as a task: wstack --prompt "${first}"\n`,
        stop: true,
      };
    }
  }
  return ignored.length ? { message: ignored.join(''), stop: false } : undefined;
}
