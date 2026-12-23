import { EventEmitter } from 'node:events';
import type { ResolvedProvider } from '@wrongstack/contracts/types';
import { describe, expect, it, vi } from 'vitest';
import { applyPickerKey } from '../src/picker-key-state.js';
import { renderLiveModelList, runLiveModelPicker } from '../src/picker-model-picker.js';
import { renderLiveProviderList, runLiveProviderPicker } from '../src/picker-provider-list.js';

const initial = { query: '', selected: 2, status: 'typing' } as const;
const provider: ResolvedProvider = {
  id: 'alpha',
  name: 'Alpha',
  family: 'anthropic',
  envVars: [],
  models: Array.from({ length: 18 }, (_, i) => ({ id: `item-${i}`, name: `item-${i}` })),
};

function tty() {
  const input = Object.assign(new EventEmitter(), {
    isTTY: true,
    isRaw: false,
    isPaused: () => false,
    resume: vi.fn(),
    pause: vi.fn(),
    setEncoding: vi.fn(),
    setRawMode(raw: boolean) {
      this.isRaw = raw;
    },
  });
  vi.spyOn(process, 'stdin', 'get').mockReturnValue(input as unknown as typeof process.stdin);
  const out = Object.create(process.stdout, {
    isTTY: { value: true },
    columns: { value: 60 },
    write: { value: () => true },
  });
  vi.spyOn(process, 'stdout', 'get').mockReturnValue(out);
  return input;
}

