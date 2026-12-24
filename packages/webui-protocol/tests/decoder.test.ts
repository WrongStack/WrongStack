/**
 * Regression tests for `decodeProtocolMessage` and `decodeProtocolFrame`.
 *
 * The decoder is the wire-format gate between every @wrongstack/webui-server
 * frame and the canonical message types in this package. If it silently
 * accepts an unknown type, drift between the two servers (standalone webui
 * and CLI --webui) hides until a client crashes. Pin the contract here.
 */

import { describe, expect, it } from 'vitest';
import { decodeProtocolFrame, decodeProtocolMessage, SERVER_MESSAGE_TYPES } from '../src/index.js';

describe('decodeProtocolMessage', () => {
  it('rejects non-object envelopes', () => {
    const result = decodeProtocolMessage('not-an-object', 'server');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issue.code).toBe('invalid_envelope');
  });

  it('rejects null', () => {
    const result = decodeProtocolMessage(null, 'server');
    expect(result.ok).toBe(false);
  });

  it('rejects arrays', () => {
    const result = decodeProtocolMessage(['session.start'], 'server');
    expect(result.ok).toBe(false);
  });

  it('rejects missing or empty type', () => {
    expect(decodeProtocolMessage({}, 'server').ok).toBe(false);
    expect(decodeProtocolMessage({ type: '' }, 'server').ok).toBe(false);
    expect(decodeProtocolMessage({ type: 42 }, 'server').ok).toBe(false);
  });

  it('rejects unknown client message types', () => {
    const result = decodeProtocolMessage({ type: 'not.real.type' }, 'client');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issue.code).toBe('unknown_type');
  });

  it('accepts a known client type without payload', () => {
    const result = decodeProtocolMessage({ type: 'ping' }, 'client');
    expect(result.ok).toBe(true);
  });

  it('accepts a known server type with payload', () => {
    const result = decodeProtocolMessage(
      { type: 'session.start', payload: { sessionId: 's1' } },
      'server',
    );
    expect(result.ok).toBe(true);
  });

  it('requires payload on server messages', () => {
    const result = decodeProtocolMessage({ type: 'session.start' }, 'server');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issue.code).toBe('invalid_envelope');
  });

  it('rejects kanban. prefix without suffix', () => {
    const result = decodeProtocolMessage({ type: 'kanban.' }, 'server');
    expect(result.ok).toBe(false);
  });

  it('accepts kanban.* extension types', () => {
    const result = decodeProtocolMessage({ type: 'kanban.move_card', payload: {} }, 'server');
    expect(result.ok).toBe(true);
  });

  it('accepts agent-roster.* extension types', () => {
    const result = decodeProtocolMessage({ type: 'agent-roster.update', payload: {} }, 'server');
    expect(result.ok).toBe(true);
  });

  it('rejects prototype pollution keys', () => {
    // Build the envelope programmatically so '__proto__' survives as an own
    // property of `payload`. Plain object literals and JSON.stringify both
    // silently filter __proto__ — that's the very behavior the decoder is
    // designed to defend against on the *receiving* end.
    const payload = Object.create(null) as Record<string, unknown>;
    Object.defineProperty(payload, '__proto__', {
      value: { polluted: true },
      enumerable: true,
      configurable: true,
      writable: true,
    });
    const envelope = { type: 'session.start', payload };
    const result = decodeProtocolMessage(envelope, 'server');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issue.code).toBe('unsafe_key');
      expect(result.issue.path).toBe('$.payload.__proto__');
    }
  });

  // F3300: tool input and output are user data. A server frame naming one of
  // these keys used to be dropped whole, so the message never appeared.
  it('accepts constructor and prototype as data in server frames only', () => {
    for (const key of ['constructor', 'prototype']) {
      const payload = { input: { [key]: 'x' } };
      const server = decodeProtocolFrame(
        JSON.stringify({ type: 'tool.started', payload }),
        'server',
      );
      expect(server.ok, `server key ${key}`).toBe(true);
      if (server.ok) expect(server.message.payload).toEqual(payload);

      const client = decodeProtocolFrame(JSON.stringify({ type: 'ping', payload }), 'client');
      expect(client.ok, `client key ${key}`).toBe(false);
      if (!client.ok) expect(client.issue.code).toBe('unsafe_key');
    }
  });

  it('rejects an own __proto__ key in both directions', () => {
    const payload = '{"input":{"__proto__":{"polluted":true}}}';
    for (const [type, direction] of [
      ['tool.started', 'server'],
      ['ping', 'client'],
    ] as const) {
      const result = decodeProtocolFrame(
        `{"type":"${type}","payload":${payload}}`,
        direction as 'server',
      );
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.issue.path).toBe('$.payload.input.__proto__');
    }
  });

  it('limits nesting to 32 levels from clients and 256 from the server', () => {
    // `levels` counts from the envelope, whose payload is level 1.
    const nested = (levels: number) => {
      let value: unknown = 1;
      for (let i = 1; i < levels; i++) value = { nested: value };
      return value;
    };
    for (const [type, direction, limit] of [
      ['ping', 'client', 32],
      ['session.start', 'server', 256],
    ] as const) {
      const decode = (levels: number) =>
        decodeProtocolMessage({ type, payload: nested(levels) }, direction as 'server');
      expect(decode(limit).ok, `${direction} at the limit`).toBe(true);
      const over = decode(limit + 1);
      expect(over.ok, `${direction} over the limit`).toBe(false);
      if (!over.ok) expect(over.issue.code).toBe('too_deep');
    }
  });

  it('refuses absurd nesting without exhausting the stack', () => {
    const frame = `{"type":"session.start","payload":${'['.repeat(5000)}${']'.repeat(5000)}}`;
    const result = decodeProtocolFrame(frame, 'server');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issue.code).toBe('too_deep');
  });

  it('returns a decode issue instead of throwing for unreadable object properties', () => {
    const payload: Record<string, unknown> = {};
    Object.defineProperty(payload, 'broken', {
      enumerable: true,
      get() {
        throw new Error('getter exploded');
      },
    });

    expect(() => decodeProtocolMessage({ type: 'session.start', payload }, 'server')).not.toThrow();
    const result = decodeProtocolMessage({ type: 'session.start', payload }, 'server');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issue.code).toBe('invalid_envelope');
  });

  it('every registered server type round-trips', () => {
    for (const type of SERVER_MESSAGE_TYPES) {
      const result = decodeProtocolMessage({ type, payload: {} }, 'server');
      expect(result.ok, `server type ${type} should decode`).toBe(true);
    }
  });
});

describe('decodeProtocolFrame', () => {
  it('returns invalid_envelope on non-JSON input', () => {
    const result = decodeProtocolFrame('this is not json', 'client');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issue.code).toBe('invalid_envelope');
  });

  it('parses a valid JSON frame and delegates to decodeProtocolMessage', () => {
    const frame = JSON.stringify({ type: 'ping' });
    const result = decodeProtocolFrame(frame, 'client');
    expect(result.ok).toBe(true);
  });

  it('rejects a JSON array frame (decoder rejects arrays)', () => {
    const result = decodeProtocolFrame('[1,2,3]', 'client');
    expect(result.ok).toBe(false);
  });

  it('rejects a JSON frame whose type is unknown', () => {
    const result = decodeProtocolFrame(JSON.stringify({ type: 'fake.type' }), 'client');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issue.code).toBe('unknown_type');
  });

  it('rejects a JSON server frame without payload', () => {
    const result = decodeProtocolFrame(JSON.stringify({ type: 'session.start' }), 'server');
    expect(result.ok).toBe(false);
  });
});
