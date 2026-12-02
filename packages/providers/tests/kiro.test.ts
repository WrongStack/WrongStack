import { crc32 } from 'node:zlib';
import { describe, expect, it, vi } from 'vitest';
import {
  createKiroAuthStrategies,
  decodeKiroEventStream,
  decodeKiroHeaders,
  KiroProvider,
  loginKiroApiKeyOutcome,
  resolveKiroModel,
} from '../src/kiro/index.js';
import { PROVIDER_DEFINITIONS } from '../src/provider-definitions.js';
import { makeProviderFromConfig } from '../src/provider-factory.js';

function encodeHeaders(headers: Record<string, string>): Uint8Array {
  const chunks: number[] = [];
  for (const [name, value] of Object.entries(headers)) {
    const nameBytes = new TextEncoder().encode(name);
    const valueBytes = new TextEncoder().encode(value);
    chunks.push(nameBytes.length, ...nameBytes, 7);
    chunks.push((valueBytes.length >> 8) & 0xff, valueBytes.length & 0xff, ...valueBytes);
  }
  return Uint8Array.from(chunks);
}

function frame(headers: Record<string, string>, payload: Uint8Array): Uint8Array {
  const encodedHeaders = encodeHeaders(headers);
  const totalLength = 12 + encodedHeaders.length + payload.length + 4;
  const out = new Uint8Array(totalLength);
  const view = new DataView(out.buffer);
  view.setUint32(0, totalLength);
  view.setUint32(4, encodedHeaders.length);
  view.setUint32(8, crc32(Buffer.from(out.subarray(0, 8))) >>> 0);
  out.set(encodedHeaders, 12);
  out.set(payload, 12 + encodedHeaders.length);
  view.setUint32(totalLength - 4, crc32(Buffer.from(out.subarray(0, totalLength - 4))) >>> 0);
  return out;
}

function eventFrame(key: string, payload: Record<string, unknown>): Uint8Array {
  return frame(
    { ':event-type': key, ':message-type': 'event' },
    new TextEncoder().encode(JSON.stringify(payload)),
  );
}

async function collect<T>(iterable: AsyncIterable<T>): Promise<T[]> {
  const out: T[] = [];
  for await (const event of iterable) out.push(event);
  return out;
}

const PROFILE_ARN = 'arn:aws:codewhisperer:us-east-1:123456789012:profile/test';

function runtimeResponse(frames: Uint8Array[]): Response {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      // Deliberately split across awkward byte boundaries.
      for (const part of frames) {
        const split = Math.max(1, Math.floor(part.length / 3));
        controller.enqueue(part.subarray(0, split));
        controller.enqueue(part.subarray(split, split + 2));
        controller.enqueue(part.subarray(split + 2));
      }
      controller.close();
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { 'content-type': 'application/vnd.amazon.eventstream' },
  });
}

describe('Kiro provider registration', () => {
  it('is a native family with a static catalog and auth strategies', () => {
    expect(PROVIDER_DEFINITIONS.kiro).toMatchObject({
      family: 'kiro',
      envVars: ['KIRO_API_KEY'],
      usage: 'subscription-interactive',
    });
    expect(PROVIDER_DEFINITIONS.kiro?.models).toContain('claude-sonnet-4-6');
    expect(createKiroAuthStrategies().map((strategy) => strategy.id)).toEqual(
      expect.arrayContaining([
        'kiro',
        'kiro-builder-id',
        'kiro-idc',
        'kiro-google',
        'kiro-github',
        'kiro-cached',
        'kiro-api-key',
      ]),
    );
    expect(createKiroAuthStrategies().find((strategy) => strategy.id === 'kiro')).toMatchObject({
      interactionTypes: ['device_code', 'none'],
    });
  });

  it('maps user-facing model ids to Kiro service ids', () => {
    expect(resolveKiroModel('claude-sonnet-4-6')).toBe('claude-sonnet-4.6');
    expect(resolveKiroModel('claude-opus-4-8')).toBe('claude-opus-4.8');
  });

  it('builds a KiroProvider from a saved config with API key metadata', () => {
    const provider = makeProviderFromConfig('kiro', {
      type: 'kiro',
      family: 'kiro',
      apiKeys: [
        {
          label: 'default',
          apiKey: 'ksk_test',
          createdAt: '2026-01-01T00:00:00.000Z',
          authMethod: 'api_key',
          kiroAuthMethod: 'apikey',
          profileArn: PROFILE_ARN,
        },
      ],
      activeKey: 'default',
    });
    expect(provider).toBeInstanceOf(KiroProvider);
    expect(provider.id).toBe('kiro');
    expect(provider.capabilities.tools).toBe(true);
  });
});

