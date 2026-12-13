import { describe, expect, it } from 'vitest';
import { runDesktopCommand } from '../src/desktop-command-runner.js';
import { emptyEngineState } from '../src/engine-state.js';

function makeCtx(sessionId: string, projectRoot: string) {
  const calls: Array<{ name: string; payload: unknown }> = [];
  const state = {
    ...emptyEngineState,
    sessionId,
    results: {
      ...emptyEngineState.results,
      'session.start': { projectRoot },
      'command.catalog': {
        commands: [
          {
            name: 'prune',
            aliases: ['gc'],
            description: 'Delete old sessions.',
            argsHint: '[days]',
            destructive: true,
          },
        ],
      },
    },
  };
  const ctx = {
    state,
    command(name: string, payload: unknown) {
      calls.push({ name, payload });
      return Promise.resolve({});
    },
    notify: () => {},
    fail: () => {},
    setActiveTool: () => {},
    openDialog: () => {},
    setDraft: () => {},
    clearConversation: () => {},
  };
  return { ctx, calls };
}

describe('runEngineCommand destructive confirmation scoping (F3173)', () => {
  it('scopes destructive command confirmation to sessionId and projectRoot', () => {
    const a = makeCtx('sess-a', '/proj/a');
    const b = makeCtx('sess-b', '/proj/b');
    const aOtherProj = makeCtx('sess-a', '/proj/other');

    expect(runDesktopCommand('/prune 14', a.ctx as never)?.kind).toBe('refused');
    expect(runDesktopCommand('/prune 14', b.ctx as never)?.kind).toBe('refused');
    expect(b.calls).toHaveLength(0);

    expect(runDesktopCommand('/prune 14', aOtherProj.ctx as never)?.kind).toBe('refused');
    expect(aOtherProj.calls).toHaveLength(0);

    expect(runDesktopCommand('/prune 14', a.ctx as never)?.kind).toBe('handled');
    expect(a.calls).toHaveLength(1);
  });
});
