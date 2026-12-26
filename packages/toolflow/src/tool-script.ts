/**
 * `tool_script` — WrongStack ToolFlow: the model writes one short JavaScript program
 * that calls tools as async functions, loops over and filters their results,
 * and only the value it returns goes back into the conversation.
 *
 * The program runs in QuickJS compiled to WebAssembly: no filesystem, network,
 * process, `require` or `import`. Its only way to affect anything is a tool
 * call, and every call goes through the agent's own gate
 * (`ctx.nestedToolCall`): the same validation, hooks, permission check, user
 * confirmation and journaling as a call the model made itself.
 *
 * What stops a script: its wall-clock timeout (`timeout_ms`, 0 = none), the
 * user interrupting the run, a stretch of computation that never pauses (the
 * VM runs on the host's event loop, which an endless loop would freeze past
 * any abort), and the tool memory guard. There is no call budget unless the
 * model sets `max_calls`, and nothing it returns is cut: large results are
 * spooled by the executor like any tool's output.
 *
 * @module toolflow/tool-script
 */
import type { NestedToolCaller, Tool } from '@wrongstack/contracts/types';
import { TOOL_MEMORY_GUARD_BYTES } from '@wrongstack/contracts/types';
import { toolDiscoveryMetadata } from '@wrongstack/contracts/types/tool';
import type { QuickJSContext, QuickJSHandle, QuickJSWASMModule } from 'quickjs-emscripten-core';
import { formatToolCatalogSignatures, formatToolSignature } from './compact-signature.js';
import { SCRIPT_RUNNING_META_KEY, takeScriptTurn } from './script-turn.js';
import { stripTypeScriptToJs } from './strip-typescript.js';
import {
  attachApiGlobal,
  attachModelsGlobal,
  attachToolShortcuts,
  type ToolCallMode,
} from './tool-script-bindings.js';

export interface ToolScriptInput {
  script: string;
  description?: string | undefined;
  timeout_ms?: number | undefined;
  max_calls?: number | undefined;
}

export const TOOL_SCRIPT_NAME = 'tool_script';
/** Set on the context while a script runs. */
const RESERVED_TOOL_HELPERS = new Set(['call', 'data', 'json', 'names', 'describe', 'signatures']);
const RESERVED_FUNCTION_PROPS = new Set([
  'name',
  'length',
  'call',
  'apply',
  'bind',
  'prototype',
  'toString',
  'arguments',
  'caller',
]);
const INPUT_ERROR_HINT_RE =
  /\b(invalid|required|expected|validation|missing|schema|must be|unknown property|unexpected property)\b/i;

const VM_HELPERS_BOOTSTRAP = `
globalThis.mapConcurrent = async function mapConcurrent(items, concurrency, fn) {
  const list = Array.from(items);
  if (list.length === 0) return [];
  const limit = Math.max(1, Math.min(list.length, Math.floor(Number(concurrency) || 1)));
  const results = new Array(list.length);
  let next = 0;
  async function worker() {
    while (next < list.length) {
      const idx = next++;
      results[idx] = await fn(list[idx], idx);
    }
  }
  await Promise.all(Array.from({ length: limit }, worker));
  return results;
};
`;

function maybeAppendSignatureHint(message: string, tool: Tool | undefined): string {
  if (!tool?.inputSchema?.properties || Object.keys(tool.inputSchema.properties).length === 0) {
    return message;
  }
  if (message.includes('Expected signature:') || !INPUT_ERROR_HINT_RE.test(message)) {
    return message;
  }
  return `${message}\nExpected signature: ${formatToolSignature(tool)}`;
}

const DEFAULT_TIMEOUT_MS = 120_000;
/** The longest delay a Node timer takes. */
const MAX_TIMER_MS = 2 ** 31 - 1;
/**
 * The longest the program may compute without pausing at an `await`. The VM
 * runs on the host's event loop: while it computes, nothing else in the
 * process runs, not even the abort that would stop it.
 */
const MAX_UNPAUSED_MS = 5_000;
/** QuickJS's native stack; deeper recursion is an error, not a crash. */
const STACK_LIMIT_BYTES = 1024 * 1024;

