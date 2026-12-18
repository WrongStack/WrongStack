/**
 * Shared project learning layer — cross-role knowledge transfer.
 *
 * Role-level LEARNED capture is per-role by design: a convention `executor`
 * learns never reaches `backend`. Directives that are repository-wide —
 * naming, verification policy, toolchain rules — are marked
 * `## LEARNED [project]` and routed here, into a reserved pseudo-role buffer
 * at `.wrongstack/agents/project-shared/learned.md`.
 *
 * The buffer reuses the ENTIRE per-role pipeline by living behind
 * `SHARED_LEARNED_ROLE`: structured entries, de-duplication, quality gates,
 * the hard-limit budget with archival eviction, outcome scoring from every
 * role's graded task (`recordDirectiveOutcomes(SHARED_LEARNED_ROLE, …)`), and
 * quarantine. It is injected into every roster role's prompt by
 * `buildProjectContextualizedPrompt`.
 *
 * The pseudo-role id is excluded from `listProjectAgentRoles`, so it never
 * surfaces in the roster, the leader menu, dispatch, or conflict detection,
 * and `createProjectAgent` refuses to recreate it as a role.
 */

import * as path from 'node:path';
import {
  captureLearnedFromAgentOutputDetailed,
  extractLearnedBlocks,
} from './project-agent-capture.js';
import {
  LEARNED_PROJECT_TAG,
  SHARED_LEARNED_ROLE,
  readRoleFileForUpdate,
  roleDir,
} from './project-agent-paths.js';

/** `.wrongstack/agents/project-shared/learned.md` */
export function sharedLearnedPath(projectRoot?: string): string {
  return path.join(roleDir(SHARED_LEARNED_ROLE, projectRoot), 'learned.md');
}

/** The rendered shared document, or '' when no project-wide directive exists. */
export function loadSharedLearned(projectRoot?: string): string {
  try {
    return readRoleFileForUpdate(sharedLearnedPath(projectRoot));
  } catch {
    // Unreadable is treated like absent: a broken shared buffer must never
    // fail a spawn, exactly like role learning is fail-open.
    return '';
  }
}

/**
 * Capture `## LEARNED [project]` blocks from one agent output into the shared
 * buffer. Runs the full role capture pipeline on the reserved pseudo-role
 * with manual semantics: no per-buffer window cap, because several roles may
 * route to it inside one window and de-duplication plus the hard-limit budget
 * already bound its growth. Returns how many directives landed.
 */
export function captureSharedLearnedFromOutput(
  output: string,
  projectRoot?: string,
): number {
  if (!output.trim()) return 0;
  const sharedOutput = extractLearnedBlocks(output)
    .filter((block) => LEARNED_PROJECT_TAG.test(block.heading))
    .map((block) => `## LEARNED\n\n${block.body}`)
    .join('\n\n');
  if (!sharedOutput.trim()) return 0;
  return captureLearnedFromAgentOutputDetailed(
    sharedOutput,
    SHARED_LEARNED_ROLE,
    projectRoot,
    true,
  ).captured;
}
