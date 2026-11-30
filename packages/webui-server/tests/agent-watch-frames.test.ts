/**
 * Agent watches on the wire, driven through the real tools and delivery hub:
 * a timer or watch starting and ending re-sends the unstamped snapshot, each
 * runtime notice reaches only its own session, and a stop from a surface is
 * authorized, confined to the requesting session and told to the agent.
 */

import { leaderDeliveryHub } from '@wrongstack/coordination';
import { createCompatibilityTrustBoundary } from '@wrongstack/core/security';
import { processWatchTool, sessionWakeupTool } from '@wrongstack/tools';
import { parseAgentWatchNotice, parseAgentWatchSnapshot } from '@wrongstack/webui-protocol';
import { afterEach, describe, expect, it } from 'vitest';
import type { WebSocket } from 'ws';
import {
  handleAgentWatchList,
  handleAgentWatchStop,
  registerAgentWatchBroadcasts,
} from '../src/server/agent-watch-frames.js';
import { handleProcessRoute, type ProcessRouteHandlers } from '../src/server/process-routes.js';

interface Frame {
  type: string;
  payload: Record<string, unknown>;
}

let seq = 0;
const disposers: Array<() => void> = [];

function leader(): { ctx: never; sessionId: string } {
  const sessionId = `agent-watch-frames-${process.pid}-${++seq}`;
  return {
    ctx: { agentId: 'leader', session: { id: sessionId }, projectRoot: process.cwd() } as never,
    sessionId,
  };
}

function listen(): Frame[] {
  const sent: Frame[] = [];
  disposers.push(...registerAgentWatchBroadcasts({ broadcast: (msg) => sent.push(msg) }));
  return sent;
}

function mockWs(): WebSocket & { sent: Frame[] } {
  const sent: Frame[] = [];
  return {
    readyState: 1,
    sent,
    send(data: string) {
      sent.push(JSON.parse(data) as Frame);
    },
  } as never as WebSocket & { sent: Frame[] };
}

const signal = () => new AbortController().signal;
const allow = createCompatibilityTrustBoundary();
const denyHigh = createCompatibilityTrustBoundary({ denyHighRiskRemoteClient: true });

async function waitFor<T>(probe: () => T | undefined, timeoutMs = 20_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = probe();
    if (value !== undefined) return value;
    if (Date.now() > deadline) throw new Error('waitFor timed out');
    await new Promise((r) => setTimeout(r, 50));
  }
}

afterEach(() => {
  for (const dispose of disposers.splice(0)) dispose();
});

