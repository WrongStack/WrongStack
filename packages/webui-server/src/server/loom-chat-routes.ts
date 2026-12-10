import { promises as fsp } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { sessionScopedPath } from '@wrongstack/core/utils';
import { chatScope } from '@wrongstack/loom';
import type { LoomChatState } from '@wrongstack/webui-protocol';
import type { WebSocket } from 'ws';
import {
  chatFileFor,
  type LoomChatRunRecord,
  readChatFile,
  withChatLock,
  writeChatFile,
} from './loom-chat-store.js';
import { chatStateFor } from './loom-chat-view.js';
import { loomCorrelation } from './loom-correlation.js';
import { isLoomRunId, type LoomHost } from './loom-host.js';
import type { LoomRouteContext } from './loom-route-context.js';
import { authorizeWebUIAction } from './privileged-actions.js';
import type { WSClientMessage } from './types.js';
import { send } from './ws-utils.js';
import { isRecord } from './ws-validation-common.js';

/**
 * The `loom.chat.*` half of the Loom family: a browser conversation starts and
 * answers runs bound to one session. Runs themselves stay in the project's
 * normal Loom run store, driven by `wstack loom` like any other run; this file
 * only owns the per-session binding (`loom-chat-store.ts`), the start dedupe
 * and the chat view (`loom.chat.state`).
 *
 * Auth is the connection's own: every frame here already passed the WS
 * handshake, and every mutation goes through the same trust boundary as
 * `loom.run.*`. The payload `token` is the UI's correlation token (echoed in
 * the reply), never a credential — the daemon token is not passed in
 * payloads. Chat adds no grants of its own.
 */

/** A ref or a request id never starts with `-`, so it cannot pose as a flag. */
const WORD = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
/** Most runs a chat keeps; the newest survive the cut. */
const MAX_RUNS_PER_SESSION = 50;
/** Largest `inputs` value, as JSON (same cap as loom-routes' skip values). */
const MAX_INPUTS_BYTES = 64 * 1024;

/**
 * A conversation id must pass the same rules the session sidecars enforce
 * (`sessionScopedPath`): date-sharded `2026-12-10/<id>` is a legitimate
 * separator, `..`, `\`, `:` and empty segments are not. Pure resolution
 * against a neutral directory — no filesystem access.
 */
function validSessionId(sessionId: unknown): sessionId is string {
  if (typeof sessionId !== 'string' || sessionId.trim().length === 0 || sessionId.length > 200) {
    return false;
  }
  try {
    sessionScopedPath(os.tmpdir(), sessionId, '.chat-check');
    return true;
  } catch {
    return false;
  }
}

/** A choice may contain spaces (`ship it`); it just must not read as a flag. */
function validChoice(choice: unknown): choice is string {
  return (
    typeof choice === 'string' &&
    choice.trim().length > 0 &&
    choice.length <= 128 &&
    !choice.startsWith('-') &&
    !/[\x00-\x1f]/.test(choice)
  );
}

