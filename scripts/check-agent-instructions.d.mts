export const MAX_AGENT_INSTRUCTION_BYTES: number;
export function checkInstructionText(
  relPath: string,
  content: string,
  maxBytes?: number | null,
): string[];
export function checkTrackedWrongstackPaths(trackedFiles: readonly string[]): string[];
export function runAgentInstructionChecks(repoRoot?: string): string[];
