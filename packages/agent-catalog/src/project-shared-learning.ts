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
import { loadProjectAgentLearningPolicy } from './project-agent-learning-policy.js';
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

/** Who is writing to the shared buffer, and on whose behalf. */
export interface SharedLearnedCaptureOptions {
  /**
   * True only for an explicit person-driven surface (`/agent-improve capture`,
   * WebUI `agent-roster.capture`). Manual capture bypasses the shared buffer's
   * learning policy and its cooldown/frequency window, exactly as manual role
   * capture does. Defaults to false: automatic.
   */
  isManual?: boolean | undefined;
  /**
   * The roster role whose output is being captured. On the automatic path a
   * role whose learning is disabled must not write project-wide directives
   * either, or opting a role out would still let its output reach every
   * other role's prompt.
   */
  sourceRole?: string | undefined;
}

/**
 * Capture `## LEARNED [project]` blocks from one agent output into the shared
 * buffer. Runs the full role capture pipeline on the reserved pseudo-role.
 *
 * Automatic capture (the default) is gated like any role capture: the shared
 * pseudo-role's learning policy, its cooldown and per-window frequency cap,
 * and — when `sourceRole` is given — the producing role's learning policy.
 * Only an explicit manual surface may bypass those gates. Returns how many
 * directives landed.
 */
export function captureSharedLearnedFromOutput(
  output: string,
  projectRoot?: string,
  options: SharedLearnedCaptureOptions = {},
): number {
  if (!output.trim()) return 0;
  const isManual = options.isManual === true;
  if (
    !isManual &&
    options.sourceRole !== undefined &&
    !loadProjectAgentLearningPolicy(options.sourceRole, projectRoot).enabled
  ) {
    return 0;
  }
  const sharedOutput = extractLearnedBlocks(output)
    .filter((block) => LEARNED_PROJECT_TAG.test(block.heading))
    .map((block) => `## LEARNED\n\n${block.body}`)
    .join('\n\n');
  if (!sharedOutput.trim()) return 0;
  return captureLearnedFromAgentOutputDetailed(
    sharedOutput,
    SHARED_LEARNED_ROLE,
    projectRoot,
    isManual,
  ).captured;
}
