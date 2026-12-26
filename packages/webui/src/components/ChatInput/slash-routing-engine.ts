import { safeId } from '@/lib/utils';
import { confirmModal } from '../ConfirmModal';
import type { ChatAssistantMessage, SlashRoutingClient } from './slash-routing-types.js';

/**
 * The TUI's commands the engine runs itself (`command.list` / `command.run`): /sandbox,
 * /prune, /init, /push, /security, the skill and prompt library commands and the rest that
 * need no terminal. The WebUI's own slash commands are routed first; these come after them,
 * before a draft would go to the model.
 */
interface EngineCommandEntry {
  name: string;
  aliases: string[];
  description: string;
  destructive: boolean;
}

let catalog: EngineCommandEntry[] = [];
let requested = false;

function entry(value: unknown): EngineCommandEntry | null {
  if (!value || typeof value !== 'object') return null;
  const item = value as Record<string, unknown>;
  if (typeof item['name'] !== 'string' || !item['name']) return null;
  return {
    name: item['name'],
    aliases: Array.isArray(item['aliases'])
      ? item['aliases'].filter((alias): alias is string => typeof alias === 'string')
      : [],
    description: typeof item['description'] === 'string' ? item['description'] : '',
    destructive: item['destructive'] === true,
  };
}

/** Asks the engine for its commands once; later drafts read the cached list. */
export function requestEngineCommands(client: SlashRoutingClient | null | undefined): void {
  if (requested || !client?.on || !client.send) return;
  requested = true;
  const off = client.on('command.catalog', (message) => {
    off();
    const commands = (message.payload as { commands?: unknown } | undefined)?.commands;
    catalog = Array.isArray(commands)
      ? commands.map(entry).filter((item): item is EngineCommandEntry => item !== null)
      : [];
  });
  // The real WS client returns `false` when the frame never left the tab (socket closed with a
  // full outbound queue). That is a request that did not happen: drop the listener and leave the
  // latch open, so the next call asks again. Latching it anyway kept the catalog empty for the
  // page's lifetime, and every portable engine command then fell through to the model as prose.
  if (client.send({ type: 'command.list', payload: {} }) === false) {
    off();
    requested = false;
  }
}

/** The engine's commands as slash suggestions, skipping names the WebUI already owns. */
/** A slash suggestion, shaped like the WebUI's own (`SlashCommandDef`) without importing it. */
interface EngineSlashSuggestion {
  name: string;
  aliases: string[];
  description: string;
  category: 'Inspect';
}

export function engineSlashCommands(
  owned: readonly { name: string; aliases?: readonly string[] | undefined }[],
): EngineSlashSuggestion[] {
  const taken = new Set(owned.flatMap((command) => [command.name, ...(command.aliases ?? [])]));
  return catalog.flatMap((item) =>
    taken.has(`/${item.name}`)
      ? []
      : [
          {
            name: `/${item.name}`,
            aliases: item.aliases.map((alias) => `/${alias}`),
            description: item.description,
            category: 'Inspect' as const,
          },
        ],
  );
}

