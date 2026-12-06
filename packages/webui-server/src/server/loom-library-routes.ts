import { promises as fsp } from 'node:fs';
import type {
  LoomItemKind,
  LoomLibraryAction,
  LoomResultView,
  LoomWritableTier,
} from '@wrongstack/webui-protocol';
import type { WebSocket } from 'ws';
import type { LoomHost } from './loom-host.js';
import { type ListModels, LoomLibraryService } from './loom-library-host.js';
import type { LoomRouteContext } from './loom-route-context.js';
import { authorizeWebUIAction } from './privileged-actions.js';
import { send } from './ws-utils.js';

/**
 * Library frames of the `loom.*` family (see webui-protocol `loom-library.ts`).
 * Reads are answered in-process; every write is a `wstack loom` process.
 */

export const LOOM_LIBRARY_REPLIES = [
  'loom.item',
  'loom.history',
  'loom.validation',
  'loom.catalog',
  'loom.result',
  'loom.bundle',
  'loom.bundle.plan',
  'loom.trust',
  'loom.triggers',
];

/** An item id or `tier:id` ref; never starts with `-`, so it cannot pose as a flag. */
const ID = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const REF = /^((bundled|user|project):)?[a-z0-9][a-z0-9._-]{0,63}$/;
const HASH = /^[0-9a-f]{16}$/;
/** Largest item text or bundle a request may carry. */
const MAX_TEXT = 2 * 1024 * 1024;

const services = new WeakMap<LoomHost, LoomLibraryService>();

function serviceFor(host: LoomHost, listModels?: ListModels): LoomLibraryService {
  let service = services.get(host);
  if (!service) {
    service = new LoomLibraryService(host, listModels);
    services.set(host, service);
  }
  return service;
}

function kindOf(value: unknown): LoomItemKind | null {
  return value === 'pipeline' || value === 'profile' || value === 'prompt' ? value : null;
}

function tierOf(value: unknown): LoomWritableTier | null {
  return value === 'user' || value === 'project' ? value : null;
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.length <= MAX_TEXT ? value : null;
}

/** The last meaningful line of a CLI's output: its verdict. */
function verdict(output: string, fallback: string): string {
  const lines = output
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const loomLine = lines.filter((l) => l.startsWith('loom: ')).pop();
  return (loomLine ?? lines.pop() ?? fallback).replace(/^loom: /, '');
}

interface WritePlan {
  action: LoomLibraryAction;
  args: string[];
  /** Text written to a temp file the CLI reads with `--file` (or the bundle path). */
  file?: { name: string; text: string; flag: string | null } | undefined;
  terminate?: boolean | undefined;
  detached?: string | undefined;
}

