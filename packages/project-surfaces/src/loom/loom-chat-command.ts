/** A local review draft, never a request to the Loom host to start a run. */
export interface LoomChatDraft {
  ref?: string;
  inputsText?: string;
  error?: string;
}

export const LOOM_CHAT_COMMAND = '/loom run';

/** Only an explicit composer command enters the Loom flow. */
export function parseLoomChatCommand(text: string): LoomChatDraft | null {
  const command = /^\/loom\s+run(?:\s+([\s\S]*))?$/i.exec(text.trim());
  if (!command) return null;
  const args = command[1];
  if (!args) return {};
  const end = args.search(/\s/);
  const ref = end === -1 ? args : args.slice(0, end);
  // Match the chat host's library-ref grammar; never accept paths or flags.
  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(ref)) {
    return { error: 'Use /loom run followed by a pipeline ID, or choose a pipeline below.' };
  }
  const inputsText = end === -1 ? '' : args.slice(end).trim();
  if (!inputsText) return { ref };
  return { ref, inputsText };
}
