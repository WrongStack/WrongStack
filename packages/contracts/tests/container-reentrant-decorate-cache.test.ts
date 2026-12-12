import { describe, expect, it } from 'vitest';
import { Container, type Token } from '../src/kernel/container.js';

describe('Container reentrant decorate cache invalidation (F3172)', () => {
  it('does not cache an outdated singleton value when a decorator registers another decorator during resolve', () => {
    const c = new Container();
    const T = Symbol('svc') as Token<string>;
    c.bind(T, () => 'base');

    let registered = false;
    let lateRuns = 0;
    c.decorate(T, (inner, container) => {
      if (!registered) {
        registered = true;
        container.decorate(T, (v) => {
          lateRuns++;
          return `${v}+late`;
        });
      }
      return `${inner}+first`;
    });

    expect(c.resolve(T)).toBe('base+first');
    expect(c.inspect(T)?.cached).toBe(false);

    expect(c.resolve(T)).toBe('base+first+late');
    expect(c.resolve(T)).toBe('base+first+late');
    expect(lateRuns).toBe(1);
    expect(c.inspect(T)?.cached).toBe(true);
  });
});
