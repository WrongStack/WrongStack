/**
 * --help / --version short-circuit — extracted from cli-main.ts.
 *
 * The baseline boot-shape test (PR 0 of Issue #29) showed that
 * `wstack --help` previously returned exit 2 because boot() ran
 * config I/O before reaching the help handler. This short-circuit
 * bypasses boot() entirely for informational flags.
 *
 * Returns the exit code (0) when a short-circuit fired, or null when
 * neither flag was present (caller should proceed to boot()).
 */
import { parseArgs } from '../arg-parser.js';
import { helpCmd, versionCmd } from '../subcommands/handlers/version-help.js';

/**
 * Check argv for --help / --version and dispatch directly.
 *
 * Returns 0 when a flag fired, or null when neither flag was present.
 * The renderer is a stub that writes to stdout — help text is plain
 * `write` calls, no TTY needed.
 *
 * When `--help` accompanies a known subcommand positional (e.g.
 * `wstack hq --help` or `wstack mcp add --help`), this renders the
 * focused / deep help directly for instantaneous output.
 * `--version` always fires globally — the CLI version is not
 * subcommand-specific.
 */
export async function handleHelpVersionShortCircuit(argv: string[]): Promise<number | null> {
  const { flags: earlyFlags, positional } = parseArgs(argv);
  const command = positional[0];
  const showHelp = earlyFlags['help'] === true || command === 'help';
  const showVersion = earlyFlags['version'] === true || (command === 'version' && !showHelp);
  if (!showHelp && !showVersion) {
    return null;
  }

  const stubRenderer = {
    write: (line: string) => {
      process.stdout.write(line);
    },
  } as never as Parameters<typeof helpCmd>[1]['renderer'];

  // `wstack desktop install --version <x>` names the Desktop release to
  // install; the desktop handler reads that flag from the raw argv.
  if (showVersion && command !== 'desktop') {
    return await versionCmd(earlyFlags['json'] === true ? ['--json'] : [], {
      renderer: stubRenderer,
    } as Parameters<typeof versionCmd>[1]);
  }

  if (showHelp) {
    // Both spellings share the same lazy, delegated help renderer.
    const topics = command === 'help' ? positional.slice(1) : positional;
    return await helpCmd(topics, { renderer: stubRenderer } as Parameters<typeof helpCmd>[1]);
  }
  return null;
}
