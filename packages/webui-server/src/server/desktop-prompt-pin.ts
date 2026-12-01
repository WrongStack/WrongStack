import type { Config } from '@wrongstack/contracts/types';
import { isSystemInstructionVariant, type SystemInstructionVariant } from '@wrongstack/core/agent';
import { patchConfig } from './boot.js';

/**
 * The variant a desktop host pinned on this engine process.
 *
 * Each desktop tab is its own process. The pin is in-memory only: writing it
 * to the shared profile would make the next tab, and the CLI, boot as whichever
 * tab saved last.
 */
export function desktopPinnedPromptVariant(
  env: NodeJS.ProcessEnv = process.env,
): SystemInstructionVariant | undefined {
  const value = env['WRONGSTACK_DESKTOP_SYSTEM_PROMPT_VARIANT'];
  return isSystemInstructionVariant(value) ? value : undefined;
}

/** Config the boot prompt and session meta are seeded from, with the desktop pin applied. */
export function pinDesktopPromptConfig(
  config: Config,
  env: NodeJS.ProcessEnv = process.env,
): Config {
  const variant = desktopPinnedPromptVariant(env);
  if (!variant || config.systemPrompt?.variant === variant) return config;
  return patchConfig(config, {
    systemPrompt: { ...(config.systemPrompt ?? {}), variant },
  });
}
