import * as path from 'node:path';
import { LoomError } from '../../errors.js';
import { renderDeep, renderText } from '../../expr/template.js';
import type { ScriptNodeDef } from '../../types.js';
import type { NodeContext, NodeOutcome } from './context.js';

const DEFAULT_SCRIPT_TIMEOUT_MS = 60_000;

/**
 * A ToolFlow program (design §5.6). `code` is fixed text: data reaches it only
 * through `with:`, rendered and handed over as the JSON value `input`, so a
 * webhook payload or a Kanban task can never become code. The host decides
 * which tools the program may call; `tools:` only narrows that set.
 */
export async function runScriptNode(ctx: NodeContext): Promise<NodeOutcome> {
  const node = ctx.node as ScriptNodeDef;
  const runner = ctx.ports.script;
  if (!runner) throw new LoomError('unsupported', 'This host cannot run script nodes');
  const input = renderDeep(node.with ?? {}, ctx.scope);
  const cwd = node.cwd
    ? path.resolve(ctx.meta.projectRoot, renderText(node.cwd, ctx.scope))
    : ctx.meta.projectRoot;
  const started = Date.now();
  const result = await runner.run({
    code: node.code,
    input,
    ...(node.tools ? { tools: node.tools } : {}),
    timeoutMs: node.timeoutMs ?? DEFAULT_SCRIPT_TIMEOUT_MS,
    ...(node.maxCalls ? { maxCalls: node.maxCalls } : {}),
    cwd,
    signal: ctx.signal,
  });
  const output = { value: result.value ?? null, log: result.text, calls: result.calls };
  const usage = { elapsedMs: Date.now() - started };
  if (result.ok) return { ok: true, output, usage };
  return {
    ok: false,
    output,
    usage,
    error: { kind: 'script', message: result.error ?? 'The script failed' },
  };
}
