/**
 * Canonical execution-surface selection for the CLI composition root.
 *
 * Keep precedence here instead of duplicating flag checks across boot tests,
 * launchers, and execute(): a one-shot prompt owns the process, WebUI owns
 * stdout when requested alongside TUI, and --no-tui falls back to REPL.
 */
type ExecutionMode = 'single-shot' | 'tui' | 'webui' | 'repl';

export function resolveExecutionMode(
  positional: readonly string[],
  flags: Readonly<Record<string, string | boolean>>,
): ExecutionMode {
  const prompt = typeof flags['prompt'] === 'string' ? flags['prompt'] : '';
  if (positional.length > 0 || prompt.length > 0) return 'single-shot';
  if (flags.tui && flags['no-tui'] !== true && !flags.webui) return 'tui';
  if (flags.webui) return 'webui';
  return 'repl';
}

/**
 * Agora starts host-mode runs with `--from-agora`, and its reopen path does not
 * always repeat `--tui`. Host mode is the TUI surface unless the caller asked
 * for a one-shot prompt, a subcommand, `--no-tui`, or another surface.
 */
export function applyHostTuiDefault(
  positional: readonly string[],
  flags: Record<string, string | boolean>,
): void {
  if (
    flags['from-agora'] === true &&
    flags.tui !== true &&
    flags['no-tui'] !== true &&
    flags.webui !== true &&
    positional.length === 0 &&
    typeof flags['prompt'] !== 'string'
  ) {
    flags.tui = true;
  }
}
