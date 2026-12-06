import { toErrorMessage } from '@wrongstack/core/utils';
import type { NestedToolCaller } from '@wrongstack/contracts/types';
import type { ScriptRequest, ScriptResult, ScriptRunner } from '@wrongstack/loom';
import type { SubcommandDeps } from '../contracts.js';

/** First line of the wrapped program's return: compact JSON holds no newline. */
const VALUE_MARK = '__loom_value__:';

/**
 * The program text tool_script runs: the node's code as an inner function,
 * `input` bound to the rendered `with:` map (a JSON literal, never spliced
 * text), and the return value serialized behind a marker so the node gets the
 * value itself rather than tool_script's presentation text.
 */
export function wrapScript(code: string, input: unknown): string {
  const literal = JSON.stringify(JSON.stringify(input ?? null));
  return [
    `const input = JSON.parse(${literal});`,
    'const __loomValue = await (async () => {',
    code,
    '})();',
    `return ${JSON.stringify(VALUE_MARK)} + JSON.stringify(__loomValue === undefined ? null : __loomValue);`,
  ].join('\n');
}

export function parseScriptText(text: string): { value: unknown; calls: number } {
  const first = text.split('\n', 1)[0] ?? '';
  let value: unknown = null;
  if (first.startsWith(VALUE_MARK)) {
    try {
      value = JSON.parse(first.slice(VALUE_MARK.length));
    } catch {
      value = null;
    }
  }
  const calls = Number(/; calls: (\d+);/.exec(text)?.[1] ?? 0);
  return { value, calls };
}

type ScriptDeps = Pick<SubcommandDeps, 'config' | 'toolRegistry'>;

/**
 * Script runs in flight in this process. `ToolGateway.close()` also shuts the
 * process-wide codebase-index host down, so only the last run to finish may
 * close; closing earlier would cut off a concurrent run's index calls (a `map`
 * over script nodes, or two queue runs under `serve`).
 */
let activeRuns = 0;

/**
 * `script` nodes on ToolFlow (`tool_script`), every tool call going through a
 * tool gateway: the read-only default, widened only by the user's own
 * `--allow` grants. A gateway per run keeps runs apart (tool_script refuses
 * to nest on a shared context) and brings the code index up to date with
 * what earlier nodes changed.
 */
export function scriptRunner(deps: ScriptDeps, projectRoot: string, allow: string[]): ScriptRunner {
  return {
    async run(request: ScriptRequest): Promise<ScriptResult> {
      const gw = await import('../../tool-gateway.js');
      const registry = gw.resolveGatewayRegistry(deps.toolRegistry, deps.config);
      const toolScript = registry.get('tool_script');
      if (!toolScript) {
        return { ok: false, text: '', calls: 0, error: 'ToolFlow (tool_script) is not available' };
      }
      activeRuns += 1;
      let gateway: Awaited<ReturnType<typeof gw.createToolGateway>>;
      try {
        gateway = await gw.createToolGateway({
          registry,
          config: deps.config,
          cwd: request.cwd,
          projectRoot,
          yolo: false,
          allow,
          whitelist: request.tools ? new Set(request.tools) : null,
          oneShot: true,
        });
      } catch (err) {
        activeRuns -= 1;
        throw err;
      }
      try {
        const ctx = gw.makeServeContext(
          request.cwd,
          projectRoot,
          request.signal,
          gw.resolveServeFsRestriction(deps.config),
        );
        ctx.catalogTools = [...gateway.tools];
        const nested: NestedToolCaller = async (call) => {
          const result = await gateway.call(
            call.name,
            (call.input ?? {}) as Record<string, unknown>,
            { cwd: request.cwd },
          );
          if (result.kind === 'not_exposed') {
            // Loom has no --yolo: point only at the grant it does take.
            const reason = gw
              .withheldReason(gateway, registry, call.name)
              .replace(' (or --yolo for every capability)', '');
            return { content: reason, isError: true };
          }
          if (result.kind === 'confirm_required') {
            return {
              content: `Tool "${call.name}" needs a confirmation a pipeline cannot give; run Loom with --allow for its capability.`,
              isError: true,
            };
          }
          if (call.resultFormat === 'data' && !result.isError) {
            try {
              return { content: result.content, isError: false, data: JSON.parse(result.content) };
            } catch {
              return { content: result.content, isError: false };
            }
          }
          return { content: result.content, isError: result.isError };
        };
        ctx.nestedToolCall = nested;
        try {
          const text = String(
            await toolScript.execute(
              {
                script: wrapScript(request.code, request.input),
                timeout_ms: request.timeoutMs,
                ...(request.maxCalls ? { max_calls: request.maxCalls } : {}),
              },
              ctx,
              { signal: request.signal, toolUseId: `loom-script-${Date.now().toString(36)}` },
            ),
          );
          const parsed = parseScriptText(text);
          return { ok: true, value: parsed.value, text, calls: parsed.calls };
        } catch (err) {
          const message = toErrorMessage(err);
          const calls = Number(/(\d+) tool calls?/.exec(message)?.[1] ?? 0);
          return { ok: false, text: message, calls, error: message };
        }
      } finally {
        activeRuns -= 1;
        if (activeRuns === 0) await gateway.close();
      }
    },
  };
}
