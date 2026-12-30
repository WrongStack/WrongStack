/**
 * Tokenize a command string into an argv array **without** shell interpolation.
 *
 * Splits on whitespace while respecting single and double quotes (matching
 * POSIX shell quoting rules for the common cases). On Windows, a backslash
 * outside quotes is preserved as a path separator unless it escapes
 * whitespace or a quote. Shell metacharacters (`;`, `|`, `&&`, `$()`,
 * backticks, `>`, `<`) that appear *inside* a token are preserved as literal
 * characters — they are passed to the executable as argument data, never
 * interpreted by a shell.
 *
 * Returns `undefined` when the input is empty/whitespace or contains
 * unbalanced quotes (which would indicate a malformed command).
 */
export function tokenizeCommand(command: string): string[] | undefined {
  const trimmed = command.trim();
  if (!trimmed) return undefined;

  const argv: string[] = [];
  let current = '';
  let inSingle = false;
  let inDouble = false;
  let hasToken = false;

  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i]!;

    if (inSingle) {
      if (ch === "'") {
        inSingle = false;
      } else {
        current += ch;
      }
      continue;
    }

    if (inDouble) {
      if (ch === '"') {
        inDouble = false;
      } else if (ch === '\\' && i + 1 < trimmed.length) {
        // Inside double quotes, backslash escapes only ", \, $, and `.
        const next = trimmed[i + 1]!;
        if (next === '"' || next === '\\' || next === '$' || next === '`') {
          current += next;
          i++;
        } else {
          current += ch;
        }
      } else {
        current += ch;
      }
      continue;
    }

    if (ch === "'") {
      inSingle = true;
      hasToken = true;
      continue;
    }

    if (ch === '"') {
      inDouble = true;
      hasToken = true;
      continue;
    }

    if (ch === '\\' && i + 1 < trimmed.length) {
      // On Windows a backslash is normally a path separator, not a POSIX
      // escape. Keep it unless it escapes whitespace or a quote — those are
      // the cases a caller needs to embed a literal delimiter in one token.
      const next = trimmed[i + 1]!;
      if (
        process.platform === 'win32' &&
        next !== ' ' &&
        next !== '\t' &&
        next !== '"' &&
        next !== "'"
      ) {
        current += ch;
        hasToken = true;
        continue;
      }
      // Outside quotes, backslash escapes the next character literally.
      current += next;
      i++;
      hasToken = true;
      continue;
    }

    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
      if (hasToken) {
        argv.push(current);
        current = '';
        hasToken = false;
      }
      continue;
    }

    current += ch;
    hasToken = true;
  }

  // Unbalanced quote — refuse to execute.
  if (inSingle || inDouble) return undefined;

  argv.push(current);

  return argv;
}
