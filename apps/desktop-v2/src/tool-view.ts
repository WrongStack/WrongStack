import { record } from './engine-values';

/** A tool event's display view (`view`): the WrongStack tool an ACP agent's call matches. */
export function toolView(
  payload: Record<string, unknown>,
): { name: string; input: unknown; server?: string } | undefined {
  const view = record(payload['view']);
  if (typeof view['name'] !== 'string' || !view['name']) return undefined;
  return {
    name: view['name'],
    input: view['input'],
    ...(typeof view['server'] === 'string' ? { server: view['server'] } : {}),
  };
}

/**
 * Bucket of an ACP agent's call that matches no WrongStack tool. Its `name` is then the
 * agent's own title ("Read D:\\…\\a.ts", "git status"), one per call, so counting by it
 * lists every file and command as a tool of its own.
 */
export const AGENT_OWN_TOOL = 'agent:own-tool';

/** A tool identifier ("read", "mcp__server__tool", "execute"), not a free-text title. */
const TOOL_IDENTIFIER = /^[a-z][\w.:-]*$/i;

/**
 * An ACP agent's own tool card titled in free text (only the settled frame carries the
 * marker). The ACP fleet's WrongStack calls are marked too, but carry the tool's real name
 * and an `acp_fleet_` id, so they keep it; so does an agent call named by its bare kind.
 */
const agentOwnCall = (payload: Record<string, unknown>) => {
  if (payload['outsideConversation'] !== true) return false;
  if (typeof payload['id'] === 'string' && payload['id'].startsWith('acp_fleet_')) return false;
  const name = typeof payload['name'] === 'string' ? payload['name'].trim() : '';
  return !TOOL_IDENTIFIER.test(name);
};

/**
 * The name a tool call is counted under: the WrongStack tool an ACP call matches (`view`),
 * one bucket for the agent's unmatched calls, otherwise the event's own name.
 */
export function toolCountName(payload: Record<string, unknown>, fallback = 'Tool'): string {
  const view = toolView(payload);
  if (view) return view.name;
  if (agentOwnCall(payload)) return AGENT_OWN_TOOL;
  const raw = typeof payload['name'] === 'string' ? payload['name'].trim() : '';
  return raw || fallback;
}

/** True when the name came from a view or the agent bucket: a later bare frame keeps it. */
export function settledCountName(payload: Record<string, unknown>): boolean {
  return toolView(payload) !== undefined || agentOwnCall(payload);
}
