import { describe, expect, it } from 'vitest';
import { decodeProtocolMessage } from '../src/decoder.js';

describe('Wave 7 webui-protocol decoder regressions (F1079)', () => {
  it('F1079: DAG shared object reference still enforces maxDepth', () => {
    const shared = { x: { y: 1 } };
    let deep: unknown = shared;
    for (let i = 0; i < 31; i++) deep = { n: deep };
    const res = decodeProtocolMessage({ type: 'abort', a: shared, b: deep }, 'client');
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.issue.code).toBe('too_deep');
  });

  it('inspects a payload that contains itself once and accepts it', () => {
    const message: Record<string, unknown> = { type: 'abort' };
    message['self'] = message;
    expect(decodeProtocolMessage(message, 'client').ok).toBe(true);
  });
});
