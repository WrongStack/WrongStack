import type { LoomChatState } from '@wrongstack/webui-protocol';
import { chatFileFor, readChatFile } from './loom-chat-store.js';
import { chatStateFor } from './loom-chat-view.js';
import { currentLoomHost, type LoomHost } from './loom-host.js';

/**
 * Pushes the chat state of a conversation's Loom runs to that conversation
 * when one of its runs moves. Frames are coalesced per conversation: a burst
 * of journal lines becomes one `loom.chat.state`, while an approval or a
 * terminal change goes out at once.
 *
 * Pushed frames carry no `token` (nobody asked for them); they are addressed
 * by their `sessionId`, and the panel accepts them only for its own session.
 * The push never broadcasts: only connections displaying the owning
 * conversation receive it.
 */

export interface LoomChatPusherDeps {
  /** Conversations whose chat record names this run. */
  owners(runId: string): Promise<string[]>;
  /** The frame's state for one conversation. */
  state(sessionId: string): Promise<LoomChatState>;
  /** Deliver to the connections displaying that conversation. */
  send(sessionId: string, message: { type: 'loom.chat.state'; payload: LoomChatState }): void;
  onError?(error: unknown): void;
  /** Coalescing window; a change inside it folds into the pending frame. */
  delayMs?: number;
}

interface Pending {
  timer?: ReturnType<typeof setTimeout> | undefined;
  /** A flush is reading state right now. */
  active: boolean;
  /** Another change arrived during the flush; flush again after it. */
  dirty: boolean;
  /** The pending flush is for an approval or terminal change. */
  urgent: boolean;
}

const DEFAULT_DELAY_MS = 500;

export class LoomChatPusher {
  private readonly pending = new Map<string, Pending>();
  private stopped = false;

  constructor(private readonly deps: LoomChatPusherDeps) {}

  stop(): void {
    this.stopped = true;
    for (const entry of this.pending.values()) if (entry.timer) clearTimeout(entry.timer);
    this.pending.clear();
  }

  /** A journal line landed for `runId`; `immediate` for approvals and endings. */
  async runChanged(runId: string, immediate = false): Promise<void> {
    if (this.stopped) return;
    const owners = await this.deps.owners(runId);
    if (this.stopped) return;
    for (const sessionId of owners) this.queue(sessionId, immediate);
  }

  private queue(sessionId: string, immediate: boolean): void {
    let entry = this.pending.get(sessionId);
    if (!entry) {
      entry = { active: false, dirty: false, urgent: false };
      this.pending.set(sessionId, entry);
    }
    entry.dirty = true;
    entry.urgent ||= immediate;
    if (entry.active) return; // the running flush picks the change up
    if (entry.urgent) {
      if (entry.timer) clearTimeout(entry.timer);
      entry.timer = undefined;
      void this.flush(sessionId);
      return;
    }
    if (entry.timer) return;
    const timer = setTimeout(() => {
      entry.timer = undefined;
      void this.flush(sessionId);
    }, this.deps.delayMs ?? DEFAULT_DELAY_MS);
    timer.unref?.();
    entry.timer = timer;
  }

  private async flush(sessionId: string): Promise<void> {
    const entry = this.pending.get(sessionId);
    if (!entry || entry.active || this.stopped) return;
    entry.active = true;
    entry.dirty = false;
    try {
      const payload = await this.deps.state(sessionId);
      if (!this.stopped) this.deps.send(sessionId, { type: 'loom.chat.state', payload });
    } catch (error) {
      this.deps.onError?.(error);
    } finally {
      entry.active = false;
      // A change that landed during the read is not lost: push again for it.
      if (entry.dirty && !this.stopped) this.queue(sessionId, entry.urgent);
      else this.pending.delete(sessionId);
    }
  }
}

/** How long an owner lookup is reused; a run's chat records rarely move. */
const OWNERS_TTL_MS = 2_000;

/** The conversations a run belongs to, read from the project's chat records. */
export async function chatOwnersOf(projectRoot: string, runId: string): Promise<string[]> {
  const { sessions } = await readChatFile(chatFileFor(projectRoot));
  return Object.entries(sessions)
    .filter(([, records]) => records.some((record) => record.runId === runId))
    .map(([sessionId]) => sessionId);
}

type ChatSend = (sessionId: string, message: { type: string; payload: unknown }) => void;

const pushers = new WeakMap<ChatSend, LoomChatPusher>();

/**
 * The pusher for one connection-wiring send, shared by every Loom request on
 * it so coalescing survives between frames. The host is read at flush time:
 * it is the project's singleton, created by the route that triggered this.
 */
export function chatPusherFor(sendToConversation: ChatSend): LoomChatPusher {
  let pusher = pushers.get(sendToConversation);
  if (!pusher) {
    const owners = new Map<string, { at: number; ids: Promise<string[]> }>();
    pusher = new LoomChatPusher({
      owners: (runId) => {
        const host = currentLoomHost();
        if (!host) return Promise.resolve([]);
        const hit = owners.get(runId);
        if (hit && Date.now() - hit.at < OWNERS_TTL_MS) return hit.ids;
        const ids = chatOwnersOf(host.projectRoot, runId);
        owners.set(runId, { at: Date.now(), ids });
        return ids;
      },
      state: (sessionId) => {
        const host = currentLoomHost();
        if (!host) throw new Error('No Loom host for this project');
        return chatStateFor(host, sessionId, '', chatFileFor(host.projectRoot));
      },
      send: sendToConversation,
    });
    pushers.set(sendToConversation, pusher);
  }
  return pusher;
}

/** Keep the host type exported for callers typing the observer seam. */
export type { LoomHost };
