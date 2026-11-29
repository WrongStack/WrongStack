import { describe, expect, it } from 'vitest';
import { ALL_AGENT_DEFINITIONS } from '../../agent-catalog/src/index.js';
import { FLEET_ROSTER } from '../../coordination/src/fleet.js';
import { builtinTools } from '../../tools/src/builtin.js';

/**
 * A roster role is only as real as the tools it names. `selectSubagentTools`
 * throws when an allowlist contains a name the runtime has not registered, so a
 * single deprecated tool in a `TOOLS` preset takes down every role that spreads
 * it — not just the one role that asked for it.
 *
 * The host registers a few names outside the builtin pack; they are listed
 * explicitly so this guard still catches deprecated aliases such as
 * `codebase-incoming-calls` (now `codebase-calls`) and `read_url_content`
 * (now `fetch`).
 */
const HOST_REGISTERED_TOOLS = new Set([
  'mailbox',
  'mail_send',
  'mail_inbox',
  'session_note',
  'fleet_status',
  'submit_result',
  'mcp_use',
  'mcp_control',
  'remember',
  'forget',
  'search_memory',
  'related_memory',
  'find_related_memories',
  'memory_search',
  'browser_open',
  'browser_list',
]);

describe('roster tool contracts', () => {
  it('names only tools the host can register', () => {
    const registered = new Set([...builtinTools.map((t) => t.name), ...HOST_REGISTERED_TOOLS]);
    const roles = new Map<string, readonly string[]>();
    for (const def of ALL_AGENT_DEFINITIONS) {
      if (def.config.tools?.length) {
        roles.set(def.config.role as string, def.config.tools);
      }
    }
    for (const [role, config] of Object.entries(FLEET_ROSTER)) {
      if (config.tools?.length) roles.set(role, config.tools);
    }

    const unknown = new Map<string, string[]>();
    for (const [role, tools] of roles) {
      for (const name of tools) {
        if (registered.has(name)) continue;
        const rolesForTool = unknown.get(name) ?? [];
        rolesForTool.push(role);
        unknown.set(name, rolesForTool);
      }
    }
    expect([...unknown].sort(), 'unregistered tool names in roster allowlists').toEqual([]);
  });
});
