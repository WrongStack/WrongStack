import { toErrorMessage } from '../utils/error.js';
import type { AgentInternals } from './agent-internals.js';

// A run keeps its starting writer even if the host switches sessions mid-turn.
// Track the writer, not the agent, and never retain a closed session.
const degraded = new WeakSet<AgentInternals['ctx']['session']>();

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
    if (!degraded.has(writer)) {
      degraded.add(writer);
      a.events.emit('session.persistence', { sessionId: writer.id, degraded: true });
    }
    return;
  }
  if (degraded.delete(writer)) {
    a.events.emit('session.persistence', { sessionId: writer.id, degraded: false });
  }
}
