import * as fsp from 'node:fs/promises';
import type { SecretScrubber } from '@wrongstack/contracts/types/secret-scrubber';
import type { SessionSummary } from '@wrongstack/contracts/types/session';
import { isOwnerEvent } from './replay.js';
import { iterateSessionEvents } from './summary-builder.js';
import type { SessionFileRef } from './types.js';

export async function readSessionSummaryHeader(
  ref: SessionFileRef,
  secretScrubber: SecretScrubber,
): Promise<SessionSummary | null> {
  let mtime = new Date(0).toISOString();
  try {
    const stat = await fsp.stat(ref.filePath);
    if (!stat.isFile()) return damagedSummary(ref.id, stat.mtime.toISOString());
    mtime = stat.mtime.toISOString();
  } catch {
    return null;
  }

  try {
    for await (const event of iterateSessionEvents(ref.filePath, secretScrubber)) {
      if (!isOwnerEvent(event)) continue;
      if (event.type === 'session_start' || event.type === 'session_resumed') {
        return {
          id: ref.id,
          title: '(empty session)',
          startedAt: event.ts,
          model: event.model ?? 'unknown',
          provider: event.provider ?? 'unknown',
          tokenTotal: 0,
        };
      }
    }
    return emptySessionSummary(ref.id, mtime);
  } catch {
    return damagedSummary(ref.id, mtime);
  }
}

function emptySessionSummary(id: string, mtime: string): SessionSummary {
  return {
    id,
    title: '(empty session)',
    startedAt: new Date(0).toISOString(),
    lastActivityAt: mtime,
    model: 'unknown',
    provider: 'unknown',
    tokenTotal: 0,
  };
}

function damagedSummary(id: string, startedAt: string): SessionSummary {
  return {
    id,
    title: '(damaged)',
    startedAt,
    model: 'unknown',
    provider: 'unknown',
    tokenTotal: 0,
  };
}
