import { describe, expect, it } from 'vitest';
import { initialState, reduceFrame } from '../src/lib/session';

const start = (isRunning: boolean) =>
  reduceFrame(initialState(), {
    type: 'session.start',
    payload: {
      sessionId: 's1',
      cwd: '/p',
      projectName: 'p',
      provider: 'x',
      model: 'm',
      maxContext: 1000,
      isRunning,
      replayMessages: [
        { role: 'user', content: 'go' },
        {
          role: 'assistant',
          content: [
            { type: 'tool_use', id: 't1', name: 'read', input: {} },
            { type: 'tool_use', id: 't2', name: 'bash', input: {} },
          ],
        },
        { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: 'ok' }] },
      ],
    },
  } as never);

describe('a replayed tool without a result (F3710)', () => {
  it('is interrupted when the session is idle', () => {
    expect(start(false).tools.map((tool) => tool.status)).toEqual(['done', 'interrupted']);
  });

  it('is still running when the run goes on', () => {
    expect(start(true).tools.map((tool) => tool.status)).toEqual(['done', 'running']);
  });
});
