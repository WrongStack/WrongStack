import { color } from '@wrongstack/core/utils';

/**
 * Moves this terminal to `root`. Resolves to an error text, to null when it is
 * done, or to `restart` when the host must exit for the project to open.
 */
export type InPlaceProjectSwitch = (
  root: string,
  name: string,
) => Promise<string | null | { restart: true }>;

let inPlaceSwitch: InPlaceProjectSwitch | undefined;

/**
 * Set by a host that owns the terminal (the TUI). A second wstack started while
 * it runs would read the same keys. Returns the teardown.
 */
export function provideInPlaceProjectSwitch(run: InPlaceProjectSwitch): () => void {
  inPlaceSwitch = run;
  return () => {
    if (inPlaceSwitch === run) inPlaceSwitch = undefined;
  };
}

/** Switch through the host when it can; undefined when a new process is needed. */
export async function switchInPlace(
  root: string,
  name: string,
): Promise<{ message: string; exit?: true } | undefined> {
  if (!inPlaceSwitch) return undefined;
  const error = await inPlaceSwitch(root, name);
  if (error && typeof error === 'object')
    return { message: color.green(`Opening ${name} (${root})`), exit: true };
  return {
    message: error
      ? color.red(`Project switch failed: ${error}`)
      : color.green(`Switched project: ${name} (${root})`),
  };
}