export async function handleLoomChatRoute(
  ws: WebSocket,
  msg: WSClientMessage,
  ctx: LoomRouteContext,
  host: LoomHost,
): Promise<boolean> {
  if (
    msg.type !== 'loom.chat.list' &&
    msg.type !== 'loom.chat.start' &&
    msg.type !== 'loom.chat.approve'
  ) {
    return false;
  }
  const p = isRecord(msg.payload) ? msg.payload : {};
  const token = p['token'];
  const correlation = loomCorrelation(p);
  const fail = (message: string) =>
    send(ws, { type: 'loom.error', payload: { request: msg.type, message, ...correlation } });
  if (typeof token !== 'string' || token.length === 0 || token.length > 200) {
    fail('token is required to correlate the reply');
    return true;
  }
  const sessionId = p['sessionId'];
  if (!validSessionId(sessionId)) {
    fail('sessionId must be a conversation id');
    return true;
  }
  // The claimed conversation must be the one this connection is on: naming
  // another live conversation must not reach its runs or approvals.
  const own = ctx.currentSessionId?.();
  if (own !== undefined && own !== sessionId) {
    fail(`sessionId must be this connection's conversation ('${own}')`);
    return true;
  }
  if (typeof ctx.hasConversation !== 'function' || !ctx.hasConversation(sessionId)) {
    fail(`No conversation '${sessionId}' on this server`);
    return true;
  }
  const file = chatFileFor(ctx.getProjectRoot());
  switch (msg.type) {
    case 'loom.chat.list': {
      send(ws, {
        type: 'loom.chat.state',
        payload: await chatStateFor(host, sessionId, token, file),
      });
      return true;
    }
    case 'loom.chat.start': {
      const ref = p['ref'];
      if (typeof ref !== 'string' || !WORD.test(ref)) {
        fail('ref must be a library ref');
        return true;
      }
      const requestId = p['requestId'];
      if (typeof requestId !== 'string' || !WORD.test(requestId)) {
        fail('requestId must be a request id');
        return true;
      }
      const inputs = isRecord(p['inputs']) ? p['inputs'] : {};
      const serializedInputs = JSON.stringify(inputs);
      if (serializedInputs.length > MAX_INPUTS_BYTES) {
        fail('inputs are too large');
        return true;
      }
      const state = await withChatLock(file, () =>
        startChatRun(ctx, host, file, sessionId, token, requestId, ref, serializedInputs),
      );
      send(ws, { type: 'loom.chat.state', payload: state });
      return true;
    }
    case 'loom.chat.approve': {
      const runId = p['runId'];
      if (!isLoomRunId(runId)) {
        fail('runId must be a Loom run id');
        return true;
      }
      const approvalSeq = p['approvalSeq'];
      if (typeof approvalSeq !== 'number' || !Number.isInteger(approvalSeq) || approvalSeq <= 0) {
        fail('approvalSeq must be the seq of the approval being answered');
        return true;
      }
      const choice = p['choice'];
      if (!validChoice(choice)) {
        fail('choice must be one of the options');
        return true;
      }
      if (!(await readChatFile(file)).sessions[sessionId]?.some((r) => r.runId === runId)) {
        fail(`Run ${runId} is not part of this chat`);
        return true;
      }
      const authorization = await authorizeWebUIAction(
        ctx.trustBoundary,
        {
          capability: 'process.spawn',
          subject: { kind: 'resource', id: `loom-run:${runId}` },
          risk: 'high',
          cwd: ctx.getProjectRoot(),
          metadata: { transport: 'websocket', loom: 'chat-approve' },
        },
        ctx.logger,
      );
      if (!authorization.allowed) {
        fail(`Denied: ${authorization.reason}`);
        return true;
      }
      // The CLI re-checks the seq under the run's lease; a stale answer never
      // reaches the waiting request and exits refused (2), which the launch
      // watcher reports as loom.error. A launch that never happened is an
      // error here — the ack must not imply the decision was taken.
      const launched = await host.launch('approve', runId, [
        'approve',
        runId,
        choice,
        '--by',
        'webui-chat',
        '--approval-seq',
        String(approvalSeq),
      ]);
      if (!launched.ok) {
        fail(launched.message);
        return true;
      }
      send(ws, {
        type: 'loom.chat.state',
        payload: await chatStateFor(host, sessionId, token, file),
      });
      return true;
    }
  }
}

/** Reserve, authorize, then start (or dedupe to the already-started) chat run. */
async function startChatRun(
  ctx: LoomRouteContext,
  host: LoomHost,
  file: string,
  sessionId: string,
  token: string,
  requestId: string,
  ref: string,
  serializedInputs: string,
): Promise<LoomChatState> {
  const content = await readChatFile(file);
  const records = content.sessions[sessionId] ?? [];
  // A retried start (reconnect, double click) dedupes to the first run.
  if (records.some((r) => r.requestId === requestId)) {
    return chatStateFor(host, sessionId, token, file);
  }
  const L = await import('@wrongstack/loom');
  const runId = L.RunStore.newRunId();
  // The reservation is durable before anything can fail, so a crash between
  // here and the spawn leaves the run in the chat instead of losing it.
  const record: LoomChatRunRecord = {
    runId,
    ref,
    requestId,
    sessionId,
    createdAt: new Date().toISOString(),
  };
  content.sessions[sessionId] = [...records, record].slice(-MAX_RUNS_PER_SESSION);
  await writeChatFile(file, content);
  const authorization = await authorizeWebUIAction(
    ctx.trustBoundary,
    {
      // Starts a `wstack loom run` process that runs agents and checks.
      capability: 'process.spawn',
      subject: { kind: 'resource', id: `loom-run:${runId}` },
      risk: 'high',
      cwd: ctx.getProjectRoot(),
      metadata: { transport: 'websocket', loom: 'chat-start' },
    },
    ctx.logger,
  );
  if (!authorization.allowed) {
    record.startError = `Denied: ${authorization.reason}`;
    await writeChatFile(file, content);
    return chatStateFor(host, sessionId, token, file);
  }
  const dir = path.join(host.driversDir(), 'inputs');
  await fsp.mkdir(dir, { recursive: true });
  const inputsFile = path.join(dir, `${runId}.json`);
  await fsp.writeFile(inputsFile, serializedInputs, 'utf8');
  // No --allow: a chat start never adds capability grants.
  const launched = await host.launch('start', runId, [
    'run',
    ref,
    '--inputs-file',
    inputsFile,
    '--run-id',
    runId,
    '--trigger-detail',
    // The same conversation stamp the terminal's /loom run uses, so one
    // scope reads both surfaces' runs.
    chatScope(sessionId),
  ]);
  if (!launched.ok) {
    record.startError = launched.message;
    await writeChatFile(file, content);
  }
  return chatStateFor(host, sessionId, token, file);
}