/** The engine command a slash name names, by name or alias. */
function findEngineCommand(name: string): EngineCommandEntry | undefined {
  const bare = name.replace(/^\//, '').toLowerCase();
  return catalog.find((item) => item.name === bare || item.aliases.includes(bare));
}

/**
 * The portable engine commands the WebUI may dispatch directly over
 * `command.run` before `command.catalog` has hydrated. Only names the hosting
 * process really implements (`buildPortableCommands` in
 * `@wrongstack/runtime/commands`) belong here: a name outside this set is
 * never sent, so an unimplemented command can never be answered with the
 * "finished." confirmation of a command that never ran.
 */
export const DIRECT_ENGINE_COMMANDS: ReadonlySet<string> = new Set([
  'panel',
  'tree',
  'plugin',
  'image',
  // `/acp` is portable too, and the external ACP dispatch reuses it: an
  // advertised native command is sent as the explicit `/acp command` form.
  'acp',
  // Served by every engine with a fleet (`portableCommandRoute`'s review Director,
  // or the CLI's own command when it hosts the WebUI). Sent to the model as text
  // instead, it would start a model turn that improvises a review.
  'tribunal',
]);

/** Commands whose result is a Markdown report, shown as Markdown instead of a text block. */
const MARKDOWN_RESULT_COMMANDS: ReadonlySet<string> = new Set(['tribunal']);

/** What a finished engine command adds to the chat. */
function resultContent(name: string, error: string, text: string): string {
  if (error) return `⚠️ /${name}: ${error}`;
  if (!text) return `/${name} finished.`;
  return MARKDOWN_RESULT_COMMANDS.has(name) ? text : `\`\`\`text\n${text}\n\`\`\``;
}

/**
 * Dispatches a known portable engine command directly over `command.run` even
 * when `command.catalog` has not yet hydrated on cold startup.
 *
 * Returns false for a name outside `DIRECT_ENGINE_COMMANDS` — nothing is sent
 * and the caller falls back to the model prompt.
 */
export function runDirectEngineSlashCommand(
  bareName: string,
  args: string,
  client: SlashRoutingClient | null | undefined,
  addMessage: (message: ChatAssistantMessage) => void,
  sendMsg?: ((content: string) => void) | undefined,
  sessionId?: string | undefined,
  onAccepted?: () => void,
): boolean {
  const normalizedName = bareName.replace(/^\//, '').toLowerCase();
  if (!DIRECT_ENGINE_COMMANDS.has(normalizedName)) return false;
  if (!client?.on || !client.send) return false;
  const requestId = safeId();
  const off = client.on('command.result', (message) => {
    const payload = message.payload as Record<string, unknown> | undefined;
    if (payload?.['requestId'] !== requestId) return;
    off?.();
    const error = typeof payload['error'] === 'string' ? payload['error'] : '';
    const text = typeof payload['message'] === 'string' ? payload['message'].trim() : '';
    addMessage({ role: 'assistant', content: resultContent(normalizedName, error, text) });
    const followUp = typeof payload['runText'] === 'string' ? payload['runText'].trim() : '';
    if (!error && followUp) sendMsg?.(followUp);
  });
  const delivered = client.send({
    type: 'command.run',
    payload: sessionId
      ? { name: normalizedName, args, requestId, sessionId }
      : (client.withSession?.({ name: normalizedName, args, requestId }) ?? {
          name: normalizedName,
          args,
          requestId,
        }),
  });
  // `false`: the frame never left the tab (closed socket with a full outbound queue). No result
  // can arrive, so nothing may keep listening and the caller must not be told "handled" silently.
  if (delivered === false) {
    off?.();
    addMessage({
      role: 'assistant',
      content: `⚠️ /${normalizedName} was not sent: the connection is unavailable.`,
    });
  } else if (delivered === true) {
    onAccepted?.();
  }
  return true;
}

/**
 * A dry run is a LEADING flag. Matching the token anywhere let a free-text argument that merely
 * quotes it (`/commit docs: explain --dry-run usage`) skip the confirmation of a destructive
 * command, which then changed project data without being asked about.
 */
const DRY_RUN_FLAG = /^--dry-run(?:\s|$)/;

/**
 * Runs an engine command and writes what it printed into the chat. A command that changes or
 * deletes data asks first; a LEADING `--dry-run` flag runs at once. The flag is the first token of
 * the argument list: the same word inside a free-text argument (`/commit docs: explain --dry-run`)
 * is message text, not a dry run, and must not skip the confirmation.
 */
export function runEngineSlashCommand(
  cmd: string,
  args: string,
  client: SlashRoutingClient | null | undefined,
  addMessage: (message: ChatAssistantMessage) => void,
  /** Sends the follow-up turn a command asks for (`runText`), as the user would. */
  sendMsg?: ((content: string) => void) | undefined,
  onAccepted?: () => void,
): boolean {
  const command = findEngineCommand(cmd);
  if (!command || !client?.on || !client.send) return false;
  const run = () => {
    const requestId = safeId();
    const off = client.on?.('command.result', (message) => {
      const payload = message.payload as Record<string, unknown> | undefined;
      if (payload?.['requestId'] !== requestId) return;
      off?.();
      const error = typeof payload['error'] === 'string' ? payload['error'] : '';
      const text = typeof payload['message'] === 'string' ? payload['message'].trim() : '';
      addMessage({ role: 'assistant', content: resultContent(command.name, error, text) });
      const followUp = typeof payload['runText'] === 'string' ? payload['runText'].trim() : '';
      if (!error && followUp) sendMsg?.(followUp);
    });
    const delivered = client.send?.({
      type: 'command.run',
      payload: client.withSession?.({ name: command.name, args, requestId }) ?? {
        name: command.name,
        args,
        requestId,
      },
    });
    // A refused frame cannot produce a result. Report the failure, but still claim the
    // command so the caller does not retry through a different route or send it to the model.
    if (delivered === false) {
      off?.();
      addMessage({
        role: 'assistant',
        content: `⚠️ /${command.name} was not sent: the connection is unavailable.`,
      });
    } else if (delivered === true) {
      onAccepted?.();
    }
  };
  if (command.destructive && !DRY_RUN_FLAG.test(args.trim())) {
    void confirmModal({
      title: `Run /${command.name}?`,
      message: `${command.description} This changes or deletes project data.`,
      confirmLabel: 'Run',
      danger: true,
    }).then((ok) => {
      if (ok) run();
    });
  } else {
    run();
  }
  return true;
}
