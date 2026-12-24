import { randomUUID } from 'node:crypto';
import { resolveTier } from '@wrongstack/coordination';
import { fallbackProfileChain, parseModelRef } from '@wrongstack/core/agent';
import { stripFrontmatter } from '@wrongstack/core/skills';
import { makeLightSubagentFactory } from '@wrongstack/runtime';
import type { KanbanTaskDispatcher } from './kanban-dispatch.js';
import type { KanbanSupervisorDeps } from './kanban-supervisor.js';
import type { WebuiDeps, WebuiMutableState } from './routes.js';
import { errMessage } from './ws-utils.js';

/** Card routes may pin a model while the project leader is still unconfigured. */
export function registeredKanbanTools(deps: WebuiDeps) {
  return deps.toolRegistry?.listForProvider?.() ?? deps.agent.ctx.tools;
}

/**
 * The provider and model of a worker. Both come from the same place: a pinned
 * model without a provider belongs to the conversation, and a provider without
 * a model gets the model in use there. A provider that is in use nowhere names
 * no model, so the conversation's route is taken.
 */
function workerRoute(
  route: { provider?: string | undefined; model?: string | undefined } | undefined,
  owner: { provider?: { id: string } | undefined; model: string },
  config: { provider?: string | undefined; model?: string | undefined },
): { provider?: string | undefined; model?: string | undefined } {
  const own = { provider: owner.provider?.id ?? config.provider, model: owner.model };
  if (route?.model) return { provider: route.provider ?? own.provider, model: route.model };
  return route?.provider === config.provider && route?.provider !== own.provider && config.model
    ? { provider: config.provider, model: config.model }
    : own;
}

/** Standalone WebUI uses the same isolated factory as its SDD workers. */
export function createManagementDispatcher(
  deps: WebuiDeps,
  state: WebuiMutableState,
): NonNullable<KanbanSupervisorDeps['dispatchTask']> {
  return async (description, options) => {
    const root = state.getProjectRoot();
    if (options?.context?.kanban?.projectRoot !== root)
      throw new Error('Kanban management workspace changed.');
    const sessionId = options.context?.sessionId;
    const owner = (sessionId ? deps.peekAgent?.(sessionId) : undefined) ?? deps.agent;
    const factory = makeLightSubagentFactory({
      container: deps.container,
      providerRegistry: deps.providerRegistry,
      toolRegistry: deps.toolRegistry,
      modelsRegistry: deps.modelsRegistry,
      session: owner.ctx.session,
      projectRoot: root,
      cwd: root,
    });
    const config = state.getConfig();
    const chain = options.fallbackProfile
      ? fallbackProfileChain(config, options.fallbackProfile)
      : [];
    const primary = chain[0] ? parseModelRef(chain[0]) : undefined;
    const tier = options.tier ? resolveTier(config, { tier: options.tier }) : undefined;
    const pinned =
      options.provider || options.model
        ? { provider: options.provider, model: options.model }
        : undefined;
    // A profile or tier that names only a model means the default provider's.
    const named = <T extends { provider?: string | undefined }>(route: T | undefined) =>
      route && { ...route, provider: route.provider ?? config.provider };
    const id = `kanban-manager-${randomUUID()}`;
    let prompt = description;
    for (const skill of options.skills ?? []) {
      if (!deps.skillLoader) continue;
      const manifest = await deps.skillLoader.find(skill);
      if (!manifest) continue;
      if (manifest.requiredTools?.some((tool) => !(options.tools ?? []).includes(tool))) continue;
      prompt += `\n\n## Skill: ${skill}\n${stripFrontmatter(await deps.skillLoader.readBody(skill))}`;
    }
    void (async () => {
      let built: Awaited<ReturnType<typeof factory>> | undefined;
      let outcome: Parameters<NonNullable<NonNullable<typeof options>['onDone']>>[0];
      try {
        if (options.signal?.aborted) throw new Error('Kanban manager cancelled.');
        built = await factory({
          id,
          name: options.name ?? id,
          role: options.role ?? 'kanban-agent',
          allowedCapabilities: options.allowedCapabilities,
          originSessionId: sessionId,
          prompt,
          tools: options.tools ?? ['kanban', 'read', 'grep', 'glob', 'tree'],
          ...workerRoute(named(primary) ?? pinned ?? named(tier), owner.ctx, config),
          fallbackModels:
            options.fallbackModels ??
            (chain.length ? chain.slice(1) : tier?.fallbackModels?.slice()),
        });
        built.agent.ctx.meta['kanban'] = options.context?.kanban;
        if (sessionId) built.agent.ctx.meta['sessionId'] = sessionId;
        if (options.signal?.aborted) throw new Error('Kanban manager cancelled.');
        const result = await built.agent.run(prompt, { signal: options.signal });
        outcome = {
          status: result.status === 'done' ? 'completed' : 'failed',
          result: result.finalText,
        };
      } catch (error) {
        outcome = {
          status: 'failed',
          error: errMessage(error),
        };
      } finally {
        try {
          await built?.dispose?.();
        } catch (error) {
          deps.logger.warn?.(`Kanban manager cleanup: ${String(error)}`);
        }
      }
      await options.onDone?.(outcome);
    })().catch((error) => deps.logger.warn?.(`Kanban manager: ${String(error)}`));
    return `Started Kanban task manager ${id}.`;
  };
}

/** Explicit card execution uses the same isolated worker runtime and board lease fencing. */
export function createKanbanTaskDispatcher(
  deps: WebuiDeps,
  state: WebuiMutableState,
): KanbanTaskDispatcher {
  const dispatch = createManagementDispatcher(deps, state);
  return async (description, options) => {
    const summary = await dispatch(description, {
      ...options,
      tools: options?.tools?.length
        ? options.tools
        : registeredKanbanTools(deps).map((tool) => tool.name),
      context: {
        ...options?.context,
        sessionId: options?.context?.sessionId ?? deps.context.session.id,
      },
    });
    return summary.replace('Started Kanban task manager ', 'Spawned subagent ').replace(/\.$/, '');
  };
}
