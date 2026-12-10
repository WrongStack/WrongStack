import { promises as fsp } from 'node:fs';
import * as path from 'node:path';
import { CLIENT_LOOM_LIBRARY_MESSAGE_TYPES } from '@wrongstack/webui-protocol';
import type { WebSocket } from 'ws';
import { correlatedReply } from './correlated-reply.js';
import { chatPusherFor } from './loom-chat-push.js';
import { handleLoomChatRoute } from './loom-chat-routes.js';
import { loomCorrelation } from './loom-correlation.js';
import { isLoomRunId, type LoomVerb, loomHostFor } from './loom-host.js';
import { handleLoomLibraryRoute, LOOM_LIBRARY_REPLIES } from './loom-library-routes.js';
import type { LoomRouteContext } from './loom-route-context.js';
import { authorizeWebUIAction } from './privileged-actions.js';
import type { WSClientMessage } from './types.js';
import { errMessage, send } from './ws-utils.js';

export type { LoomRouteContext };

const REPLIES = [
  'loom.state',
  'loom.pipeline',
  'loom.run.snapshot',
  'loom.run.action',
  'loom.chat.state',
  'loom.error',
  ...LOOM_LIBRARY_REPLIES,
];
const LIBRARY_TYPES: ReadonlySet<string> = new Set(
  CLIENT_LOOM_LIBRARY_MESSAGE_TYPES.filter((t) => t !== 'loom.run.skip'),
);
/** Largest `skip` value, as JSON. */
const MAX_SKIP_VALUE = 64 * 1024;
/** A ref, a node id or a choice never starts with `-`, so it cannot pose as a flag. */
const WORD = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const CAPABILITY = /^[a-z][a-z0-9.-]{0,63}$/;

function record(payload: unknown): Record<string, unknown> {
  return payload && typeof payload === 'object' && !Array.isArray(payload)
    ? (payload as Record<string, unknown>)
    : {};
}

/** The CLI arguments of one run action, or a reason it is refused. */
function actionArgs(
  verb: LoomVerb,
  p: Record<string, unknown>,
): { runId: string; args: string[] } | string {
  if (verb === 'start') return 'start is handled separately';
  const runId = p['runId'];
  if (!isLoomRunId(runId)) return 'runId must be a Loom run id';
  switch (verb) {
    case 'resume':
      return { runId, args: ['resume', runId] };
    case 'cancel':
      return { runId, args: ['cancel', runId] };
    case 'pause':
      return { runId, args: ['pause', runId] };
    case 'retry': {
      const node = p['node'];
      if (node !== undefined && (typeof node !== 'string' || !WORD.test(node))) {
        return 'node must be a node id';
      }
      return { runId, args: ['retry', runId, ...(node ? ['--node', node] : []), '--by', 'webui'] };
    }
    case 'skip': {
      const node = p['node'];
      if (node !== undefined && (typeof node !== 'string' || !WORD.test(node))) {
        return 'node must be a node id';
      }
      const value = JSON.stringify(p['value'] ?? null);
      if (value.length > MAX_SKIP_VALUE) return 'The value is too large';
      return {
        runId,
        // One argument: a value starting with '-' (a negative number) must not read as a flag.
        args: [
          'skip',
          runId,
          ...(node ? ['--node', node] : []),
          `--value=${value}`,
          '--by',
          'webui',
        ],
      };
    }
    case 'approve': {
      const choice = p['choice'];
      if (typeof choice !== 'string' || !WORD.test(choice))
        return 'choice must be one of the options';
      return { runId, args: ['approve', runId, choice, '--by', 'webui'] };
    }
  }
}

async function authorize(ctx: LoomRouteContext, verb: LoomVerb, runId: string) {
  const stops = verb === 'cancel' || verb === 'pause';
  return authorizeWebUIAction(
    ctx.trustBoundary,
    {
      // Every other verb starts a `wstack loom` process that runs agents and checks.
      capability: stops ? 'process.terminate' : 'process.spawn',
      subject: { kind: 'resource', id: `loom-run:${runId}` },
      risk: stops ? 'elevated' : 'high',
      cwd: ctx.getProjectRoot(),
      metadata: { transport: 'websocket', loom: verb },
    },
    ctx.logger,
  );
}

