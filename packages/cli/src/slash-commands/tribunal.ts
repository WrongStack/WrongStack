import type { SlashCommand } from '@wrongstack/contracts/types';
import { buildTribunalCommand as buildHostTribunalCommand } from '@wrongstack/runtime/tribunal';
import type { SlashCommandContext } from './command-context.js';

export {
  parseTribunalArgs,
  sessionOwnedPaths,
  tribunalMetadata,
} from '@wrongstack/runtime/tribunal';

/**
 * The CLI/TUI's `/tribunal`: the shared command, with progress lines in the
 * terminal. The CLI-embedded WebUI serves this same instance (see
 * `HOST_FLEET_COMMANDS` in `execution-webui.ts`).
 */
export function buildTribunalCommand(opts: SlashCommandContext): SlashCommand {
  return buildHostTribunalCommand({
    ensureReviewDirector: opts.ensureReviewDirector,
    getPaths: () => opts.paths,
    getConfig: () => opts.configStore.get(),
    onStage: (stage, detail) => opts.renderer.writeInfo(`⚖️ ${stage}: ${detail}`),
  });
}
