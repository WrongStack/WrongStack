import type { RequirementIntakeRecord } from './types.js';

const oneLine = (value: string): string => value.replace(/[\r\n]+/g, ' ').trim();

/** The facts collected in a record beyond the request text, one per line. */
export function intakeFacts(record: RequirementIntakeRecord): string[] {
  const facts: string[] = [];
  if (record.businessGoal) facts.push(`Business goal: ${oneLine(record.businessGoal)}`);
  if (record.expectedOutcome) facts.push(`Expected outcome: ${oneLine(record.expectedOutcome)}`);
  if (record.scopeNotes) facts.push(`Scope notes: ${oneLine(record.scopeNotes)}`);
  for (const user of record.targetUsers) facts.push(`Target user: ${oneLine(user)}`);
  for (const constraint of record.constraints) facts.push(`Constraint: ${oneLine(constraint)}`);
  for (const context of record.providedContext) facts.push(`Context: ${oneLine(context)}`);
  if (record.priority !== 'unspecified') facts.push(`Priority: ${oneLine(record.priority)}`);
  return facts;
}

/**
 * The intent of an SDD interview that starts from a record: the request, or the
 * text the operator edited it to, followed by the collected facts, so the
 * interview does not ask for them again. It goes into the intent and not into
 * the interview's project context, which describes the code base and would be
 * replaced.
 */
export function intakeInterviewIntent(record: RequirementIntakeRecord, request?: string): string {
  const text = request?.trim() || record.originalRequest;
  const facts = intakeFacts(record);
  // The id goes along in any case: it is what leads from a task back to the request.
  if (facts.length === 0) return `${text}\n\n(requirement ${record.id})`;
  return `${text}\n\nAlready collected (requirement ${record.id}):\n${facts.map((fact) => `- ${fact}`).join('\n')}`;
}
