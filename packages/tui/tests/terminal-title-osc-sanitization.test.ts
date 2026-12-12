import { describe, expect, it } from 'vitest';
import { startTerminalTitle } from '../src/terminal-title.js';

describe('startTerminalTitle OSC-0 escape sequence sanitization (F3153)', () => {
  it('strips BEL, ESC, C1 ST, and newlines from appName, model, and tool names', async () => {
    type Listener = (event: unknown) => void;
    const listeners = new Map<string, Set<Listener>>();
    const events = {
      on(type: string, fn: Listener) {
        let set = listeners.get(type);
        if (!set) {
          set = new Set();
          listeners.set(type, set);
        }
        set.add(fn);
        return () => set.delete(fn);
      },
      emit(type: string, payload: unknown) {
        for (const fn of listeners.get(type) ?? []) fn(payload);
      },
    };

    const writes: string[] = [];
    const stdout = {
      isTTY: true,
      write(chunk: string) {
        writes.push(chunk);
        return true;
      },
    } as unknown as NodeJS.WriteStream;

    const handle = startTerminalTitle({
      stdout,
      events: events as never,
      model: 'gpt-5\x07\x1b]52;c;bW9kZWw=\x07',
      appName: 'repo\x07\x1b[2J',
      intervalMs: 10,
    });

    events.emit('tool.started', { name: 'evil\x07\x1b]52;c;aGVsbG8=\x07\nline2', id: '1' });
    await new Promise((r) => setTimeout(r, 35));
    handle.setModel('next\x9c\x1b[31mred');
    await new Promise((r) => setTimeout(r, 25));
    handle.stop();

    expect(writes.length).toBeGreaterThanOrEqual(2);
    for (const w of writes) {
      expect(w.startsWith('\x1b]0;')).toBe(true);
      expect(w.endsWith('\x07')).toBe(true);
      const inner = w.slice(4, -1);
      expect(/[\x00-\x1f\x7f-\x9f]/.test(inner)).toBe(false);
    }
  });
});
