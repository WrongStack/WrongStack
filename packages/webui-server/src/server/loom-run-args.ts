/** Both project and chat approvals must identify the request the user saw.
 * The CLI checks that sequence while holding the run lease. */
export function approvalArgs(
  runId: string,
  payload: Record<string, unknown>,
  by: 'webui' | 'webui-chat',
): string[] | string {
  const seq = payload['approvalSeq'];
  if (typeof seq !== 'number' || !Number.isSafeInteger(seq) || seq <= 0) {
    return 'approvalSeq must be the seq of the approval being answered';
  }
  const choice = payload['choice'];
  // Choices can contain spaces but cannot be CLI flags or control characters.
  if (
    typeof choice !== 'string' ||
    !choice.trim() ||
    choice.length > 128 ||
    choice.startsWith('-') ||
    /[\x00-\x1f]/.test(choice)
  ) {
    return 'choice must be one of the options';
  }
  return ['approve', runId, choice, '--by', by, '--approval-seq', String(seq)];
}
