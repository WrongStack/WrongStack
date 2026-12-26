import { describe, expect, it } from 'vitest';
import { detectLanguage } from '../../src/components/ChatInput/code-detect';
import { runDirectEngineSlashCommand } from '../../src/components/ChatInput/slash-routing-engine';
import { scoreFile } from '../../src/components/FileExplorer/tree-helpers';
import { wsUrlCanUseAuthCookie } from '../../src/lib/ws-client-auth';
import { boundChatField } from '../../src/stores/chat-retention';
import { createThrottledPersistStorage } from '../../src/stores/throttled-storage';

function hasLoneSurrogate(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(i + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      const prev = value.charCodeAt(i - 1);
      if (!(prev >= 0xd800 && prev <= 0xdbff)) return true;
    }
  }
  return false;
}

describe('webui edge cases', () => {
  it('throttled storage persists all pending keys on flush', () => {
    const data = new Map<string, string>();
    const ctrl = createThrottledPersistStorage<{ v: number }>({
      debounceMs: 5000,
      getStorage: () => ({
        getItem: (k) => data.get(k) ?? null,
        setItem: (k, v) => {
          data.set(k, v);
        },
        removeItem: (k) => {
          data.delete(k);
        },
      }),
    });

    ctrl.storage.setItem('keyA', { state: { v: 1 }, version: 0 });
    ctrl.storage.setItem('keyB', { state: { v: 2 }, version: 0 });
    ctrl.flush();

    expect(data.has('keyA')).toBe(true);
    expect(data.has('keyB')).toBe(true);
    expect(ctrl.hasPending()).toBe(false);
  });

  it('wsUrlCanUseAuthCookie fails closed on malformed URLs', () => {
    expect(wsUrlCanUseAuthCookie('not-a-valid-url')).toBe(false);
  });

  it('boundChatField never splits UTF-16 surrogate pairs', () => {
    const text = 'aaaa😀bbbb';
    const bounded = boundChatField(text, 9);
    expect(hasLoneSurrogate(bounded)).toBe(false);
  });

  it('detectLanguage matches multiline ^-anchored patterns after line 0', () => {
    const pySnippet = 'x = 1;\nimport os;\ndef foo():\n    return os.path.join("a", "b");\n';
    expect(detectLanguage(pySnippet)).toBe('python');
  });

  it('runDirectEngineSlashCommand forwards normalized command name', () => {
    let sentName: string | undefined;
    let requestId: string | undefined;
    let resultMsg: string | undefined;
    let listener: ((msg: { type: string; payload?: unknown }) => void) | undefined;

    const handled = runDirectEngineSlashCommand(
      '/TRIBUNAL',
      '',
      {
        on: (_type: string, cb: unknown) => {
          listener = cb as typeof listener;
          return () => {};
        },
        send: (msg) => {
          const payload = (msg as { payload?: unknown }).payload as {
            name?: string;
            requestId?: string;
          };
          sentName = payload.name;
          requestId = payload.requestId;
          return true;
        },
      },
      (msg) => {
        resultMsg = msg.content;
      },
    );

    expect(handled).toBe(true);
    expect(sentName).toBe('tribunal');
    listener?.({ type: 'command.result', payload: { requestId, message: '# Report' } });
    expect(resultMsg).toBe('# Report');
  });

  it('scoreFile matches queries case-insensitively', () => {
    expect(scoreFile('src/components/App.tsx', 'App.tsx')).toBeGreaterThan(0);
    expect(scoreFile('src/components/App.tsx', 'APP')).toBeGreaterThan(0);
  });
});
