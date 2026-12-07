/**
 * Accessibility / screen-reader mode (`--screen-reader`, `--ax-screen-reader`,
 * or `WRONGSTACK_SCREEN_READER=1`).
 *
 * Replaces visual terminal boxes, ANSI color escapes, and screen clears with
 * linear plain text optimized for VoiceOver, NVDA, JAWS, and Orca.
 */

const ANSI_ESCAPE_RE = /\x1b\[[0-9;?]*[A-Za-z]/g;

export function isScreenReaderEnabled(
  flags: Readonly<Record<string, string | boolean | undefined>>,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  if (flags['screen-reader'] === true || flags['ax-screen-reader'] === true) return true;
  const raw = env['WRONGSTACK_SCREEN_READER']?.trim().toLowerCase();
  return raw === '1' || raw === 'true' || raw === 'yes';
}

/**
 * Mutate CLI flags and env in-place when screen-reader mode is active:
 * forces linear REPL output (`--no-tui`, `--no-banner`, `NO_COLOR=1`).
 */
export function applyScreenReaderFlags(
  flags: Record<string, string | boolean>,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  if (!isScreenReaderEnabled(flags, env)) return false;
  flags['tui'] = false;
  flags['no-tui'] = true;
  flags['no-banner'] = true;
  env['NO_COLOR'] = '1';
  return true;
}

/** Strip ANSI escape codes and decorative carriage returns for screen readers. */
export function stripScreenReaderNoise(text: string): string {
  return text.replace(ANSI_ESCAPE_RE, '').replace(/\r(?!\n)/g, '');
}