function writePlan(type: string, p: Record<string, unknown>): WritePlan | string {
  const kind = kindOf(p['kind'] ?? 'pipeline');
  const tier = tierOf(p['tier'] ?? 'user');
  const id = p['id'];
  const ref = p['ref'];
  switch (type) {
    case 'loom.item.save': {
      const body = text(p['text']);
      const base = p['base'];
      if (!kind || !tier || typeof id !== 'string' || !ID.test(id) || body === null) {
        return 'save needs kind, tier, id and text';
      }
      if (base !== 'new' && (typeof base !== 'string' || !HASH.test(base))) {
        return 'save needs base: the hash of the version that was opened, or "new"';
      }
      return {
        action: 'save',
        args: ['save', id, '--kind', kind, '--tier', tier, '--base', base, '--json'],
        file: { name: `${id}.txt`, text: body, flag: '--file' },
      };
    }
    case 'loom.item.delete': {
      const expect = p['expect'];
      if (!kind || !tier || typeof id !== 'string' || !ID.test(id)) {
        return 'delete needs kind, tier and id';
      }
      if (typeof expect !== 'string' || !HASH.test(expect)) {
        return 'delete needs expect: the hash of the version that was shown';
      }
      return {
        action: 'delete',
        args: ['delete', id, '--kind', kind, '--tier', tier, '--expect', expect, '--yes'],
      };
    }
    case 'loom.item.duplicate': {
      const from = p['from'];
      if (!kind || !tier || typeof id !== 'string' || !ID.test(id)) {
        return 'duplicate needs kind, tier and a new id';
      }
      if (typeof from !== 'string' || !REF.test(from)) return 'duplicate needs from: a ref';
      return { action: 'duplicate', args: ['duplicate', from, id, '--kind', kind, '--tier', tier] };
    }
    case 'loom.item.restore': {
      const hash = p['hash'];
      if (!kind || !tier || typeof id !== 'string' || !ID.test(id)) {
        return 'restore needs kind, tier and id';
      }
      if (typeof hash !== 'string' || !HASH.test(hash)) return 'restore needs a revision hash';
      return { action: 'restore', args: ['restore', id, hash, '--kind', kind, '--tier', tier] };
    }
    case 'loom.bundle.import': {
      const json = text(p['json']);
      const expect = p['expect'];
      if (!tier || json === null) return 'import needs tier and the bundle json';
      if (typeof expect !== 'string' || !HASH.test(expect)) {
        return 'import needs expect: the hash of the bundle that was reviewed';
      }
      return {
        action: 'import',
        args: ['--tier', tier, '--expect', expect, '--yes'],
        file: { name: 'bundle.loom.json', text: json, flag: null },
      };
    }
    case 'loom.trust.approve': {
      const expect = p['expect'];
      if (typeof ref !== 'string' || !REF.test(ref)) return 'trust needs a pipeline ref';
      if (typeof expect !== 'string' || !HASH.test(expect)) {
        return 'trust needs expect: the hash of the review that was shown';
      }
      return { action: 'trust', args: ['trust', ref, '--expect', expect, '--yes'] };
    }
    case 'loom.trigger.arm':
    case 'loom.trigger.disarm': {
      const trigger = p['trigger'];
      if (typeof ref !== 'string' || !REF.test(ref)) return 'a pipeline ref is needed';
      if (trigger !== undefined && (typeof trigger !== 'number' || !Number.isInteger(trigger))) {
        return 'trigger is the index of a trigger';
      }
      const verb = type === 'loom.trigger.arm' ? 'arm' : 'disarm';
      return {
        action: verb,
        args: [verb, ref, ...(trigger !== undefined ? ['--trigger', String(trigger)] : [])],
      };
    }
    case 'loom.serve.start':
      return { action: 'serve.start', args: ['serve'], detached: 'serve' };
    case 'loom.serve.stop':
      return { action: 'serve.stop', args: ['serve', '--stop'], terminate: true };
    default:
      return `Unknown Loom request ${type}`;
  }
}

