import { describe, expect, it } from 'vitest';
import { StreamableHTTPTransport } from '../src/transport-streamable.js';

describe('StreamableHTTPTransport reader cleanup on error (F126)', () => {
  it('cancels the SSE reader when read() throws', async () => {
    let cancelled = false;
    const body = {
      getReader() {
        let step = 0;
        return {
          async read() {
            step += 1;
            if (step === 1) {
              return {
                done: false,
                value: new TextEncoder().encode('data: {"jsonrpc":"2.0","id":99,"result":{}}\n\n'),
              };
            }
            throw new Error('stream read boom');
          },
          async cancel() {
            cancelled = true;
          },
          releaseLock() {},
        };
      },
    };
    const transport = new StreamableHTTPTransport({ url: 'http://127.0.0.1:1/mcp' } as any);
    await expect(
      (transport as any).readResponse(
        { headers: new Headers({ 'content-type': 'text/event-stream' }), body },
        1,
      ),
    ).rejects.toThrow('stream read boom');
    expect(cancelled).toBe(true);
  });
});