let quickJs: Promise<QuickJSWASMModule> | undefined;

/** Loaded on first use: nothing pays for WebAssembly until a script runs. */
function loadQuickJs(): Promise<QuickJSWASMModule> {
  quickJs ??= (async () => {
    const [{ newQuickJSWASMModuleFromVariant }, variant] = await Promise.all([
      import('quickjs-emscripten-core'),
      import('@jitl/quickjs-singlefile-mjs-release-sync'),
    ]);
    return newQuickJSWASMModuleFromVariant(variant.default);
  })();
  quickJs.catch(() => {
    quickJs = undefined;
  });
  return quickJs;
}

/** `timeout_ms`: unset → the default, 0 → no limit. */
function scriptTimeout(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return DEFAULT_TIMEOUT_MS;
  if (value === 0) return undefined;
  return Math.min(Math.max(1, Math.floor(value)), MAX_TIMER_MS);
}

/** `max_calls`: unset → no limit. */
function callLimit(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 1
    ? Math.floor(value)
    : undefined;
}

function render(value: unknown): string {
  if (value === undefined) return '(the script returned nothing)';
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value, null, 2) ?? String(value);
  } catch {
    return String(value);
  }
}

const TURN_REFUSALS = {
  nested: 'A tool script cannot run inside another tool script.',
  'unfinished-calls':
    'An earlier tool script started calls that still run. Wait for them to finish, then try again.',
  aborted: 'The script was stopped: the run was stopped.',
};

/** The error a script failure is reported as, with what already ran. */
class ToolScriptError extends Error {}

interface RunState {
  vm: QuickJSContext;
  /** `done` once the call settled; a call not done is still running. */
  calls: Array<{ name: string; ok: boolean; done: boolean }>;
  logs: string[];
  logChars: number;
  /** Console output past the memory guard that was not kept. */
  droppedLogLines: number;
  /** Deferred results not yet handed back; disposed if the run is cut short. */
  pending: Set<{ dispose(): void; alive: boolean }>;
  enteredAt: number | undefined;
  stopped: string | undefined;
  toolResultBytes: number;
}

function callSummary(calls: RunState['calls']): string {
  if (calls.length === 0) return 'no tool calls';
  const counts = new Map<string, number>();
  for (const call of calls) counts.set(call.name, (counts.get(call.name) ?? 0) + 1);
  const failed = calls.filter((call) => call.done && !call.ok).length;
  const parts = [...counts].map(([name, n]) => (n > 1 ? `${name} ×${n}` : name));
  return `${calls.length} tool call${calls.length === 1 ? '' : 's'}: ${parts.join(', ')}${failed ? ` (${failed} failed)` : ''}`;
}