describe('agent watch frames', () => {
  it('re-sends the unstamped snapshot when a timer is set or cancelled', async () => {
    const sent = listen();
    const { ctx, sessionId } = leader();
    const made = await sessionWakeupTool.execute(
      { prompt: 'check the deploy', delay_s: 600, every_s: 300 },
      ctx,
      { signal: signal() },
    );
    const id = made.wakeup?.id as string;
    const snapshot = sent.filter((f) => f.type === 'agent_watch.snapshot').at(-1);
    expect(snapshot?.payload['sessionId']).toBeUndefined();
    const entry = parseAgentWatchSnapshot(snapshot?.payload).find((e) => e.id === id);
    expect(entry).toMatchObject({
      kind: 'timer',
      sessionId,
      label: 'check the deploy',
      everyS: 300,
      fires: 0,
    });
    expect(entry?.until).toBeGreaterThan(Date.now() + 590_000);

    await sessionWakeupTool.execute({ action: 'cancel', id }, ctx, { signal: signal() });
    const after = sent.filter((f) => f.type === 'agent_watch.snapshot').at(-1);
    expect(parseAgentWatchSnapshot(after?.payload).some((e) => e.id === id)).toBe(false);
  });

  it('shows a real watch, its output as a notice for its session, and its end', async () => {
    const sent = listen();
    const { ctx, sessionId } = leader();
    const out = await processWatchTool.execute(
      { command: 'echo READY-agent-watch', description: 'readiness', filter: 'READY' },
      ctx,
      { signal: signal() },
    );
    const id = out.watch?.id as string;
    const started = sent.filter((f) => f.type === 'agent_watch.snapshot').at(-1);
    expect(parseAgentWatchSnapshot(started?.payload).find((e) => e.id === id)).toMatchObject({
      kind: 'watch',
      sessionId,
      label: 'readiness',
      filter: 'READY',
    });

    const notices = await waitFor(() => {
      const all = sent
        .filter((f) => f.type === 'agent_watch.notice')
        .map((f) => parseAgentWatchNotice(f.payload))
        .filter((n) => n?.handle === id);
      return all.some((n) => /exited with code/.test(n?.title ?? '')) ? all : undefined;
    });
    expect(notices.every((n) => n?.sessionId === sessionId && n.source === 'watch')).toBe(true);
    expect(notices.map((n) => n?.body ?? '').join('\n')).toContain('READY-agent-watch');
    const ended = sent.filter((f) => f.type === 'agent_watch.snapshot').at(-1);
    expect(parseAgentWatchSnapshot(ended?.payload).some((e) => e.id === id)).toBe(false);
    leaderDeliveryHub.take(sessionId, { maxItems: 100 });
  }, 30_000);

  it('answers agent_watch.list through the process routes', async () => {
    const { ctx } = leader();
    const made = await sessionWakeupTool.execute({ prompt: 'later', delay_s: 600 }, ctx, {
      signal: signal(),
    });
    const ws = mockWs();
    const handlers = {
      agentWatchList: (socket: WebSocket) => handleAgentWatchList(socket),
    } as unknown as ProcessRouteHandlers;
    await expect(
      handleProcessRoute(ws, { type: 'agent_watch.list', payload: {} }, handlers),
    ).resolves.toBe(true);
    expect(ws.sent[0]?.type).toBe('agent_watch.snapshot');
    expect(parseAgentWatchSnapshot(ws.sent[0]?.payload).some((e) => e.id === made.wakeup?.id)).toBe(
      true,
    );
    await sessionWakeupTool.execute({ action: 'cancel', id: made.wakeup?.id }, ctx, {
      signal: signal(),
    });
  });

  it('cancels a timer only for its own session and tells the agent without waking it', async () => {
    const sent = listen();
    const { ctx, sessionId } = leader();
    const other = leader();
    const made = await sessionWakeupTool.execute({ prompt: 'ping me', delay_s: 600 }, ctx, {
      signal: signal(),
    });
    const id = made.wakeup?.id as string;

    const ws = mockWs();
    await handleAgentWatchStop(ws, { kind: 'timer', id, sessionId: other.sessionId }, allow);
    expect(ws.sent.at(-1)?.payload).toMatchObject({ success: false });

    await handleAgentWatchStop(ws, { kind: 'timer', id, sessionId }, allow);
    expect(ws.sent.at(-1)?.payload).toMatchObject({ success: true });
    const [delivery] = leaderDeliveryHub.take(sessionId, { maxItems: 10 });
    expect(delivery?.wake).toBe(false);
    const notice = sent
      .filter((f) => f.type === 'agent_watch.notice')
      .map((f) => parseAgentWatchNotice(f.payload))
      .find((n) => n?.handle === id);
    expect(notice).toMatchObject({ sessionId, source: 'timer' });
    expect(notice?.title).toMatch(/cancelled by the user/);
  });

  it('refuses a malformed stop and a watch stop the trust boundary denies', async () => {
    const ws = mockWs();
    await handleAgentWatchStop(ws, { kind: 'cron', id: 'x' }, allow);
    expect(ws.sent.at(-1)?.payload).toMatchObject({ success: false });
    await handleAgentWatchStop(ws, { kind: 'watch', id: 'pw-999999' }, denyHigh);
    expect(String(ws.sent.at(-1)?.payload['message'])).toMatch(/denied/);
    await handleAgentWatchStop(ws, { kind: 'watch', id: 'pw-999999' }, allow);
    expect(ws.sent.at(-1)?.payload).toMatchObject({ success: false });
  });
});
