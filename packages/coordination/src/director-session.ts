import { createReadStream } from 'node:fs';
import * as fsp from 'node:fs/promises';
import * as path from 'node:path';
import { createInterface } from 'node:readline';
import type { SessionStore, SessionWriter } from '@wrongstack/contracts/types/session';
import { DefaultSessionStore } from '@wrongstack/core/storage';
import { isUlid, safeParse, ulid } from '@wrongstack/core/utils';

export interface DirectorSubagentSessionSummary {
  lastAssistantText?: string | undefined;
  lastStopReason?: string | undefined;
  toolUsesObserved: number;
  events: number;
  path?: string | undefined;
}

/**
 * Per-subagent session factory.
 *
 * Director runs produce many parallel transcripts — one per spawned
 * subagent — and we want them all rooted under the same director-run
 * directory so a future `wstack replay <runId>` can rehydrate the whole
 * fleet from a single tree.
 *
 * The factory builds (or accepts) a `SessionStore` whose `dir` points at
 * `<sessionsRoot>/<directorRunId>/`, and returns a small `create()`
 * function that the orchestration layer calls per-spawn. Each call
 * yields a fresh `SessionWriter` whose JSONL file lives in that
 * directory, named by either the caller-supplied `subagentId` (preferred,
 * so the file name is human-readable) or a derived id.
 *
 * **Why a thin factory instead of plumbing options through every spawn
 * site?** Because the director is the only caller that needs this
 * isolation pattern, and shoving `sessionStore` options into
 * `SubagentConfig` would leak storage details into a config shape that
 * agents and the coordinator have no business knowing about.
 */
export interface DirectorSessionFactoryOptions {
  /**
   * Either a parent directory where `<directorRunId>/` will be created,
   * or a pre-built `SessionStore` whose `dir` already points at the
   * director run directory. Tests pass an in-memory store for isolation;
   * production code passes the path under `~/.wrongstack/sessions/`.
   */
  store?: SessionStore | undefined;
  sessionsRoot?: string | undefined;
  /**
   * Director run id — namespaces all subagent JSONLs under one folder.
   * Defaults to a timestamped id; supplied explicitly when resuming a
   * prior fleet manifest.
   */
  directorRunId?: string | undefined;
  /**
   * Session-level trace ID for correlating subagent storage events with
   * the parent session's trace in observability pipelines.
   */
  traceId?: string | undefined;
}

export interface DirectorSessionFactory {
  /** Absolute directory where this director run's transcripts live. */
  readonly dir: string;
  /** The director run id used to namespace the directory. */
  readonly directorRunId: string;
  /**
   * Create a fresh `SessionWriter` for the named subagent. Each
   * execution gets its own journal. Link the returned writer id to the
   * stable agent name rather than assuming they are interchangeable.
   */
  createSubagentSession(args: {
    subagentId: string;
    provider?: string | undefined;
    model?: string | undefined;
    title?: string | undefined;
  }): Promise<SessionWriter>;
}

/**
 * Build a `DirectorSessionFactory`. Pass either a pre-configured
 * `SessionStore` (tests) or a `sessionsRoot` path (production). When
 * neither is supplied the factory throws — there's no sane default for
 * "where do these JSONLs live".
 */
export function makeDirectorSessionFactory(
  opts: DirectorSessionFactoryOptions,
): DirectorSessionFactory {
  const runId = opts.directorRunId ?? `${new Date().toISOString().replace(/[:.]/g, '-')}-director`;
  const { traceId } = opts;

  let store: SessionStore;
  let dir: string;
  if (opts.store) {
    // The caller wired its own store — we trust them on where the
    // files land. We can't introspect a `SessionStore`'s directory
    // without a typed accessor, so we report the run id and let the
    // caller record the path separately if needed.
    store = opts.store;
    dir = opts.sessionsRoot ? path.join(opts.sessionsRoot, runId) : '(caller-managed)';
  } else if (opts.sessionsRoot) {
    dir = path.join(opts.sessionsRoot, runId);
    store = new DefaultSessionStore({ dir });
  } else {
    throw new Error('makeDirectorSessionFactory requires either `store` or `sessionsRoot`');
  }

  return {
    dir,
    directorRunId: runId,
    async createSubagentSession({ subagentId, provider, model, title }) {
      // Agent names are reusable. Never truncate an earlier probe, even across restarts.
      const writer = await store.create({
        id: subagentId + '--run-' + ulid(),
        title: title ?? subagentId,
        provider: provider ?? 'unknown',
        model: model ?? 'unknown',
      });
      // Propagate the root trace ID so subagent storage events are
      // correlatable with the parent session in observability pipelines.
      if (traceId !== undefined) {
        writer.traceId = traceId;
      }
      return writer;
    },
  };
}