async function start(
  ctx: LoomRouteContext,
  p: Record<string, unknown>,
): Promise<{ runId: string; args: string[]; inputsFile: string } | string> {
  const ref = p['ref'];
  if (typeof ref !== 'string' || !WORD.test(ref)) return 'ref must be a library ref';
  const inputs = record(p['inputs']);
  const allowRaw = p['allow'];
  const allow = Array.isArray(allowRaw) ? allowRaw : [];
  if (allow.some((c) => typeof c !== 'string' || !CAPABILITY.test(c))) {
    return 'allow must be capability ids';
  }
  const L = await import('@wrongstack/loom');
  const runId = L.RunStore.newRunId();
  const host = loomHostFor(ctx.getProjectRoot(), ctx.broadcast);
  const dir = path.join(host.driversDir(), 'inputs');
  await fsp.mkdir(dir, { recursive: true });
  const inputsFile = path.join(dir, `${runId}.json`);
  await fsp.writeFile(inputsFile, JSON.stringify(inputs), 'utf8');
  return {
    runId,
    inputsFile,
    args: [
      'run',
      ref,
      '--inputs-file',
      inputsFile,
      '--run-id',
      runId,
      '--trigger-detail',
      'webui',
      ...(allow.length ? ['--allow', allow.join(',')] : []),
    ],
  };
}

const VERBS: Record<string, LoomVerb> = {
  'loom.run.start': 'start',
  'loom.run.resume': 'resume',
  'loom.run.pause': 'pause',
  'loom.run.cancel': 'cancel',
  'loom.run.retry': 'retry',
  'loom.run.approve': 'approve',
  'loom.run.skip': 'skip',
};

export async function handleLoomRoute(
  socket: WebSocket,
  msg: WSClientMessage,
  ctx: LoomRouteContext,
): Promise<boolean> {
  if (!msg.type.startsWith('loom.')) return false;
  const ws = correlatedReply(socket, msg.payload, REPLIES).socket;
  const p = record(msg.payload);
  const correlation = loomCorrelation(p);
  const fail = (message: string) =>
    send(ws, { type: 'loom.error', payload: { request: msg.type, message, ...correlation } });
  let host: ReturnType<typeof loomHostFor>;
  try {
    const projectRoot = ctx.getProjectRoot();
    // One pusher per connection wiring: a chat's Loom state goes to its
    // conversation as its runs move, coalesced across journal bursts.
    const sendToConversation = ctx.sendToConversation;
    const pusher = sendToConversation ? chatPusherFor(sendToConversation) : undefined;
    host = loomHostFor(
      projectRoot,
      ctx.broadcast,
      pusher
        ? (runId, event) => {
            const immediate =
              event.type === 'approval.requested' ||
              event.type === 'run.finished' ||
              event.type === 'approval.resolved';
            void pusher.runChanged(runId, immediate).catch(() => undefined);
          }
        : undefined,
    );
  } catch (err) {
    fail(errMessage(err));
    return true;
  }
  host.watch();
  try {
    switch (msg.type) {
      case 'loom.state.get':
        send(ws, { type: 'loom.state', payload: { ...(await host.state()), ...correlation } });
        return true;
      case 'loom.pipeline.get': {
        const ref = p['ref'];
        if (typeof ref !== 'string' || !WORD.test(ref)) {
          fail('ref must be a library ref');
          return true;
        }
        send(ws, {
          type: 'loom.pipeline',
          payload: { ...(await host.pipeline(ref)), ...correlation },
        });
        return true;
      }
      case 'loom.run.get': {
        const runId = p['runId'];
        if (!isLoomRunId(runId)) {
          fail('runId must be a Loom run id');
          return true;
        }
        send(ws, {
          type: 'loom.run.snapshot',
          payload: { ...(await host.snapshot(runId)), ...correlation },
        });
        return true;
      }
      case 'loom.chat.list':
      case 'loom.chat.start':
      case 'loom.chat.approve':
        return await handleLoomChatRoute(ws, msg, ctx, host);
      default:
        break;
    }
    if (LIBRARY_TYPES.has(msg.type)) {
      return await handleLoomLibraryRoute(ws, msg.type, p, ctx, host);
    }
    const verb = VERBS[msg.type];
    if (!verb) {
      fail(`Unknown Loom request ${msg.type}`);
      return true;
    }
    const plan = verb === 'start' ? await start(ctx, p) : actionArgs(verb, p);
    if (typeof plan === 'string') {
      fail(plan);
      return true;
    }
    const authorization = await authorize(ctx, verb, plan.runId);
    if (!authorization.allowed) {
      send(ws, {
        type: 'loom.run.action',
        payload: {
          action: verb,
          runId: plan.runId,
          ok: false,
          message: `Denied: ${authorization.reason}`,
          ...correlation,
        },
      });
      return true;
    }
    const result = await host.launch(verb, plan.runId, plan.args);
    send(ws, {
      type: 'loom.run.action',
      payload: { action: verb, runId: plan.runId, ...result, ...correlation },
    });
  } catch (err) {
    fail(errMessage(err));
  }
  return true;
}
