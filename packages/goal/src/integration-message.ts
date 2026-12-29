import { cutHead } from './phase-orchestrator-queries.js';
import type { PhaseGraph, PhaseNode } from './types.js';

const SUBJECT_CHARS = 72;

/** One line of at most `max` characters; titles come from a model or a person. */
function line(text: string, max: number): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${cutHead(flat, max - 1).trimEnd()}…` : flat;
}

/**
 * The message of a commit on the Goal branch. `/goal pr` publishes that branch,
 * so it says what the phase did to people who never saw the Goal.
 */
export function integrationMessage(graph: PhaseGraph, phase: PhaseNode): string {
  const done = [...phase.taskGraph.nodes.values()].filter((task) => task.status === 'completed');
  const subject = line(`${phase.name}: ${graph.title}`, SUBJECT_CHARS);
  if (done.length === 0) return subject;
  return `${subject}\n\n${done.map((task) => `- ${line(task.title, 200)}`).join('\n')}`;
}

export function repairMessage(graph: PhaseGraph): string {
  return line(`Repair after the final check: ${graph.title}`, SUBJECT_CHARS);
}
