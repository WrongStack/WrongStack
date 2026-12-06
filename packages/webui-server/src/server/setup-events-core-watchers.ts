import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type { EventBus, EventName, Listener } from '@wrongstack/contracts/kernel';
import type { Context } from '@wrongstack/core/agent';
import type { WstackPaths } from '@wrongstack/core/utils';
import type { WebSocket } from 'ws';
import { subscribeKanbanDaemonEvents } from './kanban-daemon-subscriber.js';
import type { ConnectedClient, WSServerMessage } from './types.js';
import { errMessage } from './ws-utils.js';

interface SetupEventsCoreWatcherDeps {
  events: EventBus;
  broadcast: (
    clients: Map<WebSocket, ConnectedClient>,
    msg: WSServerMessage,
    /** Deliver to the tab that owns this session, overriding the id on the
     *  payload. Needed when the payload names a SUBAGENT's session, which no
     *  tab subscribes to. */
    targetSessionId?: string,
  ) => void;
  clients: Map<WebSocket, ConnectedClient>;
  context: Context;
  wpaths?: WstackPaths | undefined;
}

export function registerSetupEventsCoreWatchers(
  deps: SetupEventsCoreWatcherDeps,
): Array<() => void> {
  const { broadcast, clients, context } = deps;
  const disposers: Array<() => void> = [];
  const conversationState = (context as { state?: Context['state'] }).state;
  if (typeof conversationState?.onChange === 'function') {
    disposers.push(
      conversationState.onChange((change) => {
        if (change.kind !== 'todos_replaced') return;
        broadcast(clients, {
          type: 'todos.updated',
          payload: {
            sessionId: context.session?.id ?? '',
            todos: [...change.todos],
            revision: conversationState.revision,
          },
        });
      }),
    );
  }
  disposers.push(
    deps.events.on('provider.todos_updated', (event) => {
      // The shared context's state watcher already published the same update.
      if (
        event.ctx === context &&
        typeof conversationState?.onChange === 'function' &&
        context.session?.id === event.sessionId
      ) {
        return;
      }
      broadcast(
        clients,
        {
          type: 'todos.updated',
          payload: { sessionId: event.sessionId, todos: event.todos, revision: event.revision },
        },
        event.sessionId,
      );
    }),
  );
  disposers.push(
    deps.events.on('provider.acp_mode_updated', (event) => {
      broadcast(
        clients,
        {
          type: 'acp.mode',
          payload: {
            ok: true,
            agentId: event.agentId,
            sessionId: event.sessionId,
            modes: event.modes,
          },
        },
        event.sessionId,
      );
    }),
  );
  disposers.push(
    deps.events.on('provider.acp_commands_updated', (event) => {
      broadcast(
        clients,
        {
          type: 'acp.commands',
          payload: {
            ok: true,
            agentId: event.agentId,
            sessionId: event.sessionId,
            commands: event.commands,
          },
        },
        event.sessionId,
      );
    }),
  );

  const projectRoot = context.projectRoot;
  if (projectRoot) {
    disposers.push(
      subscribeKanbanDaemonEvents(projectRoot, (message) => broadcast(clients, message)),
    );
  }
  return disposers;
}

export function registerSetupEventsClientStatusWriter(
  deps: SetupEventsCoreWatcherDeps,
): () => void {
  const { broadcast, clients, events, wpaths } = deps;
  const on = <E extends EventName>(event: E, listener: Listener<E>): (() => void) =>
    events.on(event, listener);

  return on('client.status', async (e) => {
    broadcast(clients, { type: 'client.status_update', payload: e });

    if (wpaths?.projectStatus && e.projectHash !== 'unknown') {
      try {
        const statusFile = wpaths.projectStatus(e.projectHash);
        const dir = path.dirname(statusFile);
        await fs.mkdir(dir, { recursive: true });
        await fs.writeFile(statusFile, JSON.stringify(e, null, 2), 'utf-8');
      } catch (err) {
        console.error(
          JSON.stringify({
            level: 'error',
            event: 'setup_events.status_write_failed',
            message: errMessage(err),
            timestamp: new Date().toISOString(),
          }),
        );
      }
    }
  });
}
