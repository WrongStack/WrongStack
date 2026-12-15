import { promises as fsp } from 'node:fs';
import * as path from 'node:path';
import { atomicWrite, resolveWstackPaths, withFileLock } from '@wrongstack/core/utils';

/**
 * Durable record of the Loom runs a browser chat started, one JSON file per
 * project (`<projectState>/loom/chat.json`). Chat routes re-read it per
 * request, so runs survive a reconnect and a server restart. Lock writes across
 * processes: more than one desktop conversation can share this project store.
 */

/** Browser request IDs cannot contain a slash. Keep agent attribution server-owned. */
export const AGENT_REQUEST_PREFIX = 'agent/';

export interface LoomChatRunRecord {
  runId: string;
  ref: string;
  /** The chat start that produced this run; duplicate ids dedupe to it. */
  requestId: string;
  sessionId: string;
  createdAt: string;
  /** Optional source task for an agent launch. Attribution only, never a permission. */
  workRef?: string | undefined;
  /** Root package manifest at launch, for matching a check without storing its script. */
  checkManifestHash?: string | undefined;
  /** Set when the `wstack loom run` process could not be launched. */
  startError?: string | undefined;
}

export interface LoomChatFile {
  sessions: Record<string, LoomChatRunRecord[]>;
}

/** The chat record file of one project, beside its Loom run state. */
export function chatFileFor(projectRoot: string): string {
  return path.join(resolveWstackPaths({ projectRoot }).projectDir, 'loom', 'chat.json');
}

export async function readChatFile(file: string): Promise<LoomChatFile> {
  try {
    const parsed = JSON.parse(await fsp.readFile(file, 'utf8')) as Partial<LoomChatFile>;
    return {
      sessions:
        parsed.sessions && typeof parsed.sessions === 'object' && !Array.isArray(parsed.sessions)
          ? parsed.sessions
          : {},
    };
  } catch {
    // No file yet, or a torn write: the chat starts empty rather than failing.
    return { sessions: {} };
  }
}

export async function writeChatFile(file: string, content: LoomChatFile): Promise<void> {
  await atomicWrite(file, `${JSON.stringify(content, null, 2)}\n`, { mode: 0o600 });
}

/** Serialize mutations across all hosts serving the same project. */
export async function withChatLock<T>(file: string, action: () => Promise<T>): Promise<T> {
  await fsp.mkdir(path.dirname(file), { recursive: true });
  return withFileLock(file, action);
}
