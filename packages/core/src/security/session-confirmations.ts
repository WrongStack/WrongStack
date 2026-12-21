import type { AgentContext } from '@wrongstack/contracts/types/context';
import type { Tool } from '@wrongstack/contracts/types/tool';
import {
  classifyShellSurfaceInput,
  isSensitiveReadCall,
  writesAgentState,
} from './permission-helpers.js';
import { isShellSurface } from './permission-policy-state.js';
import { exactApprovalKey } from './scoped-approval.js';
import { attachesWellKnownCredential } from './yolo-risk.js';

/** Only ordinary default confirms reach here, after the executor has rechecked
 * permissions for this invocation. Never persist or replay a policy exception. */
export class SessionConfirmations {
  private session: AgentContext['session'] | undefined;
  private grants = new WeakMap<Tool, Set<string>>();

  forCall(
    tool: Tool,
    input: unknown,
    ctx: AgentContext,
  ): { allowed: boolean; grant: () => void } | undefined {
    const session = ctx.session;
    if (
      !session ||
      ctx.signal.aborted ||
      (ctx.activeRunSessionId && ctx.activeRunSessionId !== session.id)
    )
      return undefined;
    if (this.session !== session) {
      this.session = session;
      this.grants = new WeakMap();
    }
    if (
      tool.permission !== 'confirm' ||
      tool.name === 'git' ||
      isSensitiveReadCall(tool, input) ||
      attachesWellKnownCredential(input) ||
      writesAgentState(tool, input, ctx.workingDir ?? ctx.cwd)
    )
      return undefined;
    if (
      isShellSurface(tool)
        ? classifyShellSurfaceInput(input, ctx.projectRoot) !== undefined
        : tool.riskTier === 'destructive'
    )
      return undefined;
    const key = exactApprovalKey({ tool: tool.name, input, sessionId: session.id }, ctx);
    const grants = this.grants;
    return {
      allowed: grants.get(tool)?.has(key) === true,
      grant: () => {
        if (ctx.session !== session || ctx.signal.aborted) return;
        const keys = grants.get(tool) ?? new Set<string>();
        grants.set(tool, keys.add(key));
      },
    };
  }
}
