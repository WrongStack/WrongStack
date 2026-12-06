import * as path from 'node:path';
import type { AgentRequest } from '../ports.js';

/** The short argv prompt; the real task text arrives on stdin (no command-line length limit). */
export const STDIN_PROMPT =
  'Carry out the task given in the piped input below. It is your complete instruction.';

export interface WstackCommand {
  command: string;
  /** Arguments that precede the wstack flags (e.g. the CLI entry script for a dev build). */
  prefix: string[];
}

/**
 * Locate the `wstack` to launch, the way the running host launches itself:
 * an explicit override, the running standalone binary, the running CLI
 * entry script, or `wstack` on PATH.
 */
export function resolveWstackCommand(
  env: NodeJS.ProcessEnv = process.env,
  execPath: string = process.execPath,
  argv: readonly string[] = process.argv,
): WstackCommand {
  const override = env['WRONGSTACK_LOOM_WSTACK']?.trim();
  if (override) {
    if (/\.(m?js|ts)$/i.test(override)) return { command: execPath, prefix: [override] };
    return { command: override, prefix: [] };
  }
  if (/^wstack(\.exe)?$/i.test(path.basename(execPath))) return { command: execPath, prefix: [] };
  const entry = argv[1];
  if (entry && /[\\/]cli[\\/]dist[\\/][^\\/]+\.js$/.test(entry))
    return { command: execPath, prefix: [entry] };
  return { command: 'wstack', prefix: [] };
}

/** Flags for one headless agent child (design §4.1). */
export function buildAgentArgs(
  request: AgentRequest,
  hasSystem: boolean,
  hasSchema: boolean,
): string[] {
  const args = [
    '--prompt',
    STDIN_PROMPT,
    '--output-format',
    'stream-json',
    '--no-tui',
    '--no-interactive',
    '--no-banner',
    '--no-models-refresh',
  ];
  if (request.provider) args.push('--provider', request.provider);
  if (request.model) args.push('--model', request.model);
  if (hasSystem) args.push('--append-system-prompt-file', request.files.system);
  if (request.tools !== undefined) {
    // An empty allowlist means "no tools": name a tool that does not exist.
    args.push('--only-tools', request.tools.length ? request.tools.join(',') : 'none');
  }
  if (request.allowedTools?.length) args.push('--allowed-tools', request.allowedTools.join(','));
  if (hasSchema) args.push('--json-schema', request.files.schema);
  if (request.maxCostUsd !== undefined) args.push('--max-budget-usd', String(request.maxCostUsd));
  if (request.maxIterations !== undefined)
    args.push('--max-iterations', String(request.maxIterations));
  if (!request.allowSubagents) args.push('--max-spawns', '0');
  if (request.resumeSessionId) args.push('--resume', request.resumeSessionId);
  return args;
}
