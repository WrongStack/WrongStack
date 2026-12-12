import type { SessionEvent } from '@wrongstack/contracts/types/session';
import { isOwnerEvent } from './replay.js';

// Only fold evicted events. The retained tail stays contiguous for branch offsets,
// recovery scans and sequence assignment. Do not retain snapshots or tool output.
export class ResumePrefix {
  private readonly records = new Map<string, { event: SessionEvent; bytes: number }>();
  private bytes = 0;
  private readonly skills = new Set<string>();

  private remove(key: string): void {
    const prior = this.records.get(key);
    if (!prior) return;
    this.bytes -= prior.bytes;
    this.records.delete(key);
    this.skills.delete(key);
  }

  observe(event: SessionEvent, bytes: number): void {
    let key: string;
    switch (event.type) {
      case 'agent_spawned':
      case 'agent_session_linked':
      case 'agent_stopped':
      case 'agent_error':
      case 'acp_companion_link':
        key = `${event.type}:${event.agentId}`;
        break;
      case 'delegate_started':
      case 'delegate_completed':
      case 'delegation_delivered': {
        if (!event.delegationId || !isOwnerEvent(event)) return;
        const id = event.delegationId;
        if (event.type === 'delegation_delivered') {
          this.remove(`delegate_started:${id}`);
          this.remove(`delegate_completed:${id}`);
          return;
        }
        if (event.mode === 'background' && event.type === 'delegate_completed') {
          this.remove(`delegate_started:${id}`);
        }
        key = `${event.type}:${id}`;
        break;
      }
      case 'subagent_model_plan':
      case 'acp_runtime_settings':
      case 'leader_effort':
        if (!isOwnerEvent(event)) return;
        key = event.type;
        break;
      case 'user_input':
        if (!isOwnerEvent(event)) return;
        for (const name of this.skills) this.remove(name);
        key = 'user_input';
        break;
      case 'skill_activated':
        if (!isOwnerEvent(event)) return;
        key = `skill:${event.skillName}`;
        break;
      default:
        return;
    }
    this.remove(key);
    if (bytes > 4 * 1024 * 1024) return;
    if (event.type === 'skill_activated') this.skills.add(key);
    this.records.set(key, { event, bytes });
    this.bytes += bytes;
    while (this.records.size > 8192 || this.bytes > 4 * 1024 * 1024) {
      const oldest = this.records.keys().next().value;
      if (oldest === undefined) break;
      this.remove(oldest);
    }
  }

  events(): SessionEvent[] {
    return Array.from(this.records.values(), ({ event }) => event);
  }
}
