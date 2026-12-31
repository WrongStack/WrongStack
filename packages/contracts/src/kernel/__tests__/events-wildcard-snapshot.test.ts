import { expect, it, vi } from 'vitest';
import { EventBus } from '../events.js';

it.each(['named', 'wildcard'])('defers wildcard swaps made by a %s listener', (source) => {
  const bus = new EventBus();
  const old = vi.fn();
  const replacement = vi.fn();
  let swapped = false;
  const swap = () => {
    if (swapped) return;
    swapped = true;
    remove();
    bus.onPattern('session.*', replacement);
  };
  if (source === 'named') bus.on('session.started', swap);
  else bus.onAny(swap);
  const remove = bus.onPattern('session.*', old);

  bus.emit('session.started', { id: 'first' });
  bus.emit('session.started', { id: 'second' });

  expect(old.mock.calls).toEqual([['session.started', { id: 'first' }]]);
  expect(replacement.mock.calls).toEqual([['session.started', { id: 'second' }]]);
});

it('defers the first wildcard added by a named listener until the next emit', () => {
  const bus = new EventBus();
  const late = vi.fn();
  bus.on('session.started', ({ id }) => {
    if (id === 'first') bus.onAny(late);
  });

  bus.emit('session.started', { id: 'first' });
  bus.emit('session.started', { id: 'second' });

  expect(late.mock.calls).toEqual([['session.started', { id: 'second' }]]);
});

it('delivers the current event even if a named listener removes the last wildcard', () => {
  const bus = new EventBus();
  const listener = vi.fn();
  const remove = bus.onAny(listener);
  bus.on('session.started', remove);

  bus.emit('session.started', { id: 'first' });
  bus.emit('session.started', { id: 'second' });

  expect(listener.mock.calls).toEqual([['session.started', { id: 'first' }]]);
});
