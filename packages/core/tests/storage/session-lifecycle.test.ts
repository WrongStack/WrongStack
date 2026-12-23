import { createHash } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { SessionEvent } from '../../src/index.js';
import { DefaultSessionStore } from '../../src/index.js';

/**
 * End-to-end session lifecycle: the full chain a real run exercises —
 * create → conversation events → session_end → close → resume → more
 * events → session_end → close — verified at every layer (JSONL content,
 * replayed messages, metadata, summary sidecar, index, recovery posture).
 *
 * This is the integration net under the unit tests: if any single link
 * (writer buffering, shard dirs, resume markers, sidecar placement,
 * index dedup) regresses, this test fails even when the unit around the
 * regressed link still passes.
 */
describe('session lifecycle end-to-end (JSONL chain)', () => {
  let tmp: string;
  let store: DefaultSessionStore;

  beforeEach(async () => {
    tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'wstack-sess-e2e-'));
    store = new DefaultSessionStore({ dir: tmp });
  });
  afterEach(async () => {
    await fs.rm(tmp, { recursive: true, force: true });
  });

  it('flushSync drains the buffered events for hard-exit paths', async () => {
    const writer = await store.create({ id: '', model: 'm', provider: 'p' });
    // A non-critical event stays in the in-memory buffer (only user_input /
    // llm_response force an immediate flush). Simulate a process.exit right
    // after an abort: no async flush can complete, only flushSync runs.
    await writer.append({
      type: 'tool_result',
      ts: ts(1),
      id: 'tu-1',
      content: 'about to die',
      isError: false,
    });
    writer.flushSync?.();

    const [shard, base] = writer.id.split('/') as [string, string];
    const lines = await readJsonl(path.join(tmp, shard, `${base}.jsonl`));
    expect(lines.some((l) => l['type'] === 'tool_result')).toBe(true);
    await writer.close();
  });

  it('create → events → end → close → resume → events → end → close', async () => {
    // ── Run 1: create with a date-sharded id (the production default) ──
    const writer1 = await store.create({ id: '', model: 'model-x', provider: 'prov-y' });
    const id = writer1.id;
    const originalStartedAt = writer1.startedAt;
    expect(id).toMatch(/^\d{4}-\d{2}-\d{2}\//); // date shard prefix
    expect(id).toMatch(/^\d{4}-\d{2}-\d{2}\/sess_[0-9A-HJKMNP-TV-Z]{26}$/);
    expect(id).not.toContain('model-x');
    expect(id).not.toContain('prov-y');

    await writer1.append({ type: 'user_input', ts: ts(1), content: 'first question' });
    await writer1.append({
      type: 'llm_response',
      ts: ts(2),
      content: [{ type: 'tool_use', id: 'tu-1', name: 'read', input: { path: 'a.ts' } }],
      stopReason: 'tool_use',
      usage: { input: 10, output: 5 },
    });
    // Open tool_use must be visible as pending until its result arrives.
    expect(writer1.pendingToolUses).toEqual(['tu-1']);
    await writer1.append({
      type: 'tool_result',
      ts: ts(3),
      id: 'tu-1',
      content: 'file contents',
      isError: false,
    });
    expect(writer1.pendingToolUses).toEqual([]);
    await writer1.append({
      type: 'llm_response',
      ts: ts(4),
      content: [{ type: 'text', text: 'answer one' }],
      stopReason: 'end_turn',
      usage: { input: 20, output: 8 },
    });
    await writer1.append({ type: 'session_end', ts: ts(5), usage: { input: 30, output: 13 } });
    await writer1.close();

    // ── Disk state after run 1 ──
    const shardDir = path.join(tmp, id.split('/')[0]!);
    const base = id.split('/')[1]!;
    const jsonlPath = path.join(shardDir, `${base}.jsonl`);
    const sidecarPath = path.join(shardDir, `${base}.summary.json`);

    const lines1 = await readJsonl(jsonlPath);
    expect(lines1[0]!['type']).toBe('session_start');
    expect(lines1.at(-1)!['type']).toBe('session_end');

    const sidecar1 = JSON.parse(await fs.readFile(sidecarPath, 'utf8'));
    expect(sidecar1.id).toBe(id);
    expect(sidecar1.title).toContain('first question');
    expect(sidecar1.tokenTotal).toBe(43); // usage from llm_response events: 15 + 28
    expect(sidecar1.outcome).toBe('completed');

    // Index lists the closed session exactly once.
    const list1 = await store.list();
    expect(list1.filter((s) => s.id === id)).toHaveLength(1);

    // ── Run 2: resume the same session through a unique leaf prefix ──
    const leafPrefix = base.slice(0, -4);
    const resumeRequestedAt = Date.now();
    const { writer: writer2, data } = await store.resume(leafPrefix);
    expect(writer2.id).toBe(id);
    expect(writer2.startedAt).toBe(originalStartedAt);
    expect(data.messages).toHaveLength(4); // user, assistant(tool_use), user(tool_result), assistant
    expect(data.usage).toMatchObject({ input: 30, output: 13 });
    expect(data.metadata.endedAt).toBe(ts(5));

    await writer2.append({ type: 'user_input', ts: ts(6), content: 'second question' });
    await writer2.append({
      type: 'llm_response',
      ts: ts(7),
      content: [{ type: 'text', text: 'answer two' }],
      stopReason: 'end_turn',
      usage: { input: 40, output: 9 },
    });
    await writer2.append({ type: 'session_end', ts: ts(8), usage: { input: 70, output: 22 } });
    await writer2.close();

    // ── Disk state after run 2 ──
    const lines2 = await readJsonl(jsonlPath);
    // Original record intact, resume marker present, strictly appended.
    expect(lines2[0]!['type']).toBe('session_start');
    expect(lines2.length).toBeGreaterThan(lines1.length);
    expect(lines2.slice(0, lines1.length).map((l) => l['type'])).toEqual(
      lines1.map((l) => l['type']),
    );
    const resumeEvent = lines2.find((l) => l['type'] === 'session_resumed');
    expect(resumeEvent?.['id']).toBe(id);
    expect(Date.parse(String(resumeEvent?.['ts']))).toBeGreaterThanOrEqual(
      resumeRequestedAt - 1_000,
    );
    expect(resumeEvent?.['ts']).not.toBe(originalStartedAt);
    expect(lines2.at(-1)!['type']).toBe('session_end');

    // Sidecar refreshed IN THE SHARD DIR (not orphaned at the root).
    const sidecar2 = JSON.parse(await fs.readFile(sidecarPath, 'utf8'));
    expect(sidecar2).toMatchObject({
      id,
      outcome: 'completed',
      tokenTotal: 92,
      messageCount: 5,
      lastUserMessage: 'second question',
    });
    expect(sidecar2.lastActivityAt).toBe(sidecar2.endedAt);
    await expect(fs.access(path.join(tmp, `${base}.summary.json`))).rejects.toThrow();
    await expect(fs.access(path.join(shardDir, `${leafPrefix}.summary.json`))).rejects.toThrow();

    // ── Full reload: both runs replay as one conversation ──
    const reloaded = await store.load(id);
    expect(reloaded.messages).toHaveLength(6);
    expect(reloaded.usage).toMatchObject({ input: 70, output: 22 });
    // endedAt is the LAST session_end (run 2), not run 1's.
    expect(reloaded.metadata.endedAt).toBe(ts(8));
    // No damage: every tool_use has a matching result.
    const replayedJson = JSON.stringify(reloaded.messages);
    expect(replayedJson).toContain('tu-1');

    // Index still lists the session exactly once after the resume cycle.
    const list2 = await store.list();
    expect(list2.filter((s) => s.id === id)).toHaveLength(1);

    // The shard-level manifest is built on first cold list and contains the final summary.
    await fs.unlink(path.join(tmp, '_index.jsonl')).catch(() => undefined);
    const coldStore = new DefaultSessionStore({ dir: tmp });
    await coldStore.list();
    const shardManifestPath = path.join(shardDir, '_manifest.json');
    const shardManifest = JSON.parse(await fs.readFile(shardManifestPath, 'utf8')) as {
      summaries: Array<{ id: string; tokenTotal: number }>;
    };
    const shardEntry = shardManifest.summaries.find((summary) => summary.id === id);
    expect(shardEntry?.tokenTotal).toBe(92);
  });

  it('a crash (no session_end, dangling in-flight) is visible to recovery after the same chain', async () => {
    const writer = await store.create({ id: '', model: 'm', provider: 'p' });
    const id = writer.id;
    await writer.append({ type: 'user_input', ts: ts(1), content: 'doomed question' });
    await writer.writeInFlightMarker('iteration 0 / provider call');
    // Simulate SIGKILL: flush what the loop already flushed, but never
    // append session_end or close cleanly. (flush() is what the agent loop
    // calls after user_input — the marker and input are on disk.)
    await writer.flush();

    const { SessionRecovery } = await import('../../src/storage/session-recovery.js');
    const recovery = new SessionRecovery(tmp);
    const stale = await recovery.detectStale(id);
    expect(stale).not.toBeNull();
    expect(stale!.context).toBe('iteration 0 / provider call');

    // The directory-wide scan must also surface the sharded session —
    // a root-only listing misses every modern (date-sharded) crash.
    const resumable = await recovery.listResumable();
    expect(resumable.some((s) => s.sessionId === id)).toBe(true);

    // And the resumed view still replays the surviving user turn.
    const data = await store.load(id);
    expect(data.messages).toHaveLength(1);
    expect(data.metadata.endedAt).toBeUndefined();

    // Release the simulated dead writer's FileHandle only after the assertions.
    await writer.close();
  });

  it('surfaces an interrupted-tool notice on resume when a tool_use had no result', async () => {
    const writer = await store.create({ id: '', model: 'm', provider: 'p' });
    const id = writer.id;
    await writer.append({ type: 'user_input', ts: ts(1), content: 'do a thing' });
    await writer.append({
      type: 'llm_response',
      ts: ts(2),
      content: [
        { type: 'text', text: 'working on it' },
        { type: 'tool_use', id: 'tu-live', name: 'bash', input: { command: 'sleep 999' } },
      ],
      stopReason: 'tool_use',
      usage: { input: 1, output: 1 },
    });
    // No tool_result — the run was interrupted mid-tool.
    await writer.close();

    // load() reports the pending count; adjacency repair strips the orphan.
    const data = await store.load(id);
    expect(data.pendingToolUseCount).toBe(1);

    // resume() injects an informational (never re-executed) system notice.
    const resumed = await store.resume(id);
    const hasNotice = resumed.data.messages.some(
      (m) =>
        m.role === 'system' &&
        typeof m.content === 'string' &&
        m.content.includes('[SESSION RESUME INTERRUPTED WORK]'),
    );
    expect(hasNotice).toBe(true);
    await resumed.writer.close();
  });

  it('does not inject an interrupted-tool notice for a cleanly finished session', async () => {
    const writer = await store.create({ id: '', model: 'm', provider: 'p' });
    const id = writer.id;
    await writer.append({ type: 'user_input', ts: ts(1), content: 'ping' });
    await writer.append({
      type: 'llm_response',
      ts: ts(2),
      content: [{ type: 'text', text: 'pong' }],
      stopReason: 'end_turn',
      usage: { input: 1, output: 1 },
    });
    await writer.append({ type: 'session_end', ts: ts(3), usage: { input: 1, output: 1 } });
    await writer.close();

    const data = await store.load(id);
    expect(data.pendingToolUseCount).toBeUndefined();
    const resumed = await store.resume(id);
    const hasNotice = resumed.data.messages.some(
      (m) =>
        typeof m.content === 'string' && m.content.includes('[SESSION RESUME INTERRUPTED WORK]'),
    );
    expect(hasNotice).toBe(false);
    await resumed.writer.close();
  });

  it('does not stack file-validation notices across repeated resumes', async () => {
    // Callers hand the resumed messages to `replaceMessages`, which journals
    // them as a snapshot — so a notice written on one resume comes back as
    // ordinary conversation on the next, while the still-stale file produces a
    // fresh one on top. Each resume used to leave another copy, all but the
    // last describing a check that had already been superseded.
    const projectRoot = path.join(tmp, 'project');
    const sessionsDir = path.join(tmp, 'sessions');
    await fs.mkdir(projectRoot, { recursive: true });
    await fs.mkdir(sessionsDir, { recursive: true });
    const tracked = path.join(projectRoot, 'a.ts');
    await fs.writeFile(tracked, 'v1', 'utf8');
    const staleHash = createHash('sha256').update('v1', 'utf8').digest('hex');

    const validating = new DefaultSessionStore({ dir: sessionsDir, projectRoot });
    const writer = await validating.create({ id: '', model: 'm', provider: 'p' });
    const id = writer.id;
    await writer.append({ type: 'user_input', ts: ts(1), content: 'read the file' });
    await writer.append({
      type: 'file_observation',
      ts: ts(2),
      path: tracked,
      hash: staleHash,
      mtimeMs: 1,
      source: 'user',
    });
    await writer.close();
    // The file moved on underneath the recorded observation.
    await fs.writeFile(tracked, 'v2', 'utf8');

    const noticeCount = (messages: readonly { role: string; content: unknown }[]): number =>
      messages.filter(
        (m) =>
          m.role === 'system' &&
          typeof m.content === 'string' &&
          m.content.startsWith('[SESSION RESUME FILE VALIDATION]'),
      ).length;

    const first = await validating.resume(id);
    expect(noticeCount(first.data.messages)).toBe(1);
    // What the caller's `replaceMessages` does: re-anchor the journal with the
    // notice included, which is how it survives into the next load.
    await first.writer.append({
      type: 'messages_replaced',
      ts: ts(3),
      version: 1,
      messages: [...first.data.messages],
    });
    await first.writer.close();

    const second = await validating.resume(id);
    expect(noticeCount(second.data.messages)).toBe(1);
    await second.writer.close();
  });
});

function ts(n: number): string {
  return new Date(Date.UTC(2026, 5, 11, 10, 0, n)).toISOString();
}

async function readJsonl(fp: string): Promise<Array<Record<string, unknown>>> {
  const raw = await fs.readFile(fp, 'utf8');
  return raw
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l) as Record<string, unknown>);
}

// Type-level sanity: the events appended above are valid SessionEvents.
const _typecheck: SessionEvent = { type: 'user_input', ts: '', content: '' };
void _typecheck;
