import type { AcpRuntimeCommand } from '@wrongstack/contracts/types/acp-runtime';
import { acpAgentName } from '@wrongstack/contracts/types/agent-identity';
import { useEffect, useRef } from 'react';
import { ACP_COMMANDS_REFRESH_MS, requestAcpCommands } from '@/lib/acp-commands';
import { useAcpCommandsStore } from '@/stores/acp-commands-store';
import type { SlashCommandDef } from './slash-commands.js';
import { DIRECT_ENGINE_COMMANDS, runDirectEngineSlashCommand } from './slash-routing-engine.js';
import type { ChatAssistantMessage, SlashRoutingClient } from './slash-routing-types.js';

/** Stable empty list so an inactive session never re-renders the picker. */
const EMPTY: readonly SlashCommandDef[] = [];

export function acpLeaderId(
  provider: string | undefined,
  model: string | undefined,
): string | undefined {
  if (provider !== 'acp' || !model) return undefined;
  return (model.startsWith('acp/') ? model.slice(4) : model) || undefined;
}

/**
 * The agent's own native slash commands as External suggestions, skipping
 * every name the WebUI or the engine already owns: a collision would make two
 * commands answer one name, and the local command must always win.
 */
export function externalSlashCommands(
  owned: readonly { name: string; aliases?: readonly string[] | undefined }[],
  agentId: string,
  commands: readonly AcpRuntimeCommand[],
): SlashCommandDef[] {
  const taken = new Set(
    [
      ...owned.flatMap((command) => [command.name, ...(command.aliases ?? [])]),
      ...[...DIRECT_ENGINE_COMMANDS].map((name) => `/${name}`),
    ].map((name) => name.toLowerCase()),
  );
  const agent = acpAgentName(agentId);
  const seen = new Set<string>();
  return commands.flatMap((command) => {
    if (!/^[a-z][\w:-]*$/i.test(command.name)) return [];
    const name = `/${command.name}`;
    const normalized = name.toLowerCase();
    if (taken.has(normalized) || seen.has(normalized)) return [];
    seen.add(normalized);
    const text = [command.description, command.inputHint].filter(Boolean).join(' — ');
    return [
      {
        name,
        description: `${agent}: ${text || 'Agent command'}`,
        category: 'External' as const,
      },
    ];
  });
}

/**
 * Asks the tab's ACP agent for its live native commands and returns them as
 * External slash suggestions. One request per session per agent, refreshed
 * while stale — the first leader turn creates the agent's session, and often
 * its first advertised commands with it.
 */
export function useAcpSlashCommands(options: {
  sessionId: string | null | undefined;
  agentId: string | undefined;
  menuOpen?: boolean;
  running?: boolean;
  owned: readonly { name: string; aliases?: readonly string[] | undefined }[];
}): readonly SlashCommandDef[] {
  const { sessionId, agentId, owned, menuOpen, running } = options;
  const entry = useAcpCommandsStore((s) => (sessionId ? s.bySession[sessionId] : undefined));
  const last = useRef<{
    sessionId: string | null | undefined;
    agentId: string | undefined;
    running: boolean | undefined;
  }>(undefined);
  useEffect(() => {
    const previous = last.current;
    last.current = { sessionId, agentId, running };
    if (!sessionId || !agentId || running) return;
    const turnFinished =
      previous?.sessionId === sessionId &&
      previous.agentId === agentId &&
      previous.running === true;
    const current = useAcpCommandsStore.getState().bySession[sessionId];
    if (
      !turnFinished &&
      current?.agentId === agentId &&
      Date.now() - current.at < ACP_COMMANDS_REFRESH_MS
    )
      return;
    void requestAcpCommands(agentId, sessionId);
  }, [sessionId, agentId, menuOpen, running]);
  if (!sessionId || !agentId || entry?.agentId !== agentId) return EMPTY;
  return externalSlashCommands(owned, agentId, entry.commands);
}

/**
 * Dispatches an advertised native command through the engine's explicit
 * `/acp command <name> [args]` form rather than the raw draft. Returns false
 * when this session's agent does not advertise the name — the caller then
 * falls through, and the raw text still reaches the agent, which itself
 * ignores what it did not advertise.
 */
export function runAcpExternalSlashCommand(
  cmd: string,
  args: string,
  sessionId: string | null | undefined,
  agentId: string | undefined,
  client: SlashRoutingClient | null | undefined,
  addMessage: (message: ChatAssistantMessage) => void,
  sendMsg?: ((content: string) => void) | undefined,
  isCurrentTarget?: (() => boolean) | undefined,
): boolean {
  if (!sessionId || !agentId || !client?.send) return false;
  const entry = useAcpCommandsStore.getState().bySession[sessionId];
  if (entry?.agentId !== agentId) return false;
  const bare = cmd.replace(/^\//, '').toLowerCase();
  const command = entry.commands.find((c) => c.name.toLowerCase() === bare);
  if (!command) return false;
  return runDirectEngineSlashCommand(
    'acp',
    `command ${command.name}${args ? ` ${args}` : ''}`,
    client,
    (message) => {
      if (isCurrentTarget?.() !== false) addMessage(message);
    },
    (content) => {
      // command.run can finish after the composer moved to another tab or provider.
      // Never turn that result into a prompt on the new foreground agent.
      if (isCurrentTarget?.() !== false) sendMsg?.(content);
    },
    sessionId,
  );
}
