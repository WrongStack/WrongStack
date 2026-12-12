import type { Tool } from '@wrongstack/contracts/types';
import type { QuickJSContext, QuickJSHandle } from 'quickjs-emscripten-core';
import { queryToolFlowApi } from './compact-signature.js';

export type ToolCallMode = 'text' | 'data' | 'json' | 'json-or-text';

export type CallToolByNameFn = (
  name: string,
  toolInput: unknown,
  mode?: ToolCallMode,
) => QuickJSHandle;

export interface PendingPromiseTracker {
  pending: Set<{ dispose(): void; alive: boolean }>;
  isFinished(): boolean;
  onSettledEmpty(): void;
  pump(): void;
}

const IDENTIFIER_RE = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
const MODEL_HELPER_TOOLS = {
  classify: 'jev',
  complete: 'llm',
  council: 'council',
} as const;

function toCamelCase(segment: string): string {
  return segment.replace(/[-_]+([A-Za-z0-9])/g, (_, ch: string) => ch.toUpperCase());
}

function splitToolNamespace(name: string): { namespace: string; method: string } | undefined {
  const sepIndex = name.search(/[-_]/);
  if (sepIndex <= 0 || sepIndex >= name.length - 1) return undefined;
  const namespace = name.slice(0, sepIndex);
  const rest = name.slice(sepIndex + 1);
  if (!IDENTIFIER_RE.test(namespace)) return undefined;
  const method = toCamelCase(rest);
  if (!IDENTIFIER_RE.test(method)) return undefined;
  return { namespace, method };
}

/**
 * Attach direct tool shortcuts (`target.<name>(input)`) and collision-safe
 * grouped namespaces (`target.codebase.search(input)`) onto a QuickJS object
 * or function handle (`tools`, `tools.data`, `tools.json`).
 */
export function attachToolShortcuts(opts: {
  vm: QuickJSContext;
  target: QuickJSHandle;
  catalog: readonly Tool[];
  reservedTopLevel: ReadonlySet<string>;
  mode: ToolCallMode;
  callToolByName: CallToolByNameFn;
}): void {
  const { vm, target, catalog, reservedTopLevel, mode, callToolByName } = opts;
  const callableNames = catalog.flatMap((tool) => [tool.name, ...(tool.aliases ?? [])]);

  for (const name of callableNames) {
    if (reservedTopLevel.has(name)) continue;
    const fn = vm.newFunction(name, (inputHandle) => {
      const toolInput = inputHandle === undefined ? {} : vm.dump(inputHandle);
      return callToolByName(name, toolInput, mode);
    });
    vm.setProp(target, name, fn);
    fn.dispose();
  }

  const occupied = new Set<string>([...reservedTopLevel, ...callableNames]);
  const namespaces = new Map<string, Map<string, string>>();
  for (const tool of catalog) {
    const parsed = splitToolNamespace(tool.name);
    if (!parsed || occupied.has(parsed.namespace)) continue;
    let methods = namespaces.get(parsed.namespace);
    if (!methods) {
      methods = new Map<string, string>();
      namespaces.set(parsed.namespace, methods);
    }
    if (!methods.has(parsed.method)) {
      methods.set(parsed.method, tool.name);
    }
  }

  for (const [namespace, methods] of namespaces) {
    const nsObject = vm.newObject();
    for (const [method, fullName] of methods) {
      const fn = vm.newFunction(method, (inputHandle) => {
        const toolInput = inputHandle === undefined ? {} : vm.dump(inputHandle);
        return callToolByName(fullName, toolInput, mode);
      });
      vm.setProp(nsObject, method, fn);
      fn.dispose();
    }
    vm.setProp(target, namespace, nsObject);
    nsObject.dispose();
  }
}

/**
 * Attach the ergonomic `models` global (`available`, `classify`, `complete`,
 * `council`) onto the QuickJS VM, routing every call through the same gated
 * `callToolByName` path (`jev`, `llm`, `council`).
 */