/** Answer a library request, or return false when `type` is not one. */
export async function handleLoomLibraryRoute(
  ws: WebSocket,
  type: string,
  p: Record<string, unknown>,
  ctx: LoomRouteContext,
  host: LoomHost,
): Promise<boolean> {
  const token = typeof p['token'] === 'string' ? p['token'].slice(0, 64) : undefined;
  const reply = (replyType: string, payload: object) =>
    send(ws, { type: replyType, payload: { ...payload, ...(token ? { token } : {}) } });
  const fail = (message: string) => reply('loom.error', { request: type, message });
  const service = serviceFor(host, ctx.listModels);

  switch (type) {
    case 'loom.item.get': {
      const kind = kindOf(p['kind'] ?? 'pipeline');
      const ref = p['ref'];
      if (!kind || typeof ref !== 'string' || !REF.test(ref)) fail('item.get needs kind and ref');
      else reply('loom.item', await service.item(kind, ref));
      return true;
    }
    case 'loom.item.history': {
      const kind = kindOf(p['kind'] ?? 'pipeline');
      const tier = tierOf(p['tier']);
      const id = p['id'];
      if (!kind || !tier || typeof id !== 'string' || !ID.test(id)) {
        fail('history needs kind, tier and id');
      } else reply('loom.history', await service.history(kind, tier, id));
      return true;
    }
    case 'loom.validate': {
      const kind = kindOf(p['kind'] ?? 'pipeline');
      const body = text(p['text']);
      if (!kind || body === null) fail('validate needs kind and text');
      else reply('loom.validation', await service.validate(kind, body));
      return true;
    }
    case 'loom.catalog.get':
      reply('loom.catalog', await service.catalog(p['refresh'] === true));
      return true;
    case 'loom.bundle.export': {
      const ref = p['ref'];
      if (typeof ref !== 'string' || !REF.test(ref)) fail('export needs a pipeline ref');
      else reply('loom.bundle', await service.exportBundle(ref));
      return true;
    }
    case 'loom.bundle.preview': {
      const tier = tierOf(p['tier'] ?? 'user');
      const json = text(p['json']);
      if (!tier || json === null) fail('preview needs tier and the bundle json');
      else reply('loom.bundle.plan', await service.previewBundle(json, tier));
      return true;
    }
    case 'loom.trust.review': {
      const ref = p['ref'];
      if (typeof ref !== 'string' || !REF.test(ref)) fail('trust review needs a pipeline ref');
      else reply('loom.trust', await service.trustReview(ref));
      return true;
    }
    case 'loom.triggers.get':
      reply('loom.triggers', await service.triggers());
      return true;
    default:
      break;
  }

  const plan = writePlan(type, p);
  if (typeof plan === 'string') {
    fail(plan);
    return true;
  }
  const result = (ok: boolean, message: string, extra: Partial<LoomResultView> = {}) =>
    reply('loom.result', { action: plan.action, ok, message, ...extra });
  const authorization = await authorizeWebUIAction(
    ctx.trustBoundary,
    {
      // Each write starts a `wstack loom` process; arming and serving lead to runs.
      capability: plan.terminate ? 'process.terminate' : 'process.spawn',
      subject: { kind: 'resource', id: `loom-library:${plan.action}` },
      risk: plan.terminate ? 'elevated' : 'high',
      cwd: ctx.getProjectRoot(),
      metadata: { transport: 'websocket', loom: plan.action },
    },
    ctx.logger,
  );
  if (!authorization.allowed) {
    result(false, `Denied: ${authorization.reason}`);
    return true;
  }
  if (plan.detached) {
    const started = await host.spawnDetached(plan.detached, plan.args);
    result(started.ok, started.message);
    reply('loom.triggers', await service.triggers());
    return true;
  }
  let file: string | undefined;
  try {
    let args = plan.args;
    if (plan.file) {
      file = await service.tempFile(plan.file.name, plan.file.text);
      args = plan.file.flag ? [...args, plan.file.flag, file] : ['import', file, ...args];
    }
    const { code, output } = await host.exec(args);
    if (code !== 0) {
      result(false, verdict(output, `wstack loom ${plan.action} exited ${code ?? 'abnormally'}`));
      return true;
    }
    let saved: Partial<LoomResultView> = {};
    if (plan.action === 'save') {
      try {
        const json = JSON.parse(output.split('\n').pop() ?? '{}') as {
          ref?: string;
          hash?: string;
        };
        saved = { ref: json.ref, hash: json.hash };
        result(true, `Saved ${json.ref ?? ''} (${json.hash ?? ''})`, saved);
        return true;
      } catch {
        saved = {};
      }
    }
    // import prints its plan first; its outcome is the lines from "Imported" on.
    const tail =
      plan.action === 'import' ? output.slice(Math.max(0, output.lastIndexOf('Imported '))) : '';
    result(true, tail ? tail.replace(/\s+/g, ' ').trim() : verdict(output, 'Done'), saved);
    if (plan.action === 'arm' || plan.action === 'disarm' || plan.action === 'serve.stop') {
      reply('loom.triggers', await service.triggers());
    }
  } finally {
    if (file) await fsp.rm(file, { force: true }).catch(() => undefined);
  }
  return true;
}