describe('Kiro auth', () => {
  it('validates a ksk_ key and stores profile/region metadata', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async (input) => {
      expect(String(input)).toBe('https://management.us-east-1.kiro.dev/');
      return Response.json({ profile: { arn: PROFILE_ARN } });
    });
    const outcome = await loginKiroApiKeyOutcome('ksk_test', fetchImpl);
    expect(outcome).toMatchObject({
      providerId: 'kiro',
      family: 'kiro',
      credential: {
        apiKey: 'ksk_test',
        authMethod: 'api_key',
        kiroAuthMethod: 'apikey',
        kiroRegion: 'us-east-1',
        profileArn: PROFILE_ARN,
      },
    });
    expect(outcome.models).toContain('claude-opus-4-8');
  });

  it('rejects a non-ksk key before any network call', async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    await expect(loginKiroApiKeyOutcome('sk-test', fetchImpl)).rejects.toThrow(/ksk_/);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe('Kiro event-stream framing', () => {
  it('decodes headers and reassembles frames split at arbitrary boundaries', async () => {
    const one = eventFrame('assistantResponseEvent', { content: 'Hello' });
    const two = eventFrame('metadataEvent', {
      tokenUsage: { uncachedInputTokens: 3, outputTokens: 1 },
    });
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        const joined = new Uint8Array(one.length + two.length);
        joined.set(one, 0);
        joined.set(two, one.length);
        controller.enqueue(joined.subarray(0, 5));
        controller.enqueue(joined.subarray(5, 19));
        controller.enqueue(joined.subarray(19));
        controller.close();
      },
    });
    const frames = await collect(decodeKiroEventStream(body));
    expect(frames).toHaveLength(2);
    expect(frames[0]!.headers[':event-type']).toBe('assistantResponseEvent');
    expect(JSON.parse(new TextDecoder().decode(frames[0]!.payload))).toEqual({
      content: 'Hello',
    });
    expect(JSON.parse(new TextDecoder().decode(frames[1]!.payload))).toMatchObject({
      tokenUsage: { outputTokens: 1 },
    });
  });

  it('rejects a bad message CRC', async () => {
    const raw = eventFrame('assistantResponseEvent', { content: 'x' });
    raw[raw.length - 1] = (raw[raw.length - 1]! + 1) & 0xff;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(raw);
        controller.close();
      },
    });
    await expect(collect(decodeKiroEventStream(body))).rejects.toThrow(/CRC/);
  });

  it('decodes standard headers', () => {
    const headers = decodeKiroHeaders(encodeHeaders({ ':event-type': 'metadataEvent' }));
    expect(headers).toEqual({ ':event-type': 'metadataEvent' });
  });
});

