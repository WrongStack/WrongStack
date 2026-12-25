/**
 * Runs a command the MODEL wrote (a marked acceptance criterion) with exactly
 * the rights of the worker that did the task: a throwaway agent from the same
 * factory, its own `bash` tool and its own ToolExecutor. The user's deny rules,
 * the destructive-command guard, hooks, the sandbox and the cleaned environment
 * therefore apply to it as they do to any command the worker runs itself.
 *
 * A direct spawn would skip all of them. Nobody can answer a prompt here, so
 * everything but a plain "allowed" is a refusal, never a pass.
 */
import { accessSync } from 'node:fs';
import * as path from 'node:path';
import type { ToolUseBlock } from '@wrongstack/contracts/types';
import type { AgentFactory } from '@wrongstack/coordination';
import { tokenizeCommand } from './command-tokens.js';

export type SddCommandOutcome =
  | { kind: 'exit'; code: number | null; timedOut: boolean }
  /** The command did not run. */
  | { kind: 'refused'; reason: string };

export type SddCommandRunner = (input: {
  command: string;
  cwd: string;
  timeoutMs: number;
}) => Promise<SddCommandOutcome>;

const SHELL_BUILTINS = new Set(['cd', 'test', '[', 'export', 'set', 'true', 'false', 'echo', '!']);

/**
 * Whether the text starts with a program that exists. `run:` and `verify:` are
 * also how people begin a sentence ("Verify: the page opens"); such a criterion
 * is for the judge and must not fail the task as an unknown command.
 */
function looksRunnable(command: string, cwd: string): boolean {
  if (/^make (?:sure|certain)\b/i.test(command)) return false;
  const program = tokenizeCommand(command)?.find((token) => !/^\w+=/.test(token));
  if (!program) return false;
  if (SHELL_BUILTINS.has(program)) return true;
  const dirs = /[\\/]/.test(program)
    ? [cwd]
    : (process.env['PATH'] ?? '').split(path.delimiter).map((dir) => dir.replace(/^"|"$/g, ''));
  const extensions =
    process.platform === 'win32'
      ? ['', ...(process.env['PATHEXT'] ?? '.COM;.EXE;.BAT;.CMD').split(';')]
      : [''];
  return dirs.some(
    (dir) =>
      dir !== '' &&
      extensions.some((extension) => {
        try {
          accessSync(path.resolve(dir, program + extension));
          return true;
        } catch {
          return false;
        }
      }),
  );
}

export function makeAgentCommandRunner(
  factory: AgentFactory,
  /** The conversation that owns the run: its YOLO+ setting counts, no other tab's. */
  originSessionId?: string | undefined,
): SddCommandRunner {
  let sequence = 0;
  return async ({ command, cwd, timeoutMs }) => {
    if (!looksRunnable(command, cwd)) {
      return { kind: 'refused', reason: 'it does not start with a program that exists here' };
    }
    const id = `sdd-verify-command-${sequence++}`;
    const worker = await factory({
      id,
      role: 'executor',
      name: 'Verification Command',
      cwd,
      disabledTools: ['delegate'],
      ...(originSessionId ? { originSessionId } : {}),
    });
    try {
      const { agent } = worker;
      // An external agent (ACP) has no tools of ours to run this with.
      if (!agent.toolExecutor || !agent.tools?.get('bash')) {
        return { kind: 'refused', reason: 'the worker has no shell tool' };
      }
      const seen: { exit?: SddCommandOutcome } = {};
      // Same tool, same permission checks; only the raw exit code is kept.
      agent.tools.wrap('bash', ({ executeStream: _stream, ...tool }) => ({
        ...tool,
        execute: async (input, ctx, opts) => {
          const output = await tool.execute(input, ctx, opts);
          const raw = output as { exit_code?: unknown; timed_out?: unknown };
          seen.exit = {
            kind: 'exit',
            code: typeof raw.exit_code === 'number' ? raw.exit_code : null,
            timedOut: raw.timed_out === true,
          };
          return output;
        },
      }));
      const use: ToolUseBlock = {
        type: 'tool_use',
        id,
        name: 'bash',
        input: { command, timeout_ms: timeoutMs },
      };
      const { outputs } = await agent.toolExecutor.executeBatch([use], agent.ctx, 'sequential');
      if (seen.exit) return seen.exit;
      const result = outputs[0]?.result;
      const detail =
        result?.type === 'tool_result' && typeof result.content === 'string'
          ? result.content.slice(0, 300)
          : 'it needs an approval nobody can give during a run';
      return { kind: 'refused', reason: detail };
    } finally {
      await worker.dispose?.();
    }
  };
}
