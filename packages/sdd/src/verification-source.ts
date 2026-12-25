/** Metadata key that says who wrote a task's `verificationCommand`. */
export const VERIFICATION_SOURCE_KEY = 'verificationCommandSource';
/** The command came from an acceptance criterion: the model wrote it, no person set it. */
export const VERIFICATION_FROM_ACCEPTANCE = 'acceptance';

/** Marked acceptance commands are used unless WRONGSTACK_SDD_VERIFY_FROM_ACCEPTANCE is 0. */
export function verificationFromAcceptanceEnabled(): boolean {
  return process.env['WRONGSTACK_SDD_VERIFY_FROM_ACCEPTANCE']?.trim() !== '0';
}
