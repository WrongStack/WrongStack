/** Terminal and tool-execution adapters used by the slash-command host. */
import { DEFAULT_TOOLS_CONFIG } from '@wrongstack/contracts/types';
import type { Agent } from '@wrongstack/core/agent';
import type { ToolRegistry } from '@wrongstack/core/registry';
import { color, isStdinTTY, sanitizeTerminalText } from '@wrongstack/core/utils';
import type { ReadlineInputReader } from '../input-reader.js';
import type { BuiltinSlashCommandDeps } from './slash-commands.js';

type SlashCommandDeps = BuiltinSlashCommandDeps;

export function createCommandHostAdapters(input: {
  agent: Agent;
  toolRegistry: ToolRegistry;
  interruptController: {
    confirmSlash?: ((question: string, defaultYes: boolean) => Promise<boolean | null>) | undefined;
  };
  reader: ReadlineInputReader;
}): Pick<SlashCommandDeps, 'executeTool' | 'confirm'> {
  const adapters: Pick<SlashCommandDeps, 'executeTool'> &
    Required<Pick<SlashCommandDeps, 'confirm'>> = {
    executeTool: async (name, toolInput, context) => {
      const tool = input.toolRegistry.get(name);
      if (!tool) throw new Error(`Tool "${name}" is not registered in this session.`);
      const { outputs } = await input.agent.toolExecutor.executeBatch(
        [
          {
            type: 'tool_use',
            id: `slash-${name}-${Date.now()}`,
            name,
            input: toolInput,
          },
        ],
        context,
        'sequential',
      );
      const output = outputs[0];
      if (!output) throw new Error(`Tool "${name}" returned no result.`);
      let result = output.result;
      if (result.type === 'tool_confirm_pending') {
        // The TUI takes the executor's own prompt away, so the host asks. As in the agent
        // loop, the approved call then runs without a second permission check.
        const approved = await adapters.confirm(
          `Run ${name} ${sanitizeTerminalText(JSON.stringify(result.input))}?`,
          false,
        );
        if (approved !== true) throw new Error(`Tool "${name}" was not approved.`);
        const { block } = await input.agent.toolExecutor.executeTool(
          tool,
          {
            type: 'tool_use',
            id: result.toolUseId,
            name,
            input: result.input as Record<string, unknown>,
          },
          context,
          DEFAULT_TOOLS_CONFIG.perIterationOutputCapBytes,
          result.preToolContext,
        );
        result = block;
      }
      if (result.is_error) throw new Error(result.content);
      return { detail: result.content };
    },
    confirm: async (question, defaultYes = true) => {
      if (input.interruptController.confirmSlash) {
        return input.interruptController.confirmSlash(question, defaultYes);
      }
      if (!isStdinTTY()) return false;
      const hint = defaultYes ? '[Y/n/q]' : '[y/N/q]';
      try {
        const raw = await input.reader.readLine(
          `  ${color.amber('?')} ${question} ${color.dim(hint)} `,
        );
        const answer = raw.trim().toLowerCase();
        if (answer === 'q' || answer === 'quit' || answer === 'cancel') return null;
        if (answer === '') return defaultYes;
        return answer === 'y' || answer === 'yes';
      } catch {
        return false;
      }
    },
  };
  return adapters;
}
