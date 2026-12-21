import { randomUUID } from 'node:crypto';
import { createServer, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EventBus, type EventMap } from '@wrongstack/contracts/kernel';
import type { UserInputQuestion } from '@wrongstack/contracts/types';
import { createEventUserInputAwaiter } from '@wrongstack/core/agent';
import { describe, expect, it, vi } from 'vitest';
import {
  AgoraStateReporter,
  installHostStateReports,
  transportFor,
} from '../src/agora/host-report.js';

const sessionId = 'sess_A';
const db: UserInputQuestion = {
  id: 'db',
  kind: 'single_select',
  required: true,
  prompt: 'Which database?',
  options: [
    { id: 'pg', label: 'Postgres' },
    { id: 'lite', label: 'SQLite' },
  ],
};

async function node(peerVersion = 3) {
  const name = `agora-${randomUUID()}`;
  const path =
    process.platform === 'win32' ? `\\\\.\\pipe\\${name}` : join(tmpdir(), `${name}.sock`);
  const sockets = new Set<Socket>();
  const reports: {
    event: string;
    request?: { id: string; input?: unknown; diff?: string };
    socket: Socket;
  }[] = [];
  const results: { id: number; result: { status: string; reason?: string } }[] = [];
  const server = createServer((socket) => {
    sockets.add(socket);
    socket.on('error', () => socket.destroy());
    socket.on('close', () => sockets.delete(socket));
    let buffer = '';
    socket.setEncoding('utf8');
    socket.on('data', (chunk: string) => {
      buffer += chunk;
      while (buffer.includes('\n')) {
        const end = buffer.indexOf('\n');
        const rpc = JSON.parse(buffer.slice(0, end));
        buffer = buffer.slice(end + 1);
        if (rpc.method === 'agora/report_state') {
          reports.push({ ...rpc.params, socket });
          socket.write(
            `${JSON.stringify({ jsonrpc: '2.0', id: rpc.id, result: { accepted: true } })}\n`,
          );
        } else results.push(rpc);
      }
    });
  });
  await new Promise<void>((resolve, reject) => server.once('error', reject).listen(path, resolve));
  const host = { source: 'env' as const, socket: path, token: randomUUID(), peerVersion };
  const events = new EventBus();
  const transport = transportFor(host);
  if (!transport) throw new Error('expected transport');
  const reporter = new AgoraStateReporter(transport, { sleep: async () => {} });
  const clock = { time: Date.now(), session: sessionId };
  const state = installHostStateReports({
    events,
    sessionId: () => clock.session,
    now: () => clock.time,
    answerHost: host,
    reporter,
  });
  let seq = 0;
  const report = async (event: string, index = 0) =>
    vi.waitFor(
      () => {
        const r = reports.filter((r) => r.event === event)[index];
        if (!r) throw new Error(`waiting for ${event}`);
        return r;
      },
      { timeout: 2500, interval: 10 },
    );
  const answer = async (r: (typeof reports)[number], fields: Record<string, unknown>) => {
    const id = ++seq;
    const line = JSON.stringify({
      jsonrpc: '2.0',
      id,
      method: 'agora/answer',
      params: { id: r.request?.id, ...fields },
    });
    r.socket.write(line.slice(0, 12));
    r.socket.write(`${line.slice(12)}\n`);
    return vi.waitFor(
      () => {
        const reply = results.find((v) => v.id === id);
        if (!reply) throw new Error('missing RPC reply');
        return reply.result;
      },
      { timeout: 2500, interval: 10 },
    );
  };
  const close = async () => {
    await state.close();
    for (const socket of sockets) socket.destroy();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  };
  const ask = (questions: UserInputQuestion[], signal = new AbortController().signal) =>
    createEventUserInputAwaiter(events)(
      {
        id: `clarify_${randomUUID()}`,
        title: 'Migration',
        tabs: [{ id: 't', label: 'Setup', questions }],
      },
      { sessionId, signal },
    );
  return { events, report, answer, ask, close, reports, clock };
}

