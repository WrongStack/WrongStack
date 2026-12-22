import { color } from '@wrongstack/core/utils';

/** Moves the running process to `root`; resolves to an error text or null. */
export type InPlaceProjectSwitch = (root: string, name: string) => Promise<string | null>;

let inPlaceSwitch: InPlaceProjectSwitch | undefined;

/**
 * Set by a host that owns the terminal and can re-root itself (the TUI). A
 * second wstack started from there would read the same keys as the first one,
 * without its launch flags. Returns the teardown.
 */
export function provideInPlaceProjectSwitch(run: InPlaceProjectSwitch): () => void {
  inPlaceSwitch = run;
  return () => {
    if (inPlaceSwitch === run) inPlaceSwitch = undefined;
  };
}

/** Switch in place when the host can; undefined when a new process is needed. */
export async function switchInPlace(
  root: string,
  name: string,
): Promise<{ message: string } | undefined> {
  if (!inPlaceSwitch) return undefined;
  const error = await inPlaceSwitch(root, name);
  return {
    message: error
      ? color.red(`Project switch failed: ${error}`)
      : color.green(`Switched project: ${name} (${root})`),
  };
}