describe('Kiro transport', () => {
  it('streams text, usage, and stop reason through the Kiro runtime', async () => {
    const requests: Array<{ url: string; body: Record<string, unknown> }> = [];
    const fetchImpl = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      if (url.startsWith('https://management.')) {
        return Response.json({ profile: { arn: PROFILE_ARN } });
      }
      requests.push({
        url,
        body: JSON.parse(String(init?.body)) as Record<string, unknown>,
      });
      return runtimeResponse([
        eventFrame('assistantResponseEvent', { content: 'Hello from Kiro' }),
        eventFrame('metadataEvent', {
          tokenUsage: { uncachedInputTokens: 7, outputTokens: 3, totalTokens: 10 },
          stopReason: 'END_TURN',
        }),
      ]);
    });
    const provider = new KiroProvider({
      id: 'kiro',
      credentials: {
        accessToken: 'ksk_test',
        authMethod: 'apikey',
        profileArn: PROFILE_ARN,
        region: 'us-east-1',
      },
      fetchImpl,
      allowCliFallback: false,
    });

    const events = await collect(
      provider.stream(
        {
          model: 'claude-sonnet-4-6',
          messages: [{ role: 'user', content: 'hello' }],
          tools: [],
        },
        { signal: new AbortController().signal },
      ),
    );

    expect(events[0]).toEqual({ type: 'message_start', model: 'claude-sonnet-4-6' });
    expect(events).toContainEqual({ type: 'text_delta', text: 'Hello from Kiro' });
    expect(events.at(-1)).toMatchObject({
      type: 'message_stop',
      stopReason: 'end_turn',
      usage: { input: 7, output: 3 },
    });
    expect(requests).toHaveLength(1);
    expect(requests[0]!.url).toBe(
      'https://runtime.us-east-1.kiro.dev/generateAssistantResponse',
    );
    const state = requests[0]!.body['conversationState'] as {
      currentMessage: { userInputMessage: Record<string, unknown> };
      history?: unknown[];
    };
    expect(state.currentMessage.userInputMessage).toMatchObject({
      content: 'hello',
      modelId: 'claude-sonnet-4.6',
      origin: 'KIRO_CLI',
    });
    expect(state.history).toBeUndefined();
  });

  it('carries tool calls and tool results in Kiro user-turn context', async () => {
    let sent: Record<string, unknown> | undefined;
    const fetchImpl = vi.fn<typeof fetch>(async (input, init) => {
      if (String(input).startsWith('https://management.')) {
        return Response.json({ profile: { arn: PROFILE_ARN } });
      }
      sent = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return runtimeResponse([
        eventFrame('toolUseEvent', {
          name: 'read',
          toolUseId: 'call-1',
          input: { path: 'a.ts' },
        }),
        eventFrame('toolUseEvent', { stop: true }),
        eventFrame('metadataEvent', { stopReason: 'TOOL_USE' }),
      ]);
    });
    const provider = new KiroProvider({
      credentials: {
        accessToken: 'ksk_test',
        authMethod: 'apikey',
        profileArn: PROFILE_ARN,
        region: 'us-east-1',
      },
      fetchImpl,
      allowCliFallback: false,
    });

    const events = await collect(
      provider.stream(
        {
          model: 'claude-sonnet-4-6',
          messages: [
            { role: 'user', content: 'read the file' },
            {
              role: 'assistant',
              content: [
                { type: 'tool_use', id: 'call-0', name: 'read', input: { path: 'a.ts' } },
              ],
            },
            {
              role: 'user',
              content: [
                { type: 'tool_result', tool_use_id: 'call-0', content: 'export const a = 1;' },
              ],
            },
          ],
          tools: [
            {
              name: 'read',
              description: 'Read a file',
              inputSchema: { type: 'object', properties: { path: { type: 'string' } } },
            } as never,
          ],
        },
        { signal: new AbortController().signal },
      ),
    );

    expect(events).toContainEqual({
      type: 'tool_use_stop',
      id: 'call-1',
      input: { path: 'a.ts' },
    });
    const state = sent?.['conversationState'] as {
      currentMessage: { userInputMessage: Record<string, unknown> };
      history: Array<Record<string, unknown>>;
    };
    expect(state.history).toHaveLength(2);
    expect(state.history[1]).toMatchObject({
      assistantResponseMessage: {
        content: '',
        toolUses: [{ toolUseId: 'call-0', name: 'read' }],
      },
    });
    expect(
      (state.currentMessage.userInputMessage['userInputMessageContext'] as {
        toolResults: unknown[];
        tools: unknown[];
      }).toolResults,
    ).toMatchObject([{ toolUseId: 'call-0', status: 'success' }]);
    expect(
      (state.currentMessage.userInputMessage['userInputMessageContext'] as {
        tools: unknown[];
      }).tools,
    ).toHaveLength(1);
  });
});
