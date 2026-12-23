import { toErrorMessage } from '../utils/error.js';
import type { AgentInternals } from './agent-internals.js';

// A run keeps its starting writer even if the host switches sessions mid-turn.
// Track the writer, not the agent, and never retain a closed session.
const degraded = new WeakSet<AgentInternals['ctx']['session']>();

function reportDegraded(a: AgentInternals, writer: AgentInternals['ctx']['session']): void {
  if (degraded.has(writer)) return;
  degraded.add(writer);
  a.events.emit('session.persistence', { sessionId: writer.id, degraded: true });
}

/**
 * A write the run cannot go on without. Its failure still ends the run, and it
 * never reaches the next boundary flush, so it is reported here.
 */
export async function writeSessionCritical(
  a: AgentInternals,
  writer: AgentInternals['ctx']['session'],
  write: () => Promise<unknown>,
): Promise<void> {
  try {
    await write();
  } catch (err) {
    reportDegraded(a, writer);
    throw err;
  }
}

export async function flushSessionBoundary(
  a: AgentInternals,
  writer: AgentInternals['ctx']['session'],
  boundary: string,
): Promise<void> {
  try {
    await a.ctx.flushConversationJournal();
    await writer.flush();
  } catch (err) {
    a.logger.warn(`${boundary} flush failed: ${toErrorMessage(err)}`);
    reportDegraded(a, writer);
    return;
  }
  if (degraded.delete(writer)) {
    a.events.emit('session.persistence', { sessionId: writer.id, degraded: false });
  }
}
