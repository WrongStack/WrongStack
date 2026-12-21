/**
 * Binds the Agora wake channel (host-wake.ts) to the TUI: mesh notifications
 * in, a status-line banner and internal turns out, the outcome acknowledged
 * on the report socket and written to the session journal. Host mode only.
 */
import type { LeaderAutoWakeController } from '@wrongstack/coordination';
import { mcpQualifiedToolName } from '@wrongstack/core/utils';
import type { MCPRegistry } from '@wrongstack/mcp';
import {
  agoraHost,
  agoraUnreadBanner,
  agoraWakePrompt,
  isLaunchedByAgora,
} from './host-protocol.js';
import { notifyAckSender } from './host-report.js';
import { createAgoraWakeHandler, onAgoraInboxRead, resolveWakeMode } from './host-wake.js';
import { detectAgora } from './mesh.js';

interface StatusChips {
  registerStatusChip(
    owner: string,
    initial: { id: string; text: string; tone?: 'info' | undefined; priority?: number | undefined },
  ): { update(patch: { text?: string }): void; dispose(): void };
}

interface InstallOptions {
  registry: MCPRegistry;
  controller: Pick<LeaderAutoWakeController, 'startHostTurn'>;
  sessionId: () => string;
  /** Session journal writer. */
  append: (event: {
    type: 'host_notice';
    ts: string;
    method: string;
    accepted: boolean;
    turnStarted: boolean;
    reason: string;
  }) => Promise<unknown>;
  chips?: StatusChips | undefined;
  /** `mesh.onNotify` from the user's config (in-project config cannot set it). */
  mode: () => unknown;
}

/** Returns a disposer; a no-op outside host mode or without a mesh server. */
export function installAgoraWake(options: InstallOptions): () => void {
  const host = agoraHost();
  const serverName = isLaunchedByAgora() ? detectAgora(options.registry) : undefined;
  if (!host || !serverName) return () => {};
  const sendAck = notifyAckSender(host);
  let chip: ReturnType<StatusChips['registerStatusChip']> | undefined;
  const handler = createAgoraWakeHandler({
    serverName,
    port: {
      // Under Agora, an unset setting means standby (wake-as-turn).
      mode: () => resolveWakeMode(options.mode(), isLaunchedByAgora()),
      showUnread: (count) => {
        if (count === 0) {
          chip?.dispose();
          chip = undefined;
          return;
        }
        const text = agoraUnreadBanner(count);
        if (chip) chip.update({ text });
        else
          chip = options.chips?.registerStatusChip('agora', {
            id: 'unread',
            text,
            tone: 'info',
            priority: 50,
          });
      },
      startTurn: (prompt) => options.controller.startHostTurn(options.sessionId(), prompt),
    },
    prompt: (count) => agoraWakePrompt(count, mcpQualifiedToolName(serverName, 'inbox')),
    ack: (noticeId, outcome) => {
      if (!sendAck) return false;
      void sendAck({ noticeId, ...outcome }).catch(() => false);
      return true;
    },
    journal: (entry) => {
      void options
        .append({ type: 'host_notice', ts: new Date().toISOString(), ...entry })
        .catch(() => undefined);
    },
  });
  const off = options.registry.subscribeServerNotifications(handler);
  const offRead = onAgoraInboxRead(() => {
    chip?.dispose();
    chip = undefined;
  });
  return () => {
    off();
    offRead();
    chip?.dispose();
  };
}