describe('live picker interaction', () => {
  it('keeps the focused model and keyboard guidance on short screens', () => {
    const out = Object.create(process.stdout, { rows: { value: 12 }, columns: { value: 48 } });
    const spy = vi.spyOn(process, 'stdout', 'get').mockReturnValue(out);
    try {
      const frame = renderLiveModelList('', provider.models, 12, 'Models');
      expect(frame.split('\n').length).toBeLessThanOrEqual(12);
      expect(frame).toContain('item-12');
      expect(frame).toContain('Enter');
    } finally {
      spy.mockRestore();
    }
  });
  it('fits a focused provider with more results on both sides in a short pane', () => {
    const out = Object.create(process.stdout, { rows: { value: 8 }, columns: { value: 48 } });
    vi.spyOn(process, 'stdout', 'get').mockReturnValue(out);
    const list = Array.from({ length: 10 }, (_, n) => ({ ...provider, id: `p-${n}` }));
    const frame = renderLiveProviderList('', list, 5);
    expect(frame.split('\n').length).toBeLessThanOrEqual(8);
    expect(frame).toContain('p-5');
    expect(frame).toContain('Enter');
  });

  it('keeps the query when an arrow is split immediately after Escape', async () => {
    const stdin = tty();
    try {
      const pending = runLiveModelPicker(provider);
      stdin.emit('data', 'item-1\x1b');
      stdin.emit('data', '[B\r');
      stdin.emit('data', '\x03');
      expect((await pending)?.model.id).toBe('item-10');
    } finally {
      vi.restoreAllMocks();
    }
  });

  it('filters a contiguous paste once before applying Enter', async () => {
    const stdin = tty();
    const models = vi.fn(() => provider.models);
    try {
      const pending = runLiveModelPicker({
        ...provider,
        get models() {
          return models();
        },
      });
      models.mockClear();
      stdin.emit('data', 'item-11\r');
      expect((await pending)?.model.id).toBe('item-11');
      expect(models).toHaveBeenCalledTimes(1);
    } finally {
      vi.restoreAllMocks();
    }
  });

  it('handles application-mode effort arrows in a single burst', async () => {
    const stdin = tty();
    try {
      const pending = runLiveModelPicker({
        ...provider,
        models: [{ id: 'test', name: 'test', reasoning: true }],
      });
      stdin.emit('data', '\x1bOC\r');
      expect((await pending)?.effort).toBe('none');
    } finally {
      vi.restoreAllMocks();
    }
  });

  it('resets effort even when focus leaves and returns before repaint', async () => {
    const stdin = tty();
    const reasoners = {
      ...provider,
      models: provider.models.map((model) => ({ ...model, reasoning: true })),
    };
    const control = runLiveModelPicker(reasoners);
    stdin.emit('data', '\x1b[C\r');
    expect(await control).toMatchObject({ model: { id: 'item-0' }, effort: 'none' });
    const pending = runLiveModelPicker(reasoners);
    stdin.emit('data', '\x1b[C\x1b[B\x1b[A\r');
    expect(await pending).toMatchObject({ model: { id: 'item-0' }, effort: 'default' });
  });

  it('waits for a real Enter after a split bracketed paste', async () => {
    const stdin = tty();
    const pending = runLiveModelPicker(provider);
    stdin.emit('data', '\x1b[20');
    stdin.emit('data', '0~item-1\r\n\x1b[201');
    stdin.emit('data', '~1\r');
    stdin.emit('data', '\x03');
    expect((await pending)?.model.id).toBe('item-11');
  });

  it('does not navigate on an arrow inside a provider paste', async () => {
    const stdin = tty();
    const pending = runLiveProviderPicker([provider, { ...provider, id: 'beta', name: 'Beta' }]);
    stdin.emit('data', '\x1b[200~\x1b[B\x1b[201~\r');
    expect((await pending)?.id).toBe('alpha');
  });

  it('can select the saved model beyond the first window', async () => {
    const stdin = tty();
    try {
      const pending = runLiveModelPicker(provider, 'item-17');
      stdin.emit('data', '\r');
      expect((await pending)?.model.id).toBe('item-17');
    } finally {
      vi.restoreAllMocks();
    }
  });
  it('does not submit the old provider when the filter has no matches', async () => {
    const stdin = tty();
    try {
      const pending = runLiveProviderPicker([provider]);
      stdin.emit('data', 'zzz\r');
      stdin.emit('data', '\x03');
      expect(await pending).toBeUndefined();
    } finally {
      vi.restoreAllMocks();
    }
  });
  it('releases the keyboard when the input closes', async () => {
    const stdin = tty();
    try {
      const pending = runLiveProviderPicker([provider]);
      stdin.emit('close');
      expect(stdin.listenerCount('data')).toBe(0);
      expect(stdin.isRaw).toBe(false);
      expect(await pending).toBeUndefined();
    } finally {
      vi.restoreAllMocks();
    }
  });
  it('keeps focus in the rendered model window', () => {
    const frame = renderLiveModelList('', provider.models, 17, 'Models');
    expect(frame.split('\n').find((row) => row.includes('▶'))).toContain('item-17');
  });
  it('shows how to recover from an empty filter', () => {
    for (const frame of [
      renderLiveProviderList('zzz', [], 0),
      renderLiveModelList('zzz', [], 0, 'Models'),
    ]) {
      expect(frame).toMatch(/no matches/i);
      expect(frame).toContain('Esc');
    }
  });
});

describe('live provider and model input', () => {
  it('submits the edited query and reset row, not the pre-paste row', () => {
    expect(applyPickerKey(initial, 'beta\r', 3)).toEqual({
      query: 'beta',
      selected: 0,
      status: 'submitted',
    });
  });

  it('handles navigation and Enter in one read', () => {
    expect(applyPickerKey(initial, '\x1b[A\r', 3)).toMatchObject({
      selected: 1,
      status: 'submitted',
    });
  });

  it('does not drop cancellation after a cursor key', () => {
    expect(applyPickerKey(initial, '\x1b[B\x03', 3).status).toBe('cancelled');
  });

  it.each(['😃', 'e\u0301', '👩‍💻'])('deletes %s as a unit', (glyph) => {
    expect(applyPickerKey(initial, `a${glyph}\b`, 3).query).toBe('a');
  });
});
