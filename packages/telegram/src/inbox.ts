import type { Logger } from '@wrongstack/contracts/types';
import type { TelegramApiMessage } from './api-client.js';
import type { TelegramIncomingMessage } from './bot-types.js';

/**
 * Inbound message handling (card 7A-4): the bounded incoming-message buffer,
 * the allowlist identity policy, and update→incoming mapping. Moved verbatim
 * from bot.ts; the bot keeps thin delegates so its public surface and the
 * white-box suites (which reach this owner through `bot.inbox`) keep working.
 */
export interface TelegramInboxDeps {
  log: Logger;
  /** Max messages to buffer for the agent to read. */
  bufferMax: number;
  allowedUsers: Set<string>;
  allowedChats: Set<string>;
  /** Called for each incoming message that passes allowlist checks. */
  onMessage(msg: TelegramIncomingMessage): void;
  /**
   * Best-effort denial notice sender — wired to the bot's retry-wrapped
   * `sendMessage`. Failures are swallowed by `processMessage` so an
   * unauthorized user cannot spam unhandled rejections into the poll loop.
   */
  sendNotice(chatId: string | number, text: string): Promise<unknown>;
}

export class TelegramInbox {
  private readonly deps: TelegramInboxDeps;

  // Circular buffer for incoming messages. Public readonly so the white-box
  // suites can seed it directly through `bot.inbox.buffer` without
  // type-asserting past module boundaries.
  readonly buffer: TelegramIncomingMessage[] = [];

  constructor(deps: TelegramInboxDeps) {
    this.deps = deps;
  }

  /**
   * Replace the inbound identity policy sets. Called by the plugin's
   * hot-reload path (api.onConfigChange) so changes to `inboundMode`,
   * `allowedUsers`, and `allowedChats` — all classified `hot` — take effect
   * on the live gate without a plugin restart. The new sets carry the same
   * semantics as construction (empty set = that dimension unrestricted,
   * non-empty = mandatory constraint, fail closed on missing identity).
   */
  updateAllowlist(allowedUsers: Set<string>, allowedChats: Set<string>): void {
    this.deps.allowedUsers = allowedUsers;
    this.deps.allowedChats = allowedChats;
  }