export async function readDirectorSubagentSession(args: {
  sessionsRoot: string | undefined;
  directorRunId: string;
  subagentId: string;
  tail?: number | undefined;
}): Promise<DirectorSubagentSessionSummary | null> {
  if (!args.sessionsRoot) return null;
  const dir = path.join(args.sessionsRoot, args.directorRunId);
  let filePath: string;
  const targetLines: string[] = [];
  try {
    const prefix = args.subagentId + '--run-';
    const latest = (await fsp.readdir(dir))
      .filter(
        (name) =>
          name.startsWith(prefix) &&
          name.endsWith('.jsonl') &&
          isUlid(name.slice(prefix.length, -6)),
      )
      .sort()
      .at(-1);
    filePath = path.join(dir, latest ?? args.subagentId + '.jsonl');
    const lines = createInterface({ input: createReadStream(filePath), crlfDelay: Infinity });
    for await (const line of lines) {
      if (!line.trim()) continue;
      targetLines.push(line);
      if (args.tail && args.tail > 0 && targetLines.length > args.tail) targetLines.shift();
    }
  } catch {
    // An external ACP worker (Claude Code, …) runs no WrongStack session, so
    // it has no session file; the agent monitor still records its turn.
    return readMonitorTranscript(args);
  }
  const calls = new Set<string>();
  let lastAssistantText: string | undefined;
  let lastStopReason: string | undefined;
  let toolUses = 0;
  for (const line of targetLines) {
    const parsed = safeParse<{
      type?: string;
      text?: string;
      stopReason?: string;
      id?: string;
      content?: unknown;
      message?: { role?: string; content?: unknown };
    }>(line);
    if (!parsed.ok || !parsed.value) continue;
    const ev = parsed.value;
    if (ev.type === 'assistant' && typeof ev.text === 'string') {
      lastAssistantText = ev.text;
    } else if (ev.type === 'stop' && ev.stopReason) {
      lastStopReason = ev.stopReason;
    } else if (ev.type === 'tool_use' || ev.type === 'tool_call_start') {
      if (ev.id) calls.add(ev.id);
      else toolUses++;
    } else if (
      ev.type === 'llm_response' ||
      (ev.type === 'message_appended' && ev.message?.role === 'assistant')
    ) {
      if (typeof ev.stopReason === 'string') lastStopReason = ev.stopReason;
      const content = ev.type === 'llm_response' ? ev.content : ev.message?.content;
      if (typeof content === 'string') lastAssistantText = content;
      if (Array.isArray(content)) {
        const text: string[] = [];
        for (const block of content) {
          if (block?.type === 'text' && typeof block.text === 'string') text.push(block.text);
          if (block?.type === 'tool_use' && typeof block.id === 'string') calls.add(block.id);
        }
        if (text.length) lastAssistantText = text.join('');
      }
    }
  }
  return {
    lastAssistantText,
    lastStopReason,
    toolUsesObserved: toolUses + calls.size,
    events: targetLines.length,
    path: filePath,
  };
}

/**
 * Summary of the agent monitor's transcript (`<sessionsRoot>/transcripts/<id>/transcript.jsonl`,
 * entries `{ kind: 'text' | 'tool_use' | 'tool_result' | 'status' | …, content }`), or null.
 */
async function readMonitorTranscript(args: {
  sessionsRoot?: string | undefined;
  subagentId: string;
  tail?: number | undefined;
}): Promise<DirectorSubagentSessionSummary | null> {
  if (!args.sessionsRoot) return null;
  const filePath = path.join(args.sessionsRoot, 'transcripts', args.subagentId, 'transcript.jsonl');
  let raw: string;
  try {
    raw = await fsp.readFile(filePath, 'utf8');
  } catch {
    return null;
  }
  const lines = raw.split('\n').filter((l) => l.trim());
  const targetLines = args.tail ? lines.slice(-args.tail) : lines;
  let lastAssistantText: string | undefined;
  let toolUses = 0;
  for (const line of targetLines) {
    const parsed = safeParse<{ kind?: string | undefined; content?: string | undefined }>(line);
    if (!parsed.ok || !parsed.value) continue;
    const entry = parsed.value;
    if (entry.kind === 'text' && typeof entry.content === 'string')
      lastAssistantText = entry.content;
    else if (entry.kind === 'tool_use') toolUses++;
  }
  return {
    lastAssistantText,
    lastStopReason: undefined,
    toolUsesObserved: toolUses,
    events: targetLines.length,
    path: filePath,
  };
}