export const toolScriptTool: Tool<ToolScriptInput, string> = {
  name: TOOL_SCRIPT_NAME,
  category: 'Meta',
  toolflow: { hidden: true },
  description:
    'WrongStack ToolFlow: run a short JavaScript program that calls tools as async functions and returns only its result.',
  usageHint:
    'WRONGSTACK TOOLFLOW — compose several tool calls in one step:\n\n' +
    '- `script` is the body of an async JavaScript or TypeScript function: use `await`, loops, and `return` the value you want back.\n' +
    '- Set `description` to a short human-readable purpose shown in the activity history. Await every tool call before returning.\n' +
    '- Call a tool as `await tools.read({ path: "src/a.ts" })`, via namespace `await tools.codebase.search({ query: "x" })`, or `await tools.call("codebase-search", { query: "x" })`. ' +
    'Each call returns the tool result as text (JSON.parse it when it is JSON) and throws when the tool fails.\n' +
    '- `Promise.all` runs calls side by side; `mapConcurrent(items, limit, fn)` bounds concurrency; `console.log` lines come back with the result.\n' +
    '- `api(query?)` discovers tools synchronously with zero tool calls: call `api()` for the compact namespace index, `api("codebase")` for a namespace, or `api("read")` / `api(["read", "grep"])` for exact signatures.\n' +
    '- `tools.names()` lists the enabled catalog, including deferred tools. `tools.signatures(filter?)` returns compact TypeScript signatures for discovery without a tool call. `tools.describe(name)` returns full input/output schemas and usage guidance. `tools.data(name, input)` (or `tools.data.read(input)` / `tools.data.codebase.search(input)`) returns validated structured JSON for tools declaring outputSchema; inspect that schema first. `tools.json(name, input)` (or `tools.json.codebase.search(input)`) parses JSON tool output automatically. Existing tools.call/name calls still return text. Use exact names with tools.call for hyphens or reserved names (`call`, `data`, `json`, `names`, `describe`, `signatures`).\n' +
    '- `models.available()` reports enabled helper models (`classify`, `complete`, `council`). When enabled, `await models.classify(input)` routes to `jev`, `await models.complete(promptOrInput)` routes to `llm`, and `await models.council(questionOrInput)` routes to `council` through the same tool gate and auto-parses JSON responses.\n' +
    '- The returned value, call summary, measured byte counts, and console output enter the conversation; intermediate tool results do not. Filter and summarize in the script.\n' +
    '- There is no filesystem, network or process access except through tools, and every call is checked and confirmed exactly like a direct call.\n' +
    `- The script stops after ${DEFAULT_TIMEOUT_MS / 1000}s unless you set \`timeout_ms\` (0 = no limit), and when it computes for ${MAX_UNPAUSED_MS / 1000}s without awaiting anything. \`max_calls\` caps its tool calls if you want a cap.`,
  // Running the program touches nothing; every effect is a tool call with its
  // own permission check, so confirming the script as well would ask twice.
  // Not `mutating` for the same reason: the policy confirms every mutating
  // tool, and a write the script makes is judged as the write it is.
  permission: 'auto',
  mutating: false,
  // Its own timer enforces `timeout_ms`; the executor's generic ceiling would
  // cut a longer script short and make `timeout_ms: 0` impossible.
  managesOwnTimeout: true,
  capabilities: ['tool.meta'],
  icon: 'meta',
  inputSchema: {
    type: 'object',
    properties: {
      description: {
        type: 'string',
        maxLength: 200,
        description:
          'Short human-readable purpose of this ToolFlow run, shown in activity history.',
      },
      script: {
        type: 'string',
        description:
          'Body of an async JavaScript function. Call tools via `tools.<name>(input)` or `tools.call(name, input)`; `return` the result.',
      },
      timeout_ms: {
        type: 'integer',
        minimum: 0,
        description: `Wall-clock limit for the whole script in ms (default ${DEFAULT_TIMEOUT_MS}). 0 = no limit; the user can still interrupt.`,
      },
      max_calls: {
        type: 'integer',
        minimum: 1,
        description: 'Most tool calls the script may make. No limit when unset.',
      },
    },
    required: ['script'],
  },

  async execute(input, ctx, opts) {
    if (opts.signal.aborted)
      throw new ToolScriptError('The script was stopped: the run was stopped.');
    const script = typeof input.script === 'string' ? input.script : '';
    if (!script.trim()) throw new ToolScriptError('`script` is empty.');
    const caller = (ctx as { nestedToolCall?: NestedToolCaller | undefined }).nestedToolCall;
    if (!caller) {
      throw new ToolScriptError('This agent cannot run tool scripts (no tool gate is attached).');
    }
    const parentToolUseId = opts.toolUseId ?? `script-${Date.now().toString(36)}`;
    const timeoutMs = scriptTimeout(input.timeout_ms);
    const maxCalls = callLimit(input.max_calls);
    const catalog = (ctx.catalogTools ?? ctx.tools).filter(
      (tool) => tool.name !== TOOL_SCRIPT_NAME,
    );
    const catalogByName = new Map<string, Tool>();
    for (const tool of catalog) {
      catalogByName.set(tool.name, tool);
      for (const alias of tool.aliases ?? []) {
        if (!catalogByName.has(alias)) catalogByName.set(alias, tool);
      }
    }
    const toolNames = catalog.map((tool) => tool.name);

    const module = await loadQuickJs();
    const turn = opts.signal.aborted
      ? ({ ok: false, reason: 'aborted' } as const)
      : await takeScriptTurn(ctx.meta, opts.toolUseId, opts.signal);
    if (!turn.ok) throw new ToolScriptError(TURN_REFUSALS[turn.reason]);
    const runtime = module.newRuntime();
    runtime.setMemoryLimit(TOOL_MEMORY_GUARD_BYTES);
    runtime.setMaxStackSize(STACK_LIMIT_BYTES);
    const vm = runtime.newContext();
    // Capture the pristine intrinsic JSON.parse before any user script runs so
    // host-to-VM data transfer cannot be hijacked, deleted, or used to execute
    // unguarded user code outside the unpaused-computation timer.
    const jsonParseFn = vm.unwrapResult(vm.evalCode('JSON.parse'));
    const state: RunState = {
      vm,
      calls: [],
      logs: [],
      logChars: 0,
      droppedLogLines: 0,
      pending: new Set(),
      enteredAt: undefined,
      stopped: undefined,
      toolResultBytes: 0,
    };
    const deadline = timeoutMs === undefined ? undefined : Date.now() + timeoutMs;
    let finished = false;
    const stop = (reason: string): void => {
      state.stopped ??= reason;
    };
    runtime.setInterruptHandler(() => {
      if (opts.signal.aborted) stop('the run was stopped');
      if (deadline !== undefined && Date.now() > deadline) {
        stop(`the script ran past its ${timeoutMs} ms limit`);
      }
      if (state.enteredAt !== undefined && Date.now() - state.enteredAt > MAX_UNPAUSED_MS) {
        stop(`the script computed for ${MAX_UNPAUSED_MS} ms without pausing at an await`);
      }
      return state.stopped !== undefined;
    });

    /** Run code inside the VM, timing the stretch for the unpaused-computation guard. */
    const enter = <T>(fn: () => T): T => {
      const prev = state.enteredAt;
      state.enteredAt ??= Date.now();
      try {
        return fn();
      } finally {
        state.enteredAt = prev;
      }
    };
    const jsonToHandle = (value: unknown): QuickJSHandle => {
      const raw = vm.newString(JSON.stringify(value));
      try {
        return enter(() => vm.unwrapResult(vm.callFunction(jsonParseFn, vm.undefined, raw)));
      } finally {
        raw.dispose();
      }
    };
    const pump = (): void => {
      if (!vm.alive) return;
      enter(() => {
        const jobs = runtime.executePendingJobs();
        if (jobs.error) jobs.error.dispose();
      });
    };

    let callIndex = 0;
    const callToolByName = (name: string, toolInput: unknown, mode: ToolCallMode = 'text') => {
      const deferred = vm.newPromise();
      const entry = {
        alive: true,
        dispose: () => {
          if (entry.alive) {
            entry.alive = false;
            deferred.dispose();
          }
        },
      };
      state.pending.add(entry);
      const settle = (ok: boolean, text: string, data?: { value: unknown }): void => {
        state.pending.delete(entry);
        if (finished && state.pending.size === 0) delete ctx.meta[SCRIPT_RUNNING_META_KEY];
        if (!entry.alive || !vm.alive) return;
        let value: QuickJSHandle;
        try {
          value =
            ok && data ? jsonToHandle(data.value) : ok ? vm.newString(text) : vm.newError(text);
        } catch {
          ok = false;
          value = vm.newError('Structured tool output could not be transferred into ToolFlow.');
        }
        if (ok) deferred.resolve(value);
        else deferred.reject(value);
        value.dispose();
        entry.alive = false;
        deferred.dispose();
        pump();
      };
      if (name === TOOL_SCRIPT_NAME) {
        queueMicrotask(() => settle(false, 'A tool script cannot run another tool script.'));
      } else if (maxCalls !== undefined && state.calls.length >= maxCalls) {
        queueMicrotask(() =>
          settle(false, `The script reached its limit of ${maxCalls} tool calls.`),
        );
      } else if (state.stopped || opts.signal.aborted) {
        if (opts.signal.aborted) stop('the run was stopped');
        queueMicrotask(() => settle(false, `The script was stopped: ${state.stopped}.`));
      } else {
        const record = { name, ok: false, done: false };
        state.calls.push(record);
        callIndex += 1;
        const resultFormat = mode === 'data' ? 'data' : undefined;
        let callPromise: ReturnType<typeof caller>;
        try {
          callPromise = caller({
            name,
            input: toolInput,
            parentToolUseId,
            index: callIndex,
            ...(resultFormat ? { resultFormat } : {}),
          });
        } catch (err) {
          record.done = true;
          record.ok = false;
          const message = err instanceof Error ? err.message : String(err);
          queueMicrotask(() => settle(false, message));
          return deferred.handle;
        }
        callPromise.then(
          (result) => {
            record.done = true;
            state.toolResultBytes += new TextEncoder().encode(result.content).length;
            record.ok = !result.isError;
            if (result.isError) {
              settle(false, maybeAppendSignatureHint(result.content, catalogByName.get(name)));
              return;
            }
            if (mode === 'data') {
              if (!Object.hasOwn(result, 'data')) {
                record.ok = false;
                settle(
                  false,
                  `Tool "${name}" did not supply structured output. The tool already ran; do not repeat mutations.`,
                );
              } else {
                settle(true, result.content, { value: result.data });
              }
              return;
            }
            if (mode === 'json' || mode === 'json-or-text') {
              if (Object.hasOwn(result, 'data')) {
                settle(true, result.content, { value: result.data });
                return;
              }
              try {
                const parsed: unknown = JSON.parse(result.content);
                settle(true, result.content, { value: parsed });
              } catch {
                if (mode === 'json-or-text') {
                  settle(true, result.content);
                } else {
                  record.ok = false;
                  const preview = result.content.slice(0, 120).replace(/\s+/g, ' ').trim();
                  settle(
                    false,
                    `Tool "${name}" did not return valid JSON (preview: ${JSON.stringify(preview)}). The tool already ran; do not call it again, because repeating a mutating tool can duplicate its effects. Use the preview above, or call tools.call("${name}", ...) in a later script only if it is safe to run again.`,
                  );
                }
              }
              return;
            }
            settle(true, result.content);
          },
          (err: unknown) => {
            record.done = true;
            const rawMessage = err instanceof Error ? err.message : String(err);
            settle(false, maybeAppendSignatureHint(rawMessage, catalogByName.get(name)));
          },
        );
      }
      return deferred.handle;
    };

    const callTool = (
      nameHandle: QuickJSHandle,
      inputHandle: QuickJSHandle | undefined,
      mode: ToolCallMode = 'text',
    ) => {
      const name = vm.getString(nameHandle);
      const toolInput = inputHandle === undefined ? {} : vm.dump(inputHandle);
      return callToolByName(name, toolInput, mode);
    };

    try {
      // The API the program sees: `tools.call`, one function per tool name,
      // `tools.names()` and a captured `console.log`.
      const toolsObject = vm.newObject();
      const callFn = vm.newFunction('call', (nameHandle, inputHandle) =>
        callTool(nameHandle, inputHandle),
      );
      vm.setProp(toolsObject, 'call', callFn);
      const dataFn = vm.newFunction('data', (nameHandle, inputHandle) =>
        callTool(nameHandle, inputHandle, 'data'),
      );
      // Attach structured-output shortcuts (`tools.data.<name>`, `tools.data.<ns>.<method>`)
      // for tools declaring `outputSchema`.
      const structuredCatalog = catalog.filter((tool) => tool.outputSchema !== undefined);
      attachToolShortcuts({
        vm,
        target: dataFn,
        catalog: structuredCatalog,
        reservedTopLevel: RESERVED_FUNCTION_PROPS,
        mode: 'data',
        callToolByName,
      });
      vm.setProp(toolsObject, 'data', dataFn);
      dataFn.dispose();

      // Attach JSON-parsing shortcuts (`tools.json.<name>`, `tools.json.<ns>.<method>`).
      const jsonFn = vm.newFunction('json', (nameHandle, inputHandle) =>
        callTool(nameHandle, inputHandle, 'json'),
      );
      attachToolShortcuts({
        vm,
        target: jsonFn,
        catalog,
        reservedTopLevel: RESERVED_FUNCTION_PROPS,
        mode: 'json',
        callToolByName,
      });
      vm.setProp(toolsObject, 'json', jsonFn);
      jsonFn.dispose();

      // Attach direct & namespaced text-mode tool shortcuts (`tools.<name>`, `tools.<ns>.<method>`).
      attachToolShortcuts({
        vm,
        target: toolsObject,
        catalog,
        reservedTopLevel: RESERVED_TOOL_HELPERS,
        mode: 'text',
        callToolByName,
      });
      callFn.dispose();
      const namesFn = vm.newFunction('names', () => {
        const list = vm.newArray();
        toolNames.forEach((name, i) => {
          const item = vm.newString(name);
          vm.setProp(list, i, item);
          item.dispose();
        });
        return list;
      });
      vm.setProp(toolsObject, 'names', namesFn);
      namesFn.dispose();
      const signaturesFn = vm.newFunction('signatures', (filterHandle) => {
        const filter = filterHandle === undefined ? undefined : vm.dump(filterHandle);
        let matched: readonly Tool[];
        if (typeof filter === 'string' && filter.trim()) {
          const query = filter.trim().toLowerCase();
          matched = catalog.filter(
            (entry) =>
              entry.name.toLowerCase().includes(query) ||
              (entry.description?.toLowerCase().includes(query) ?? false),
          );
        } else if (Array.isArray(filter)) {
          const wanted = new Set(filter.filter((v): v is string => typeof v === 'string'));
          matched = catalog.filter(
            (entry) =>
              wanted.has(entry.name) ||
              (entry.aliases?.some((alias) => wanted.has(alias)) ?? false),
          );
        } else {
          matched = catalog;
        }
        return vm.newString(formatToolCatalogSignatures(matched));
      });
      vm.setProp(toolsObject, 'signatures', signaturesFn);
      signaturesFn.dispose();
      const describeFn = vm.newFunction('describe', (nameHandle) => {
        const name = vm.getString(nameHandle);
        const tool = catalogByName.get(name);
        if (!tool)
          return {
            error: vm.newError(
              `No enabled tool named "${name}". Use tools.names() to discover exact names.`,
            ),
          };
        const description = {
          name: tool.name,
          description: tool.description,
          inputSchema: tool.inputSchema,
          ...(tool.outputSchema ? { outputSchema: tool.outputSchema } : {}),
          usageHint: tool.usageHint,
          permission: tool.permission,
          mutating: tool.mutating,
          ...toolDiscoveryMetadata(tool),
        };
        return jsonToHandle(description);
      });
      vm.setProp(toolsObject, 'describe', describeFn);
      describeFn.dispose();
      vm.setProp(vm.global, 'tools', toolsObject);
      toolsObject.dispose();

      attachModelsGlobal({
        vm,
        catalogByName,
        callToolByName,
        jsonToHandle,
        tracker: {
          pending: state.pending,
          isFinished: () => finished,
          onSettledEmpty: () => {
            delete ctx.meta[SCRIPT_RUNNING_META_KEY];
          },
          pump,
        },
      });
      attachApiGlobal({ vm, catalog });

      const consoleObject = vm.newObject();
      const logFn = vm.newFunction('log', (...args) => {
        const line = args
          .map((arg) => {
            const value = vm.dump(arg);
            return typeof value === 'string' ? value : render(value);
          })
          .join(' ');
        // Only the memory guard holds console output back.
        if (state.logChars + line.length < TOOL_MEMORY_GUARD_BYTES) {
          state.logs.push(line);
          state.logChars += line.length + 1;
        } else {
          state.droppedLogLines += 1;
        }
      });
      vm.setProp(consoleObject, 'log', logFn);
      vm.setProp(consoleObject, 'error', logFn);
      vm.setProp(consoleObject, 'warn', logFn);
      logFn.dispose();
      vm.setProp(vm.global, 'console', consoleObject);
      consoleObject.dispose();

      const helperEval = enter(() => vm.evalCode(VM_HELPERS_BOOTSTRAP, 'toolflow-helpers.js'));
      if (helperEval.error) {
        helperEval.error.dispose();
      } else {
        helperEval.value.dispose();
      }

      let evaluated = enter(() => vm.evalCode(`(async () => {\n${script}\n})()`, 'tool_script.js'));
      if (evaluated.error) {
        const firstError = vm.dump(evaluated.error) as { name?: string; message?: string };
        if (firstError?.name === 'SyntaxError') {
          const stripped = stripTypeScriptToJs(script);
          if (stripped !== undefined) {
            evaluated.error.dispose();
            evaluated = enter(() => vm.evalCode(stripped, 'tool_script.js'));
          }
        }
      }
      if (evaluated.error) {
        const error = vm.dump(evaluated.error) as { name?: string; message?: string };
        evaluated.error.dispose();
        throw new ToolScriptError(describeError(error, state));
      }
      const settledPromise = vm.resolvePromise(evaluated.value);
      evaluated.value.dispose();
      pump();

      let timer: ReturnType<typeof setTimeout> | undefined;
      let onAbort: (() => void) | undefined;
      const cutShort = new Promise<'cut'>((resolve) => {
        if (timeoutMs !== undefined) {
          timer = setTimeout(() => {
            stop(`the script ran past its ${timeoutMs} ms limit`);
            resolve('cut');
          }, timeoutMs);
        }
        onAbort = () => {
          stop('the run was stopped');
          resolve('cut');
        };
        if (opts.signal.aborted) onAbort();
        else opts.signal.addEventListener('abort', onAbort, { once: true });
      });
      const outcome = await Promise.race([settledPromise, cutShort]);
      if (timer) clearTimeout(timer);
      if (onAbort) opts.signal.removeEventListener('abort', onAbort);

      if (outcome === 'cut') {
        const running = state.calls.filter((c) => !c.done).length;
        throw new ToolScriptError(
          `The script was stopped: ${state.stopped}. ${callSummary(state.calls)}${running > 0 ? '; calls already started keep running' : ''}.`,
        );
      }
      if (outcome.error) {
        const error = vm.dump(outcome.error) as { name?: string; message?: string };
        outcome.error.dispose();
        throw new ToolScriptError(describeError(error, state));
      }
      const value = vm.dump(outcome.value);
      outcome.value.dispose();
      if (state.pending.size > 0) {
        throw new ToolScriptError(
          `The script returned with ${state.pending.size} unfinished tool calls. Await every tool call before returning; calls already started keep running. (${callSummary(state.calls)})`,
        );
      }

      const sections = [render(value), `(${callSummary(state.calls)})`];
      if (state.logs.length > 0) {
        const dropped =
          state.droppedLogLines > 0
            ? `\n[${state.droppedLogLines} more lines not kept: console output reached the ${TOOL_MEMORY_GUARD_BYTES / (1024 * 1024)} MiB memory guard]`
            : '';
        sections.push(`console:\n${state.logs.join('\n')}${dropped}`);
      }
      const returned = sections.join('\n\n');
      return `${returned}\n\nToolFlow bytes: ${state.toolResultBytes} -> ${new TextEncoder().encode(returned).length}; calls: ${state.calls.length}; failed: ${state.calls.filter((call) => !call.ok).length}`;
    } finally {
      finished = true;
      if (state.pending.size === 0) delete ctx.meta[SCRIPT_RUNNING_META_KEY];
      turn.end();
      for (const entry of state.pending) entry.dispose();
      try {
        jsonParseFn.dispose();
        vm.dispose();
        runtime.dispose();
      } catch {
        // A handle still held by an unfinished call; the runtime is dropped
        // with the WebAssembly memory it lives in.
      }
    }
  },
};

function describeError(
  // A script may reject with any value: `throw null` dumps as null.
  error: { name?: string; message?: string } | null | undefined,
  state: RunState,
): string {
  const reason = state.stopped
    ? `The script was stopped: ${state.stopped}.`
    : `The script failed: ${error?.name ?? 'Error'}: ${error?.message ?? String(error)}`;
  return `${reason} (${callSummary(state.calls)})`;
}
