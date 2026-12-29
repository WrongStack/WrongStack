import { mkdtemp, rm } from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { EventBus } from '@wrongstack/contracts/kernel/events';
import { afterEach, describe, expect, it } from 'vitest';
import {
  ChronicleJournal,
  createChronicleContext,
  wireProviderStreamsToChronicle,
} from '../src/index.js';

const dirs: string[] = [];
afterEach(async () =>
  Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true }))),
);

describe('provider stream aggregation', () => {
  it('separates the leader from an agent named __leader__', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'chronicle-stream-'));
    dirs.push(dir);
    const journal = new ChronicleJournal({ filePath: path.join(dir, 'events.jsonl') });
    const events = new EventBus();
    const context = createChronicleContext({ installationId: 'i', machineId: 'm' }, 'trace');
    const off = wireProviderStreamsToChronicle({ events, journal, context });
    const leader = {
      sessionId: 's',
      logicalRequestId: 'r',
      attemptId: 'a',
      attempt: 0,
      providerId: 'openai',
      model: 'm',
      streaming: true,
      messageCount: 1,
      toolCount: 0,
      startedAt: new Date().toISOString(),
    };
    const agentId = '__leader__';
    const worker = { ...leader, agentId, attemptId: 'b', logicalRequestId: 'w' };
    try {
      events.emit('provider.attempt.started', leader);
      events.emit('provider.attempt.started', worker);
      events.emit('provider.text_delta', { sessionId: 's', ctx: {} as never, text: 'a' });
      events.emit('provider.text_delta', { sessionId: 's', ctx: { agentId } as never, text: 'bb' });
      for (const start of [leader, worker]) {
        events.emit('provider.attempt.completed', {
          ...start,
          endedAt: new Date().toISOString(),
          durationMs: 1,
          stopReason: 'end_turn',
          usage: { input: 1, output: 2 },
        });
      }
      await journal.flush();
      expect(await journal.readAll()).toMatchObject([
        { correlation: { attemptId: 'a' }, outcome: 'success', attributes: { textBytes: 1 } },
        { correlation: { attemptId: 'b' }, outcome: 'success', attributes: { textBytes: 2 } },
      ]);
    } finally {
      off();
    }
  });

  it('keeps accumulated deltas when the active attempt start is delivered twice', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'chronicle-stream-'));
    dirs.push(dir);
    const journal = new ChronicleJournal({ filePath: path.join(dir, 'events.jsonl') });
    const events = new EventBus();
    const context = createChronicleContext({ installationId: 'i', machineId: 'm' }, 'trace');
    const off = wireProviderStreamsToChronicle({ events, journal, context });
    const start = {
      sessionId: 's',
      logicalRequestId: 'r',
      attemptId: 'a',
      attempt: 0,
      providerId: 'openai',
      model: 'm',
      streaming: true,
      messageCount: 1,
      toolCount: 1,
      startedAt: new Date().toISOString(),
    };
    try {
      for (const text of ['abc', 'def']) {
        events.emit('provider.attempt.started', start);
        events.emit('provider.text_delta', { sessionId: 's', ctx: {} as never, text });
      }
      events.emit('provider.attempt.completed', {
        ...start,
        endedAt: new Date().toISOString(),
        durationMs: 1,
        stopReason: 'end_turn',
        usage: { input: 1, output: 2 },
      });
      await journal.flush();
      expect(await journal.readAll()).toMatchObject([
        { outcome: 'success', attributes: { textChunks: 2, textBytes: 6 } },
      ]);
    } finally {
      off();
    }
  });

  it('reduces high-frequency deltas to bounded timing, volume and hash metrics', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'chronicle-stream-'));
    dirs.push(dir);
    const journal = new ChronicleJournal({ filePath: path.join(dir, 'events.jsonl') });
    const events = new EventBus();
    const context = createChronicleContext({ installationId: 'i', machineId: 'm' }, 'trace');
    const off = wireProviderStreamsToChronicle({ events, journal, context });
    events.emit('provider.attempt.started', {
      sessionId: 's',
      logicalRequestId: 'r',
      attemptId: 'a',
      attempt: 0,
      providerId: 'openai',
      model: 'm',
      streaming: true,
      messageCount: 1,
      toolCount: 1,
      startedAt: new Date().toISOString(),
    });
    events.emit('provider.thinking_delta', {
      sessionId: 's',
      ctx: {} as never,
      text: 'private thought',
    });
    events.emit('provider.text_delta', {
      sessionId: 's',
      ctx: {} as never,
      text: 'private answer',
    });
    events.emit('provider.text_delta', { sessionId: 's', ctx: {} as never, text: ' more' });
    events.emit('provider.attempt.completed', {
      sessionId: 's',
      logicalRequestId: 'r',
      attemptId: 'a',
      attempt: 0,
      providerId: 'openai',
      model: 'm',
      startedAt: new Date().toISOString(),
      endedAt: new Date().toISOString(),
      durationMs: 1,
      stopReason: 'end_turn',
      usage: { input: 1, output: 2 },
    });
    const recorded = await journal.readAll();
    off();
    expect(recorded).toHaveLength(1);
    expect(recorded[0]).toMatchObject({
      eventType: 'provider.stream.summarized',
      attributes: { textChunks: 2, thinkingChunks: 1 },
    });
    expect(JSON.stringify(recorded)).not.toContain('private');
  });
});
