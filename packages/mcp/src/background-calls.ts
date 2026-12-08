export type MCPBackgroundCallStatus = 'running' | 'completed' | 'failed';

export interface MCPBackgroundCallRecord {
  id: string;
  serverName: string;
  toolName: string;
  qualifiedName: string;
  status: MCPBackgroundCallStatus;
  startedAt: number;
  finishedAt?: number | undefined;
  durationMs?: number | undefined;
  result?: string | undefined;
  error?: string | undefined;
}

const MAX_RECORDS = 64;

/**
 * Parse `WRONGSTACK_MCP_AUTO_BACKGROUND_MS` (or `CLAUDE_CODE_MCP_AUTO_BACKGROUND_MS`
 * for drop-in compatibility). Returns `0` (disabled) when unset, `0`, or invalid.
 */
export function resolveMcpAutoBackgroundMs(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env['WRONGSTACK_MCP_AUTO_BACKGROUND_MS'] ?? env['CLAUDE_CODE_MCP_AUTO_BACKGROUND_MS'];
  if (!raw?.trim()) return 0;
  const parsed = Number.parseInt(raw.trim(), 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return 0;
  return parsed;
}

/**
 * Bounded in-memory registry tracking long-running MCP tool calls that
 * transitioned to the background after exceeding `autoBackgroundMs`.
 */
export class MCPBackgroundCallRegistry {
  private readonly records = new Map<string, MCPBackgroundCallRecord>();
  private seq = 0;

  register(info: {
    serverName: string;
    toolName: string;
    qualifiedName: string;
    startedAt: number;
  }): MCPBackgroundCallRecord {
    const id = `mcp_bg_${++this.seq}`;
    const record: MCPBackgroundCallRecord = {
      id,
      serverName: info.serverName,
      toolName: info.toolName,
      qualifiedName: info.qualifiedName,
      status: 'running',
      startedAt: info.startedAt,
    };
    this.records.set(id, record);
    if (this.records.size > MAX_RECORDS) {
      let victim: string | undefined;
      for (const [key, entry] of this.records) {
        if (entry.status !== 'running') {
          victim = key;
          break;
        }
      }
      if (victim === undefined) {
        victim = this.records.keys().next().value;
      }
      if (victim !== undefined) this.records.delete(victim);
    }
    return record;
  }

  complete(id: string, result: string, now = Date.now()): void {
    const rec = this.records.get(id);
    if (!rec) return;
    rec.status = 'completed';
    rec.finishedAt = now;
    rec.durationMs = Math.max(0, now - rec.startedAt);
    rec.result = result;
  }

  fail(id: string, error: string, now = Date.now()): void {
    const rec = this.records.get(id);
    if (!rec) return;
    rec.status = 'failed';
    rec.finishedAt = now;
    rec.durationMs = Math.max(0, now - rec.startedAt);
    rec.error = error;
  }

  get(id: string): MCPBackgroundCallRecord | undefined {
    const rec = this.records.get(id);
    return rec ? { ...rec } : undefined;
  }

  list(): MCPBackgroundCallRecord[] {
    return [...this.records.values()].map((r) => ({ ...r }));
  }

  clear(): void {
    this.records.clear();
  }
}

export const defaultMcpBackgroundCalls = new MCPBackgroundCallRegistry();
