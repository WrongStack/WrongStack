/**
 * Context held by an agent provider (`Capabilities.keepsOwnContext`): an ACP
 * agent leading the session runs its own conversation, tool results and
 * compaction. WrongStack's messages are a transcript of it, so neither their
 * size nor the turn's usage (the sum of every model call the agent made) says
 * how full the agent's window is. The agent's own report does, and it is the
 * one number the context bar, `/context` and `ctx.pct` show for that route.
 */
import type { AgentContext } from '@wrongstack/contracts/types/context';
import type { AgentContextUsage, Provider, Request } from '@wrongstack/contracts/types/provider';

type AgentContextOwner = Pick<
  AgentContext,
  'provider' | 'model' | 'meta' | 'activeRunSessionId' | 'session'
>;

export interface AgentContextRoute {
  provider: Provider;
  model: string;
  sessionId: string;
  threadId: string | undefined;
}

/** In memory only: a resumed session starts a fresh agent, so a stored reading would be stale. */
const reported = new WeakMap<
  object,
  Omit<AgentContextRoute, 'provider'> & { provider: WeakRef<Provider>; usage: AgentContextUsage }
>();

export function keepsOwnContext(provider: Pick<Provider, 'capabilities'> | undefined): boolean {
  return provider?.capabilities?.keepsOwnContext === true;
}

export function captureAgentContextRoute(ctx: AgentContextOwner): AgentContextRoute {
  // A run can still own its pinned writer after the host opens a different session.
  const threadId = ctx.session?.id ?? ctx.activeRunSessionId;
  return {
    provider: ctx.provider,
    model: ctx.model,
    sessionId: agentSessionKey({
      meta: ctx.meta,
      session: ctx.session,
      activeRunSessionId: threadId,
    }),
    threadId,
  };
}

export function agentContextRouteForRequest(
  provider: Provider,
  request: Pick<Request, 'model' | 'cache'>,
): AgentContextRoute {
  return {
    provider,
    model: request.model,
    sessionId: request.cache?.sessionId ?? 'default',
    threadId: request.cache?.threadId ?? request.cache?.sessionId,
  };
}

export function agentContextRouteStillCurrent(
  ctx: AgentContextOwner,
  route: AgentContextRoute,
): boolean {
  const current = captureAgentContextRoute(ctx);
  return (
    current.provider === route.provider &&
    current.model === route.model &&
    current.sessionId === route.sessionId &&
    current.threadId === route.threadId
  );
}

/** Remember what the agent reported after a response, and show it as the request's size. */
export function recordAgentContext(
  ctx: AgentContextOwner & Pick<AgentContext, 'tokenCounter'>,
  usage: AgentContextUsage | undefined,
  route = captureAgentContextRoute(ctx),
): boolean {
  if (
    !usage ||
    !Number.isFinite(usage.used) ||
    usage.used < 0 ||
    !keepsOwnContext(route.provider) ||
    !agentContextRouteStillCurrent(ctx, route)
  )
    return false;
  reported.set(ctx, { ...route, provider: new WeakRef(route.provider), usage });
  // The per-request snapshot the statusline falls back to: the agent's
  // context, not the turn's summed spend.
  ctx.tokenCounter?.setCurrentRequestTokens?.(usage.used);
  return true;
}

/** The last report for the requested route, defaulting to the conversation's current route. */
export function readAgentContext(
  ctx: AgentContextOwner,
  route = captureAgentContextRoute(ctx),
): AgentContextUsage | undefined {
  const reading = reported.get(ctx);
  if (
    reading &&
    keepsOwnContext(route.provider) &&
    reading.provider.deref() === route.provider &&
    reading.model === route.model &&
    reading.sessionId === route.sessionId &&
    reading.threadId === route.threadId
  )
    return reading.usage;
  return undefined;
}

/**
 * The key an agent provider holds this conversation's agent under: the
 * request's `cache.sessionId`, derived as agent-response derives it.
 */
export function agentSessionKey(
  ctx: Pick<AgentContext, 'meta' | 'activeRunSessionId' | 'session'>,
): string {
  const owning = ctx.meta?.['sessionId'];
  if (typeof owning === 'string' && owning.length > 0) return owning;
  return ctx.activeRunSessionId ?? ctx.session?.id ?? 'default';
}
