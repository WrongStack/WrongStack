import { describe, expect, it } from 'vitest';
import { createKanbanMcpToolHost } from '../src/adapter.js';
import { parseArgs } from '../src/main.js';

describe('kanban-mcp watch cleanup, list limits and port', () => {
  it('isolates throwing unsubscribeEvent so disconnect unsubscribe still runs and watch settles', async () => {
    let disconnectUnsubCalled = false;
    const host = createKanbanMcpToolHost('/tmp/proj', {
      dependencies: {
        getConnection: async () =>
          ({
            subscribe: (cb: (event: { event: string; data: unknown }) => void) => {
              queueMicrotask(() => cb({ event: 'board.updated', data: { boardId: 'b1' } }));
              return () => {
                throw new Error('event unsub failed');
              };
            },
            onDisconnect: () => () => {
              disconnectUnsubCalled = true;
            },
          }) as never,
      },
    });
    const res = await host.callTool('kanban_watch', { timeoutMs: 500 });
    expect(res.isError).toBe(false);
    expect(disconnectUnsubCalled).toBe(true);
  });

  it('defaults non-positive limits in withListDefaults for list_boards and search_tasks', async () => {
    const received: Array<Record<string, unknown>> = [];
    const host = createKanbanMcpToolHost('/tmp/proj', {
      dependencies: {
        executeKanban: async (args: Record<string, unknown>) => {
          received.push(args);
          return { success: true, content: 'ok' };
        },
      },
    });
    await host.callTool('kanban_read', { action: 'list_boards', limit: 0 });
    await host.callTool('kanban_read', { action: 'search_tasks', limit: -1 });
    expect(received[0]?.['limit']).toBe(20);
    expect(received[1]?.['limit']).toBe(10);
  });

  it('makes cleanup idempotent when onDisconnect fires synchronously then throws', async () => {
    let eventUnsubCount = 0;
    const host = createKanbanMcpToolHost('/tmp/proj', {
      dependencies: {
        getConnection: async () =>
          ({
            subscribe: () => () => {
              eventUnsubCount++;
            },
            onDisconnect: (cb: () => void) => {
              cb();
              throw new Error('after sync disconnect');
            },
          }) as never,
      },
    });
    const res = await host.callTool('kanban_watch', { timeoutMs: 500 });
    expect(res.isError).toBe(false);
    expect(eventUnsubCount).toBe(1);
  });

  it('resets httpPort to 0 when a later --port value is invalid', () => {
    const parsed = parseArgs(
      ['--project-root', 'C:/proj', '--http', '--port', '8080', '--port', '99999'],
      {},
    );
    expect(parsed.httpPort).toBe(0);
  });
});