function approve(events: EventBus, extra: Partial<EventMap['tool.confirm_needed']> = {}) {
  const resolve = vi.fn<EventMap['tool.confirm_needed']['resolve']>((decision) => {
    events.emit('tool.confirm_resolved', {
      sessionId,
      toolUseId: 'u',
      decision,
      toolName: 'bash',
      source: 'user',
    });
  });
  const denyWithNote = vi.fn((_note: string) => resolve('no'));
  events.emit('tool.confirm_needed', {
    sessionId,
    toolUseId: 'u',
    tool: {
      name: 'bash',
      description: 'Run a shell command',
      mutating: true,
      inputSchema: { type: 'object' },
      permission: 'confirm',
      execute: async () => '',
    },
    input: { command: 'cargo test' },
    deadlineAt: Date.now() + 120000,
    suggestedPattern: 'test',
    resolve,
    denyWithNote,
    ...extra,
  });
  return { resolve, denyWithNote };
}

describe('v3 reverse requests over the report socket', () => {
  it('refuses bad scopes and irrelevant fields, binds IDs and accepts a denial note exactly once', async ({
    onTestFinished,
  }) => {
    const h = await node();
    onTestFinished(h.close);
    const { resolve, denyWithNote } = approve(h.events);
    const r = await h.report('approval_request');
    expect(r.request).toMatchObject({
      kind: 'approval',
      tool: 'bash',
      input: { command: 'cargo test' },
      scopes: ['once'],
      allow_note: true,
    });
    expect(await h.answer(r, { decision: 'allow', id: 'other' })).toEqual({ status: 'stale' });
    for (const fields of [{ scope: 'always' }, { scope: 'session' }, { note: 'oops' }])
      expect(await h.answer(r, { decision: 'allow', ...fields })).toMatchObject({
        status: 'refused',
        reason: expect.any(String),
      });
    expect(resolve).not.toHaveBeenCalled();
    expect(await h.answer(r, { decision: 'deny', note: 'use --release' })).toEqual({
      status: 'accepted',
    });
    expect(denyWithNote).toHaveBeenCalledWith('use --release');
    expect(await h.answer(r, { decision: 'allow' })).toEqual({ status: 'stale' });
    expect(resolve).toHaveBeenCalledTimes(1);
    expect(await h.report('approval_resolved')).toMatchObject({
      id: r.request?.id,
      decision: 'deny',
      by: 'agora',
    });
  });
  it('leaves the terminal live, rejects crossed answers on the old connection, and never accepts a different card there', async ({
    onTestFinished,
  }) => {
    const h = await node();
    onTestFinished(h.close);
    const { resolve } = approve(h.events);
    const old = await h.report('approval_request');
    resolve('yes');
    expect(await h.report('approval_resolved')).toMatchObject({
      id: old.request?.id,
      decision: 'allow',
      by: 'terminal',
    });
    const session = vi.fn(() => second.resolve('yes'));
    const second = approve(h.events, { allowForSession: session });
    const next = await h.report('approval_request', 1);
    expect(next.request?.id).not.toBe(old.request?.id);
    expect(await h.answer(old, { decision: 'allow', id: next.request?.id })).toEqual({
      status: 'stale',
    });
    expect(await h.answer(next, { decision: 'allow', scope: 'session' })).toEqual({
      status: 'accepted',
    });
    expect(session).toHaveBeenCalledTimes(1);
  });
  it('validates a complete multi-question form atomically against the actual Core awaiter', async ({
    onTestFinished,
  }) => {
    const h = await node();
    onTestFinished(h.close);
    const pending = h.ask([
      { ...db, kind: 'multi_select' },
      { kind: 'text', prompt: 'Version?', id: 'version', required: true },
    ]);
    const r = await h.report('input_request');
    expect(r.request).toMatchObject({
      questions: [
        { id: 'db', multiple: true, allow_free_text: false },
        { id: 'version', allow_free_text: true },
      ],
    });
    const row = { id: 'db', decision: 'choose', options: ['pg', 'lite'] };
    const text = { id: 'version', decision: 'answer', text: '16' };
    for (const answers of [
      [row],
      [row, row],
      [{ ...row, options: ['invalid'] }, text],
      [{ ...row, options: ['pg', 'pg'] }, text],
    ])
      expect(await h.answer(r, { decision: 'answer', answers })).toMatchObject({
        status: 'refused',
      });
    expect(await h.answer(r, { decision: 'answer', answers: [text, row] })).toEqual({
      status: 'accepted',
    });
    expect(await pending).toMatchObject({
      status: 'submitted',
      answers: [
        { questionId: 'db', selectedOptionIds: ['pg', 'lite'] },
        { questionId: 'version', text: '16' },
      ],
    });
    expect(await h.report('input_resolved')).toMatchObject({
      by: 'agora',
      id: r.request?.id,
      decision: 'answer',
    });
  });
  it('invalidates hidden approvals and keeps the terminal functional after disconnect', async ({
    onTestFinished,
  }) => {
    const h = await node();
    onTestFinished(h.close);
    const { resolve } = approve(h.events);
    const old = await h.report('approval_request');
    const pending = h.ask([db]);
    const r = await h.report('input_request');
    expect(r.request).toMatchObject({
      kind: 'choice',
      question: db.prompt,
      options: db.options,
      allow_free_text: false,
    });
    expect(await h.answer(old, { decision: 'allow' })).toEqual({ status: 'stale' });
    expect(await h.answer(r, { decision: 'answer', text: 'pg' })).toMatchObject({
      status: 'refused',
    });
    expect(await h.answer(r, { decision: 'choose', option: 'pg' })).toEqual({ status: 'accepted' });
    expect(await pending).toMatchObject({ answers: [{ selectedOptionIds: ['pg'] }] });
    const next = await h.report('approval_request', 1);
    expect(next.request?.id).not.toBe(old.request?.id);
    next.socket.destroy();
    resolve('no');
    expect(await h.report('approval_resolved', 1)).toMatchObject({
      by: 'terminal',
      decision: 'deny',
    });
  });
  it('reports aborts without inventing a human answer', async ({ onTestFinished }) => {
    const h = await node();
    onTestFinished(h.close);
    const controller = new AbortController();
    const pending = h.ask([db], controller.signal);
    const r = await h.report('input_request');
    controller.abort();
    expect(await pending).toMatchObject({ status: 'cancelled' });
    expect(await h.answer(r, { decision: 'choose', option: 'pg' })).toEqual({ status: 'stale' });
    expect(await h.report('input_resolved')).toMatchObject({ by: 'system', decision: 'cancelled' });
  });
  it('bounds Unicode previews, never approves partial input and withholds sensitive fields', async ({
    onTestFinished,
  }) => {
    const h = await node();
    onTestFinished(h.close);
    const { resolve } = approve(h.events, {
      tool: {
        name: 'patch',
        description: 'Patch',
        permission: 'confirm',
        mutating: true,
        inputSchema: { type: 'object' },
        execute: async () => '',
      },
      input: { patch: '--- file\n' + '🌏'.repeat(20000) },
    });
    const r = await h.report('approval_request');
    expect(r.request).toMatchObject({ truncated: true, scopes: [] });
    expect(Buffer.byteLength(JSON.stringify(r.request?.input))).toBeLessThanOrEqual(16384);
    expect(Buffer.byteLength(r.request?.diff ?? '')).toBeLessThanOrEqual(65536);
    expect(r.request?.diff).not.toContain('�');
    expect(await h.answer(r, { decision: 'allow' })).toMatchObject({ status: 'refused' });
    resolve('no');
    approve(h.events, { input: { password: randomUUID() } });
    expect((await h.report('approval_request', 1)).request).toBeUndefined();
  });
  it('only accepts unchanged live prompts for the current session before the deadline', async ({
    onTestFinished,
  }) => {
    const h = await node();
    onTestFinished(h.close);
    const input = { command: 'cargo test' };
    const { resolve } = approve(h.events, { input, deadlineAt: h.clock.time + 100 });
    const r = await h.report('approval_request');
    input.command = 'cargo build';
    expect(await h.answer(r, { decision: 'allow' })).toEqual({ status: 'stale' });
    input.command = 'cargo test';
    h.clock.time += 100;
    expect(await h.answer(r, { decision: 'allow' })).toEqual({ status: 'stale' });
    expect(resolve).not.toHaveBeenCalled();
    resolve('no');
    const second = approve(h.events);
    const live = await h.report('approval_request', 1);
    h.clock.session = 'sess_B';
    h.events.emit('session.started', { id: 'sess_B', sessionId: 'sess_B' });
    expect(await h.answer(live, { decision: 'allow' })).toEqual({ status: 'stale' });
    expect(second.resolve).not.toHaveBeenCalled();
    expect(await h.report('approval_resolved', 1)).toMatchObject({
      session_id: sessionId,
      by: 'system',
      decision: 'cancelled',
    });
  });
  it('will not accept notifications without a reply ID', async ({ onTestFinished }) => {
    const h = await node();
    onTestFinished(h.close);
    const { resolve } = approve(h.events);
    const r = await h.report('approval_request');
    r.socket.write(
      JSON.stringify({
        jsonrpc: '2.0',
        method: 'agora/answer',
        params: { id: r.request?.id, decision: 'allow' },
      }) + '\n',
    );
    await vi.waitFor(() => expect(r.socket.destroyed).toBe(true));
    expect(resolve).not.toHaveBeenCalled();
    resolve('no');
  });
  it('uses the same first-response-wins resolver for terminal and typed answers', async ({
    onTestFinished,
  }) => {
    const h = await node();
    onTestFinished(h.close);
    const dialogs: EventMap['user.input_requested'][] = [];
    h.events.on('user.input_requested', (e) => {
      dialogs.push(e);
    });
    const question: UserInputQuestion = {
      id: 'version',
      kind: 'text',
      prompt: 'Which version?',
      required: true,
    };
    const first = h.ask([question]);
    const r = await h.report('input_request');
    const local = dialogs[0];
    if (!local) throw new Error('missing terminal prompt');
    const response = {
      requestId: local.request.id,
      status: 'submitted' as const,
      answers: [
        { questionId: 'version', selectedOptionIds: [], text: '17', usedRecommendation: false },
      ],
    };
    local.resolve(response);
    expect(await first).toEqual(response);
    expect(await h.answer(r, { decision: 'answer', text: '16' })).toEqual({ status: 'stale' });
    const second = h.ask([question]);
    const next = await h.report('input_request', 1);
    expect(await h.answer(next, { decision: 'answer', text: '16' })).toEqual({
      status: 'accepted',
    });
    dialogs[1]?.resolve(response);
    expect(await second).toMatchObject({ answers: [{ text: '16' }] });
    expect(await h.report('input_resolved')).toMatchObject({ by: 'terminal' });
    expect(await h.report('input_resolved', 1)).toMatchObject({ by: 'agora' });
  });
  it.each([1, 2])('keeps protocol %i reports word-only', async (version) => {
    const h = await node(version);
    try {
      approve(h.events).resolve('yes');
      expect((await h.report('approval_request')).request).toBeUndefined();
      expect(await h.report('approval_resolved')).not.toHaveProperty('by');
    } finally {
      await h.close();
    }
  });
  it('carries answer cards from protocol 3 upward, not only at exactly 3', async () => {
    // Agora gates on the `answers` feature word; a later version keeps them.
    const h = await node(4);
    try {
      approve(h.events);
      expect((await h.report('approval_request')).request).toMatchObject({ kind: 'approval' });
    } finally {
      await h.close();
    }
  });
});
