/** `$(cat <<'EOF' … EOF)`, the usual way to pass a multi-line commit message. */
const HEREDOC_START = /\$\(\s*cat\s+<<-?\s*(['"]?)([A-Za-z_]\w*)\1[ \t]*\r?\n/g;
/** Far above any real command; bounds the search for closing lines. */
const MAX_HEREDOCS = 50;

/**
 * Take heredoc bodies out of a command, leaving a marker in their place: the
 * shell reads the body verbatim, so its quotes and separators are not syntax.
 * `restore` puts the text back into an extracted message.
 */
export function extractHeredocs(command: string): {
  command: string;
  restore: (message: string) => string;
} {
  const bodies: string[] = [];
  let flat = '';
  let copied = 0;
  let seen = 0;
  for (const start of command.matchAll(HEREDOC_START)) {
    if (start.index < copied) continue;
    if (++seen > MAX_HEREDOCS) break;
    const from = start.index + start[0].length;
    const end = new RegExp(`\\r?\\n[ \\t]*${start[2]}[ \\t]*(?:\\r?\\n\\s*)?\\)`).exec(
      command.slice(from),
    );
    if (!end) continue;
    flat += `${command.slice(copied, start.index)}\u0000${bodies.length}\u0000`;
    bodies.push(command.slice(from, from + end.index));
    copied = from + end.index + end[0].length;
  }
  flat += command.slice(copied);
  return {
    command: flat,
    restore: (message) => message.replace(/\u0000(\d+)\u0000/g, (_m, n) => bodies[Number(n)] ?? ''),
  };
}
