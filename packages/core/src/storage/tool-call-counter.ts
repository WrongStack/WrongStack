import type { SessionEvent } from '@wrongstack/contracts/types/session';

/**
 * Counts the tool calls of a journal by call id, for the live summary and for
 * both rebuilds. `tool_call_start` is audit detail that `auditLevel: "minimal"`
 * leaves out; there a call shows as the `tool_use` block of its response and
 * the `tool_result` that answers it.
 */
export class ToolCallCounter {
  private readonly names = new Map<string, string>();
  private readonly started = new Set<string>();

  /** The tool's name when `event` is the first sign that a call ran. */
  observe(event: SessionEvent): string | undefined {
    if (event.type === 'llm_response') {
      // A journal on disk is not a type: content can be missing.
      if (!Array.isArray(event.content)) return undefined;
      for (const block of event.content) {
        if (block.type === 'tool_use') this.names.set(block.id, block.name);
      }
      return undefined;
    }
    if (event.type === 'tool_call_start') {
      this.started.add(event.id);
      return event.name;
    }
    if (event.type !== 'tool_result') return undefined;
    const name = this.names.get(event.id);
    this.names.delete(event.id);
    return this.started.delete(event.id) ? undefined : name;
  }
}
