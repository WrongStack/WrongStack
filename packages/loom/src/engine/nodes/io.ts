import { existsSync } from 'node:fs';
import * as path from 'node:path';
import { LoomError } from '../../errors.js';
import { renderDeep, renderTemplate, renderText } from '../../expr/template.js';
import type { HttpNodeDef, NotifyNodeDef, WaitNodeDef } from '../../types.js';
import type { NodeContext, NodeOutcome } from './context.js';

const DEFAULT_HTTP_TIMEOUT_MS = 30_000;

/** setTimeout clamps a delay above this (~24.8 days) to 1 ms. */
const MAX_TIMER_MS = 2_147_483_647;

async function sleep(ms: number, signal: AbortSignal): Promise<void> {
  let left = ms;
  do {
    const step = Math.min(left, MAX_TIMER_MS);
    await sleepOnce(step, signal);
    left -= step;
  } while (left > 0);
}

function sleepOnce(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new LoomError('cancelled', 'Cancelled'));
      return;
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(new LoomError('cancelled', 'Cancelled'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

export async function runWaitNode(ctx: NodeContext): Promise<NodeOutcome> {
  const node = ctx.node as WaitNodeDef;
  const started = Date.now();
  if (node.ms !== undefined) {
    const ms = Number(typeof node.ms === 'string' ? renderTemplate(node.ms, ctx.scope) : node.ms);
    if (!Number.isFinite(ms) || ms < 0)
      throw new LoomError('validation', `wait '${ctx.id}': ms resolved to ${ms}`);
    await sleep(ms, ctx.signal);
  }
  if (node.untilFile !== undefined) {
    const file = path.resolve(ctx.meta.projectRoot, renderText(node.untilFile, ctx.scope));
    const deadline = node.timeoutMs === undefined ? undefined : Date.now() + node.timeoutMs;
    while (!existsSync(file)) {
      if (deadline !== undefined && Date.now() >= deadline) {
        return {
          ok: false,
          output: { file, waitedMs: Date.now() - started },
          error: { kind: 'timeout', message: `${file} did not appear within ${node.timeoutMs} ms` },
        };
      }
      await sleep(1_000, ctx.signal);
    }
  }
  return { ok: true, output: { waitedMs: Date.now() - started } };
}

export async function runNotifyNode(ctx: NodeContext): Promise<NodeOutcome> {
  const node = ctx.node as NotifyNodeDef;
  const channel = node.channel ?? 'run';
  const text = renderText(node.text, ctx.scope);
  if (!ctx.ports.notifier)
    throw new LoomError('unsupported', 'This host cannot deliver notify nodes');
  await ctx.ports.notifier.notify(channel, text, { runId: ctx.meta.runId, node: ctx.id });
  return { ok: true, output: { channel, text } };
}

function hostAllowed(hostname: string, allowHosts: readonly string[]): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  return allowHosts.some((pattern) => {
    const p = pattern.toLowerCase().trim();
    if (p.startsWith('*.')) return host.endsWith(p.slice(1)) && host.length > p.length - 1;
    return host === p;
  });
}

export async function runHttpNode(ctx: NodeContext): Promise<NodeOutcome> {
  const node = ctx.node as HttpNodeDef;
  if (!ctx.ports.http) throw new LoomError('unsupported', 'This host cannot run http nodes');
  const url = new URL(renderText(node.url, ctx.scope));
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new LoomError('validation', `http '${ctx.id}': only http and https URLs are allowed`);
  }
  if (!hostAllowed(url.hostname, node.allowHosts)) {
    throw new LoomError('validation', `http '${ctx.id}': ${url.hostname} is not in allowHosts`);
  }
  if (url.username || url.password) {
    throw new LoomError(
      'validation',
      `http '${ctx.id}': credentials in the URL are not allowed; use headers`,
    );
  }
  const headers = renderDeep(node.headers ?? {}, ctx.scope) as Record<string, unknown>;
  const rendered = node.body === undefined ? undefined : renderDeep(node.body, ctx.scope);
  const body =
    rendered === undefined
      ? undefined
      : typeof rendered === 'string'
        ? rendered
        : JSON.stringify(rendered);
  const sendHeaders: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) sendHeaders[key] = String(value);
  if (
    body !== undefined &&
    typeof rendered !== 'string' &&
    !Object.keys(sendHeaders).some((k) => k.toLowerCase() === 'content-type')
  ) {
    sendHeaders['content-type'] = 'application/json';
  }
  const started = Date.now();
  const res = await ctx.ports.http.request({
    url: url.toString(),
    method: (node.method ?? 'GET').toUpperCase(),
    headers: sendHeaders,
    ...(body !== undefined ? { body } : {}),
    timeoutMs: node.timeoutMs ?? DEFAULT_HTTP_TIMEOUT_MS,
    allowPrivate: node.allowPrivate === true,
    signal: ctx.signal,
  });
  let json: unknown = null;
  if ((res.headers['content-type'] ?? '').includes('json') && !res.truncated) {
    try {
      json = JSON.parse(res.body);
    } catch {
      json = null;
    }
  }
  const output = {
    status: res.status,
    headers: res.headers,
    body: res.body,
    json,
    truncated: res.truncated,
  };
  const usage = { elapsedMs: Date.now() - started };
  if (res.status >= 200 && res.status < 300) return { ok: true, output, usage };
  return {
    ok: false,
    output,
    usage,
    error: { kind: 'http', message: `HTTP ${res.status} from ${url.hostname}` },
  };
}
