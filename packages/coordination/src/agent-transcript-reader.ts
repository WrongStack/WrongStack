import { createReadStream } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import type { AgentTimelineEntry } from './agent-monitor-types.js';

const kinds = new Set<string>([
  'text',
  'thinking',
  'tool_use',
  'tool_result',
  'error',
  'status',
  'system',
] satisfies AgentTimelineEntry['kind'][]);

function isWorkerEntry(value: unknown, worker: string): value is AgentTimelineEntry {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  return (
    'subagentId' in value &&
    value.subagentId === worker &&
    'id' in value &&
    typeof value.id === 'string' &&
    'agentName' in value &&
    typeof value.agentName === 'string' &&
    'ts' in value &&
    typeof value.ts === 'string' &&
    'kind' in value &&
    typeof value.kind === 'string' &&
    kinds.has(value.kind) &&
    'content' in value &&
    typeof value.content === 'string' &&
    'iteration' in value &&
    Number.isInteger(value.iteration) &&
    (!('toolName' in value) || typeof value.toolName === 'string') &&
    (!('toolOk' in value) || typeof value.toolOk === 'boolean') &&
    (!('costUsd' in value) || Number.isFinite(value.costUsd))
  );
}

/** Read a bounded tail of one worker's own entries. Damaged records do not consume slots. */
export async function readAgentTranscript(
  directory: string,
  worker: string,
  maxEntries: number,
): Promise<AgentTimelineEntry[]> {
  if (!worker || worker === '.' || worker === '..' || /[/\\\0]/.test(worker)) return [];
  const input = createReadStream(join(directory, worker, 'transcript.jsonl'), { encoding: 'utf8' });
  const lines = createInterface({ input, crlfDelay: Number.POSITIVE_INFINITY });
  const entries: AgentTimelineEntry[] = [];
  try {
    for await (const line of lines) {
      if (!line.trim()) continue;
      let value: unknown;
      try {
        value = JSON.parse(line);
      } catch {
        // A crash can tear the last line without invalidating the rest of the journal.
        continue;
      }
      if (!isWorkerEntry(value, worker)) continue;
      entries.push(value);
      if (entries.length > maxEntries) entries.shift();
    }
  } catch (error) {
    // Missing, rotated or unreadable files affect only this worker. Retain any
    // complete entries already read and let the caller continue with its peers.
    if (!(error instanceof Error && 'code' in error)) throw error;
  } finally {
    lines.close();
    input.destroy();
  }
  return entries;
}
