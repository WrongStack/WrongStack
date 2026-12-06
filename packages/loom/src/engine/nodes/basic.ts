import * as path from 'node:path';
import { renderDeep, renderText } from '../../expr/template.js';
import type { CheckNodeDef, SetNodeDef } from '../../types.js';
import type { NodeContext, NodeOutcome } from './context.js';

const LOG_TAIL_LINES = 400;

/** Variables every hermetic check keeps so shells and toolchains still start. */
const BASE_ENV = [
  'PATH',
  'Path',
  'PATHEXT',
  'HOME',
  'USERPROFILE',
  'SystemRoot',
  'TEMP',
  'TMP',
  'ComSpec',
  'APPDATA',
  'LOCALAPPDATA',
];

function checkEnv(node: CheckNodeDef): Record<string, string> {
  const source = process.env;
  const names = node.env ? [...BASE_ENV, ...node.env] : Object.keys(source);
  const out: Record<string, string> = {};
  for (const name of names) {
    const value = source[name];
    if (value !== undefined) out[name] = value;
  }
  return out;
}

export async function runCheckNode(ctx: NodeContext): Promise<NodeOutcome> {
  const node = ctx.node as CheckNodeDef;
  const command = renderText(node.run, ctx.scope);
  const cwd = node.cwd
    ? path.resolve(ctx.meta.projectRoot, renderText(node.cwd, ctx.scope))
    : ctx.meta.projectRoot;
  const outputFile = ctx.file('check.log');
  const started = Date.now();
  const result = await ctx.ports.shell.run({
    command,
    cwd,
    env: checkEnv(node),
    ...(node.timeoutMs ? { timeoutMs: node.timeoutMs } : {}),
    outputFile,
    signal: ctx.signal,
    onSpawn: (pid) => ctx.spawned(pid, outputFile),
  });
  const lines = result.log.split(/\r?\n/);
  const log = lines.slice(Math.max(0, lines.length - LOG_TAIL_LINES)).join('\n');
  const output = { command, exitCode: result.exitCode, timedOut: result.timedOut, log };
  const usage = { elapsedMs: Date.now() - started };
  if (result.timedOut)
    return {
      ok: false,
      output,
      usage,
      error: { kind: 'timeout', message: `Timed out after ${node.timeoutMs} ms` },
    };
  if (result.exitCode === null && !result.cancelled) {
    return {
      ok: false,
      output,
      usage,
      error: { kind: 'spawn', message: log.trim() || 'The check could not start' },
    };
  }
  return { ok: result.exitCode === 0, output, usage };
}

export async function runSetNode(ctx: NodeContext): Promise<NodeOutcome> {
  const node = ctx.node as SetNodeDef;
  const vars = renderDeep(node.vars ?? {}, ctx.scope) as Record<string, unknown>;
  return { ok: true, output: vars, setVars: vars };
}

export async function runSwitchNode(): Promise<NodeOutcome> {
  return { ok: true, output: null };
}
