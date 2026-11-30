import type { AcpRuntimeCommand } from '@wrongstack/contracts/types/acp-runtime';
import { useAcpCommandsStore } from '@/stores/acp-commands-store';
import { safeId } from './utils';
import { getWSClient } from './ws-client';

/** How stale a session's cached catalog may get before the composer asks again. */
export const ACP_COMMANDS_REFRESH_MS = 30_000;
const pendingBySession = new Map<string, string>();

/**
 * The live native slash commands the session's ACP agent advertises
 * (`acp.commands`), WITHOUT starting the agent: the server peeks at the
 * session it already leads, so a conversation with no leader turn yet simply
 * answers with an empty list. Resolves `[]` on any failure — autocomplete
 * must never throw into the composer — and records the answer per session.
 */
export async function requestAcpCommands(
  agentId: string,
  sessionId: string,
): Promise<AcpRuntimeCommand[]> {
  const client = getWSClient();
  if (client.status.state !== 'open') return [];
  const requestId = safeId();
  pendingBySession.set(sessionId, requestId);
  try {
    const commands = await new Promise<AcpRuntimeCommand[]>((resolve, reject) => {
      const timer = setTimeout(() => {
        off();
        reject(new Error('ACP commands request timed out.'));
      }, 10_000);
      const off = client.on('acp.commands', (message) => {
        const payload = message.payload as Record<string, unknown>;
        if (payload['requestId'] !== requestId) return;
        clearTimeout(timer);
        off();
        if (payload['ok'] !== true) {
          reject(new Error(String(payload['error'] ?? 'ACP commands request failed.')));
          return;
        }
        if (payload['agentId'] !== agentId) {
          reject(new Error('ACP commands belong to a different agent.'));
          return;
        }
        const commands = payload['commands'];
        resolve(
          Array.isArray(commands)
            ? commands.flatMap((command: unknown) => {
                if (!command || typeof command !== 'object') return [];
                const { name, description, inputHint } = command as Record<string, unknown>;
                if (typeof name !== 'string' || !/^[a-z][\w:-]*$/i.test(name)) return [];
                return [
                  {
                    name,
                    ...(typeof description === 'string' ? { description } : {}),
                    ...(typeof inputHint === 'string' ? { inputHint } : {}),
                  },
                ];
              })
            : [],
        );
      });
      if (
        !client.send({
          type: 'acp.commands',
          payload: { agentId, sessionId, requestId },
        })
      ) {
        clearTimeout(timer);
        off();
        reject(new Error('ACP commands require a connected session.'));
      }
    });
    if (pendingBySession.get(sessionId) !== requestId) return [];
    useAcpCommandsStore.getState().record(sessionId, agentId, commands);
    return commands;
  } catch {
    return [];
  } finally {
    if (pendingBySession.get(sessionId) === requestId) pendingBySession.delete(sessionId);
  }
}