  /** Return buffered messages, newest first. Optionally filter by chat. */
  getMessages(opts?: {
    chatId?: string | number | undefined;
    limit?: number | undefined;
  }): TelegramIncomingMessage[] {
    let msgs = [...this.buffer].reverse();
    const cid =
      opts?.chatId !== undefined && opts.chatId !== null && String(opts.chatId).trim() !== ''
        ? String(opts.chatId).trim()
        : undefined;
    if (cid !== undefined) {
      msgs = msgs.filter((m) => String(m.chatId).trim() === cid);
    }
    const rawLimit = opts?.limit ?? 20;
    const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.floor(rawLimit)) : 20;
    return msgs.slice(0, limit);
  }

  /**
   * Drop messages older than or equal to the given message ID from the buffer
   * (optionally scoped to a specific chat).
   *
   * Telegram `message_id` is a PER-CHAT counter: ids are ordered only inside
   * one chat and are never comparable across chats. With an explicit
   * `chatId`, the drop is scoped to that chat. Without one, the drop is
   * scoped to the chat(s) that actually contain a buffered message with this
   * exact id — the anchor names a message in a specific chat, and only that
   * chat's `<= anchor` range is meaningful. Other chats keep their mail, so
   * the documented read→ack_last pattern (read newest-first across all
   * chats, ack the highest id seen) can never destroy mail from a chat the
   * agent never read — including messages truncated away by `limit`. A
   * single-chat deployment is unaffected: the one chat owns the anchor,
   * exactly as before.
   */
  acknowledge(lastMessageId: number, chatId?: string | number | undefined): number {
    const before = this.buffer.length;
    const cid =
      chatId !== undefined && chatId !== null && String(chatId).trim() !== ''
        ? String(chatId).trim()
        : undefined;
    // Unscoped: the chat(s) that own the anchor id. Derived from the buffer
    // because a bare per-chat id cannot name a chat on its own.
    const anchorChats =
      cid === undefined
        ? new Set(
            this.buffer
              .filter((buffered) => buffered.messageId === lastMessageId)
              .map((buffered) => String(buffered.chatId)),
          )
        : undefined;
    const remaining: TelegramIncomingMessage[] = [];
    for (const buffered of this.buffer) {
      if (cid !== undefined) {
        if (String(buffered.chatId) === cid && buffered.messageId <= lastMessageId) {
          continue;
        }
      } else if (anchorChats?.has(String(buffered.chatId)) && buffered.messageId <= lastMessageId) {
        continue;
      }
      remaining.push(buffered);
    }
    this.buffer.length = 0;
    this.buffer.push(...remaining);
    return before - this.buffer.length;
  }

  get bufferCount(): number {
    return this.buffer.length;
  }

  /**
   * Apply the inbound identity policy to every update type. A non-empty set is
   * a mandatory constraint: missing identity fails closed instead of bypassing
   * the allowlist. An empty set leaves that identity dimension unrestricted.
   * Public because ApprovalFlow consumes the same gate via the bot's wiring.
   */
  denialReason(
    userId: string | undefined,
    chatId: string | undefined,
  ): 'user' | 'chat' | undefined {
    // Check the chat first so a doubly-blocked message cannot trigger an
    // unauthorized-user reply into an arbitrary, non-allowlisted chat.
    if (
      this.deps.allowedChats.size > 0 &&
      (chatId === undefined || !this.deps.allowedChats.has(chatId))
    ) {
      return 'chat';
    }
    if (
      this.deps.allowedUsers.size > 0 &&
      (userId === undefined || !this.deps.allowedUsers.has(userId))
    ) {
      return 'user';
    }
    return undefined;
  }

  processMessage(msg: TelegramApiMessage & { text: string }): void {
    const chatId = String(msg.chat.id);
    const userId = msg.from ? String(msg.from.id) : undefined;
    const denialReason = this.denialReason(userId, chatId);

    if (denialReason === 'user') {
      this.deps.log.debug(
        `Ignoring message from user ${userId ?? 'unknown'} (not in allowedUsers)`,
      );
      // Best-effort denial notice: the reply itself can fail (bot blocked, chat
      // not found → non-retryable throw). Swallow so an unauthorized user
      // cannot spam a stream of unhandled rejections into the poll loop.
      void this.deps
        .sendNotice(chatId, '⛔ You are not authorized to interact with this bot.')
        .catch((err) =>
          this.deps.log.debug(
            `Failed to send denial notice: ${err instanceof Error ? err.message : String(err)}`,
          ),
        );
      return;
    }
    if (denialReason === 'chat') {
      this.deps.log.debug(`Ignoring message from chat ${chatId} (not in allowedChats)`);
      return;
    }

    const incoming: TelegramIncomingMessage = {
      messageId: msg.message_id,
      chatId: msg.chat.id,
      chatType: msg.chat.type,
      userId: msg.from?.id,
      userName: msg.from?.username ?? msg.from?.first_name,
      text: msg.text,
      timestamp: msg.date * 1000,
    };

    // An edit replaces the unread original, which the user corrected.
    const original = this.buffer.findIndex(
      (m) => m.messageId === incoming.messageId && m.chatId === incoming.chatId,
    );
    if (original >= 0) this.buffer.splice(original, 1);
    this.buffer.push(incoming);
    const rawMax = this.deps.bufferMax;
    const bufferMax =
      typeof rawMax === 'number' && Number.isFinite(rawMax) && rawMax >= 1
        ? Math.floor(rawMax)
        : 50;
    while (this.buffer.length > bufferMax) this.buffer.shift();

    this.deps.onMessage(incoming);
  }
}
