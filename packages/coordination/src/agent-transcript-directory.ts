import * as path from 'node:path';
import type { SessionAgentRecord } from '@wrongstack/core/storage';

/** Resolve a linked worker's monitor directory without treating a reused name as identity.
 * A journal is under <fleet>/subagents/<runId>/<execution>.jsonl. Both the
 * fleet and its run id may be date-sharded. Never search unrelated projects.
 */
export function agentTranscriptDirectory(
  current: string,
  bootId: string | undefined,
  worker: SessionAgentRecord | undefined,
): string | undefined {
  if (!worker?.transcriptPath) return current;
  const file = worker.transcriptPath;
  if (
    typeof file !== 'string' ||
    path.basename(file) !== `${worker.agentSessionId ?? worker.agentId}.jsonl`
  )
    return undefined;
  const parent = path.dirname(path.dirname(file));
  const root = /^\d{4}-\d{2}-\d{2}$/.test(path.basename(parent)) ? path.dirname(parent) : parent;
  if (path.basename(root) !== 'subagents') return undefined;
  const directory = path.join(root, 'transcripts');
  if (path.relative(current, directory) === '') return current;
  if (!bootId) return undefined;
  const bootFleet = path.dirname(path.dirname(current));
  const sessions = bootId.includes('/')
    ? path.dirname(path.dirname(bootFleet))
    : path.dirname(bootFleet);
  const relative = path.relative(sessions, path.dirname(root));
  if (
    !/^(?:\d{4}-\d{2}-\d{2}[/\\])?[^/\\]+$/.test(relative) ||
    relative === '..' ||
    path.isAbsolute(relative)
  )
    return undefined;
  return directory;
}
