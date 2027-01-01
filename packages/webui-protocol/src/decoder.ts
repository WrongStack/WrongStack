import { isRegisteredMessageType } from './registry.js';
import type {
  CanonicalClientMessage,
  CanonicalServerMessage,
  ProtocolDecodeIssue,
  ProtocolDecodeResult,
  ProtocolDirection,
  ProtocolEnvelope,
} from './types.js';

interface InspectionLimits {
  forbiddenKeys: ReadonlySet<string>;
  maxDepth: number;
}

/**
 * Client frames are untrusted requests. Server frames carry user data such as
 * tool input and output, where `constructor` and `prototype` are ordinary own
 * keys; refusing one would drop the whole frame and its message never shows.
 */
const LIMITS: Record<ProtocolDirection, InspectionLimits> = {
  client: { forbiddenKeys: new Set(['__proto__', 'constructor', 'prototype']), maxDepth: 32 },
  server: { forbiddenKeys: new Set(['__proto__']), maxDepth: 256 },
};

/**
 * The first unsafe spot in `value`, as an issue whose `path` is relative to
 * `value` (callers prefix their own segment). Paths are assembled only on the
 * way out of a failure: every server frame passes through here, and a replay
 * payload has tens of thousands of keys that would each build a path string
 * nobody reads.
 */
type PathedIssue = ProtocolDecodeIssue & { path: string };

function inspectValue(
  value: unknown,
  depth: number,
  limits: InspectionLimits,
  inStack = new WeakSet<object>(),
  deepestVerified = new WeakMap<object, number>(),
): PathedIssue | null {
  if (depth > limits.maxDepth) {
    return { code: 'too_deep', message: 'Protocol payload exceeds the nesting limit', path: '' };
  }
  if (value === null || typeof value !== 'object') return null;
  if (inStack.has(value)) return null;
  const prevDepth = deepestVerified.get(value);
  if (prevDepth !== undefined && depth <= prevDepth) return null;
  inStack.add(value);
  try {
    for (const key of Object.keys(value)) {
      if (limits.forbiddenKeys.has(key)) {
        return { code: 'unsafe_key', message: `Unsafe protocol key: ${key}`, path: `.${key}` };
      }
      const issue = inspectValue(
        (value as Record<string, unknown>)[key],
        depth + 1,
        limits,
        inStack,
        deepestVerified,
      );
      if (issue) return { ...issue, path: `.${key}${issue.path}` };
    }
    deepestVerified.set(value, depth);
    return null;
  } finally {
    inStack.delete(value);
  }
}

export function decodeProtocolMessage(
  input: unknown,
  direction: 'client',
): ProtocolDecodeResult<CanonicalClientMessage>;
export function decodeProtocolMessage(
  input: unknown,
  direction: 'server',
): ProtocolDecodeResult<CanonicalServerMessage>;
export function decodeProtocolMessage(
  input: unknown,
  direction: ProtocolDirection,
): ProtocolDecodeResult<ProtocolEnvelope> {
  try {
    if (input === null || typeof input !== 'object' || Array.isArray(input)) {
      return {
        ok: false,
        issue: { code: 'invalid_envelope', message: 'Protocol message must be an object' },
      };
    }

    const envelope = input as Record<string, unknown>;
    if (typeof envelope['type'] !== 'string' || envelope['type'].length === 0) {
      return {
        ok: false,
        issue: {
          code: 'invalid_type',
          message: 'Protocol message type must be a non-empty string',
        },
      };
    }
    if (!isRegisteredMessageType(envelope['type'], direction)) {
      return {
        ok: false,
        issue: {
          code: 'unknown_type',
          message: `Unknown ${direction} message: ${envelope['type']}`,
        },
      };
    }
    if (direction === 'server' && !Object.hasOwn(envelope, 'payload')) {
      return {
        ok: false,
        issue: { code: 'invalid_envelope', message: 'Server protocol messages require a payload' },
      };
    }

    const issue = inspectValue(envelope, 0, LIMITS[direction]);
    if (issue) return { ok: false, issue: { ...issue, path: `$${issue.path}` } };
    return { ok: true, message: input as ProtocolEnvelope };
  } catch {
    return {
      ok: false,
      issue: { code: 'invalid_envelope', message: 'Protocol message contains unreadable values' },
    };
  }
}

export function decodeProtocolFrame(
  frame: string,
  direction: 'client',
): ProtocolDecodeResult<CanonicalClientMessage>;
export function decodeProtocolFrame(
  frame: string,
  direction: 'server',
): ProtocolDecodeResult<CanonicalServerMessage>;
export function decodeProtocolFrame(
  frame: string,
  direction: ProtocolDirection,
): ProtocolDecodeResult<ProtocolEnvelope> {
  try {
    return decodeProtocolMessage(JSON.parse(frame), direction as 'client');
  } catch {
    return {
      ok: false,
      issue: { code: 'invalid_envelope', message: 'Protocol frame is not valid JSON' },
    };
  }
}