export function attachModelsGlobal(opts: {
  vm: QuickJSContext;
  catalogByName: ReadonlyMap<string, Tool>;
  callToolByName: CallToolByNameFn;
  jsonToHandle?: (value: unknown) => QuickJSHandle;
  tracker: PendingPromiseTracker;
}): void {
  const { vm, catalogByName, callToolByName, jsonToHandle, tracker } = opts;
  const modelsObject = vm.newObject();

  const rejectModelUnavailable = (label: string, toolName: string) => {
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
    tracker.pending.add(entry);
    queueMicrotask(() => {
      tracker.pending.delete(entry);
      if (tracker.isFinished() && tracker.pending.size === 0) tracker.onSettledEmpty();
      if (!entry.alive || !vm.alive) return;
      const err = vm.newError(
        `${label} tool "${toolName}" is not enabled in this session. Check models.available().`,
      );
      deferred.reject(err);
      err.dispose();
      entry.alive = false;
      deferred.dispose();
      tracker.pump();
    });
    return deferred.handle;
  };

  const modelsAvailableFn = vm.newFunction('available', () => {
    const classify = catalogByName.has(MODEL_HELPER_TOOLS.classify);
    const complete = catalogByName.has(MODEL_HELPER_TOOLS.complete);
    const council = catalogByName.has(MODEL_HELPER_TOOLS.council);
    const availableTools = [
      ...(classify ? [MODEL_HELPER_TOOLS.classify] : []),
      ...(complete ? [MODEL_HELPER_TOOLS.complete] : []),
      ...(council ? [MODEL_HELPER_TOOLS.council] : []),
    ];
    const payload = { classify, complete, council, tools: availableTools };
    if (jsonToHandle) return jsonToHandle(payload);
    return vm.unwrapResult(vm.evalCode(`JSON.parse(${JSON.stringify(JSON.stringify(payload))})`));
  });
  vm.setProp(modelsObject, 'available', modelsAvailableFn);
  modelsAvailableFn.dispose();

  const modelsClassifyFn = vm.newFunction('classify', (inputHandle) => {
    if (!catalogByName.has(MODEL_HELPER_TOOLS.classify)) {
      return rejectModelUnavailable('Classifier model', MODEL_HELPER_TOOLS.classify);
    }
    const toolInput = inputHandle === undefined ? {} : vm.dump(inputHandle);
    return callToolByName(MODEL_HELPER_TOOLS.classify, toolInput, 'json-or-text');
  });
  vm.setProp(modelsObject, 'classify', modelsClassifyFn);
  modelsClassifyFn.dispose();

  const modelsCompleteFn = vm.newFunction('complete', (inputHandle) => {
    if (!catalogByName.has(MODEL_HELPER_TOOLS.complete)) {
      return rejectModelUnavailable('One-shot LLM', MODEL_HELPER_TOOLS.complete);
    }
    const rawInput = inputHandle === undefined ? {} : vm.dump(inputHandle);
    const toolInput = typeof rawInput === 'string' ? { userPrompt: rawInput } : rawInput;
    return callToolByName(MODEL_HELPER_TOOLS.complete, toolInput, 'json-or-text');
  });
  vm.setProp(modelsObject, 'complete', modelsCompleteFn);
  modelsCompleteFn.dispose();

  const modelsCouncilFn = vm.newFunction('council', (inputHandle) => {
    if (!catalogByName.has(MODEL_HELPER_TOOLS.council)) {
      return rejectModelUnavailable('Council', MODEL_HELPER_TOOLS.council);
    }
    const rawInput = inputHandle === undefined ? {} : vm.dump(inputHandle);
    const toolInput = typeof rawInput === 'string' ? { question: rawInput } : rawInput;
    return callToolByName(MODEL_HELPER_TOOLS.council, toolInput, 'json-or-text');
  });
  vm.setProp(modelsObject, 'council', modelsCouncilFn);
  modelsCouncilFn.dispose();

  vm.setProp(vm.global, 'models', modelsObject);
  modelsObject.dispose();
}

/**
 * Attach synchronous global `api(query?)` onto the QuickJS VM so scripts can
 * inspect namespace summaries and exact compact TypeScript tool signatures
 * with zero extra tool calls or LLM round-trips.
 */
export function attachApiGlobal(opts: { vm: QuickJSContext; catalog: readonly Tool[] }): void {
  const { vm, catalog } = opts;
  const apiFn = vm.newFunction('api', (queryHandle) => {
    const raw = queryHandle === undefined ? undefined : vm.dump(queryHandle);
    const query =
      typeof raw === 'string' || Array.isArray(raw)
        ? (raw as string | readonly string[])
        : undefined;
    return vm.newString(queryToolFlowApi(catalog, query));
  });
  vm.setProp(vm.global, 'api', apiFn);
  apiFn.dispose();
}
