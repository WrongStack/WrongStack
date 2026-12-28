import { expect, it } from 'vitest';
import { WrongStackWebSocketClient } from '@/lib/ws-client';

// The file drawer drops an answer that names another request, so a client that lost or
// replaced the id would leave the drawer loading for good.
it.each([[{ requestId: 'for-file-1' }], [{ requestId: 'for-file-1', echoToChat: false }]])(
  'sends the id of a file memory request unchanged with %j',
  (options) => {
    const client = new WrongStackWebSocketClient('ws://127.0.0.1:3457');
    const frames: string[] = [];
    Object.assign(client, {
      ws: { readyState: WebSocket.OPEN, send: (frame: string) => frames.push(frame) },
    });

    client.findMemoriesForFile(
      { filePath: 'src/a.ts', showDeleted: true, requestId: 'for-file-1' } as never,
      options,
    );

    expect(JSON.parse(frames[0] ?? '{}')).toMatchObject({
      type: 'memory.sage.forFile',
      payload: { filePath: 'src/a.ts', showDeleted: true, requestId: 'for-file-1' },
    });
  },
);
