import path from 'node:path';
import type { ToolUseBlock } from '@wrongstack/contracts/types/blocks';
import type { ToolSettlement } from '@wrongstack/contracts/types/tool';
import { describeWriteTargets } from '../security/permission-helpers.js';
import { resolveArchitectureDecisionContext } from './agent-coordination.js';
import type { AgentInternals } from './agent-internals.js';

/** Run-local: neither transcript compaction nor a previous turn's writes affect scope. */
export function createAdrCompletionGuard(a: AgentInternals) {
  delete a.ctx.meta.architectureDecisionCompletion;
  const port = resolveArchitectureDecisionContext(a.container);
  let targets: Set<string> | null = new Set();
  return {
    unknownScope() {
      targets = null;
    },
    record(uses: ToolUseBlock[], settlements: ReadonlyMap<string, ToolSettlement>, cwd: string) {
      if (!port?.checkCompletion || !targets) return;
      for (const use of uses) {
        const settlement = settlements.get(use.id);
        // A failed command may still have written files. A declined one did not run.
        if (settlement !== 'completed' && settlement !== 'failed') continue;
        const tool = a.tools.get(use.name);
        if (!tool?.mutating) continue;
        // Only narrow to known file writers. A shell or wrapper's input.path
        // is not a declaration of everything it may have changed.
        const paths =
          tool.writeTargets || ['write', 'edit', 'replace'].includes(use.name)
            ? describeWriteTargets(tool, use.input)
            : [];
        if (!paths.length || targets.size + paths.length > 1024) {
          targets = null;
          return;
        }
        for (const file of paths) targets.add(path.resolve(cwd, file));
      }
    },
    async verify() {
      if (targets?.size === 0) return;
      return port?.checkCompletion?.(a.ctx, () => a.permission, a.tools.get('read'), targets);
    },
  };
}
