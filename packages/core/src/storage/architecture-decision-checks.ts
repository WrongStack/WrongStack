import type { ArchitectureDecisionContextPort } from '@wrongstack/contracts/types/architecture-decision-context';
import type { TextBlock } from '@wrongstack/contracts/types/blocks';
import type { AgentContext } from '@wrongstack/contracts/types/context';
import type { PermissionPolicy } from '@wrongstack/contracts/types/permission';
import type { Tool } from '@wrongstack/contracts/types/tool';
import { formatProjectSuppliedBlock } from '../utils/project-supplied-fence.js';
import {
  architectureDecisionReadAuthorizer,
  checkArchitectureDecisions,
} from './architecture-decision-compliance.js';
import { buildArchitectureDecisionBlock } from './architecture-decision-context.js';
import { ArchitectureDecisionStore } from './architecture-decision-store.js';

/**
 * Host-computed results of the accepted decisions' declared checks. The
 * permission policy is looked up only when an accepted decision has checks; a
 * missing or throwing policy yields a blocked result, never a throw.
 */
export async function buildArchitectureDecisionChecksBlock(
  ctx: AgentContext,
  getPermission: () => Pick<PermissionPolicy, 'explain'> | undefined,
  readTool?: Tool,
): Promise<TextBlock | undefined> {
  if (!ctx.projectRoot) return undefined;
  try {
    const records = new ArchitectureDecisionStore(ctx.projectRoot).list();
    if (!records.some((record) => record.status === 'accepted' && record.checks?.length)) {
      delete ctx.meta.architectureDecisionChecks;
      return undefined;
    }
    const report = await checkArchitectureDecisions(
      ctx.projectRoot,
      architectureDecisionReadAuthorizer(ctx, getPermission(), readTool),
    );
    ctx.meta.architectureDecisionChecks = report;
    return {
      type: 'text',
      text: formatProjectSuppliedBlock({
        tag: 'architecture_decision_checks',
        source: 'WrongStack bounded read-only checker',
        body: [
          `Current ADR check result: ${report.status}. These files were inspected for this request.`,
          'These checks validate only their declared conditions for the inspected bytes. They do not grant permissions or certify the whole architecture. A blocked check is not a pass. Address failed constraints before reporting the scoped work complete; continue independent work.',
          ...report.results.map(
            (result) =>
              `${result.decisionId} r${result.revision} ${result.contentHash} | ${result.checkId} | ${result.path} | ${result.status}: ${result.message}${result.fileHash ? ` SHA256=${result.fileHash}` : ''}`,
          ),
        ].join('\n'),
        notice: [
          'Host-computed check results for user-accepted ADRs; no project code or commands were executed.',
        ],
      }),
    };
  } catch {
    ctx.meta.architectureDecisionChecks = {
      status: 'blocked',
      message: 'ADR compliance checks unavailable.',
    };
    return {
      type: 'text',
      text: '[ADR compliance checks unavailable: blocked. No successful verification is claimed.]',
    };
  }
}

/** The storage-backed ADR context the runtime binds for the agent loop. */
export const storageArchitectureDecisionContext: ArchitectureDecisionContextPort = {
  buildDecisionBlock: buildArchitectureDecisionBlock,
  buildChecksBlock: buildArchitectureDecisionChecksBlock,
  async checkCompletion(ctx, getPermission, readTool, targets) {
    try {
      // Do not trust a pre-provider pass or reparse prompt text. A last tool batch,
      // owned provider or concurrent review may have changed what must pass.
      const report = await checkArchitectureDecisions(
        ctx.projectRoot,
        (file) => architectureDecisionReadAuthorizer(ctx, getPermission(), readTool)(file),
        undefined,
        targets,
      );
      ctx.meta.architectureDecisionCompletion = report;
      if (report.status === 'pass' || report.status === 'not_configured') return;
      const problem = report.results.find((result) => result.status !== 'pass');
      return problem
        ? `ADR verification ${problem.status}: ${problem.decisionId} r${problem.revision}, check ${problem.checkId}. ${problem.message} See /adr check ${problem.decisionId}.`
        : 'ADR verification blocked: decisions changed during evaluation. Retry /adr check.';
    } catch {
      ctx.meta.architectureDecisionCompletion = { status: 'blocked' };
      return 'ADR verification blocked: registry or checker unavailable. Retry /adr check.';
    }
  },
};
