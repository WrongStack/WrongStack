import { afterEach, expect, it, vi } from 'vitest';
import { WrongStackError } from '../src/errors.js';
import { createHttpClient } from '../src/http.js';

afterEach(() => vi.restoreAllMocks());

it.each([198, 199, 200])(
  'keeps invalid JSON diagnostics Unicode-safe with an emoji after %i UTF-16 units',
  async (length) => {
    const prefix = 'x'.repeat(length);
    const emoji = '\u{1F600}';
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(`${prefix}${emoji} trailing text`),
    );
    const client = createHttpClient({ url: 'http://127.0.0.1:3456' });
    await expect(client.listLiveSessions()).rejects.toMatchObject({
      kind: 'protocol',
      code: 'invalid_json',
      detail: length === 198 ? prefix + emoji : prefix,
    });
  },
);

function setup() {
  const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ agents: [] }));
  const client = createHttpClient({ url: 'http://127.0.0.1:3456' });
  return { client, fetch };
}

it.each(['sess\uD800id', 'sess\uDC00id'])(
  'rejects malformed UTF-16 as an invalid session ID (%j)',
  (id) => {
    const { client, fetch } = setup();
    expect(() => client.sessionAgents(id)).toThrow(WrongStackError);
    expect(() => client.sessionAgents(id)).toThrow(
      expect.objectContaining({ kind: 'invalid', code: 'invalid_session_id' }),
    );
    expect(fetch).not.toHaveBeenCalled();
  },
);

it('encodes a valid astral character and a shard separator', async () => {
  const { client, fetch } = setup();
  await expect(client.sessionAgents('2026-12-05/sess\u{1F600}')).resolves.toEqual({ agents: [] });
  expect(String(fetch.mock.calls[0]?.[0])).toBe(
    'http://127.0.0.1:3456/api/sessions/2026-12-05%2Fsess%F0%9F%98%80/agents',
  );
});
