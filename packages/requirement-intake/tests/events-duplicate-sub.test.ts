import { describe, expect, it } from 'vitest';
import { IntakeEventEmitter } from '../src/events.js';

describe('IntakeEventEmitter independent subscriptions (F90)', () => {
  it('disposing one subscription of a duplicated listener keeps the other active', () => {
    const emitter = new IntakeEventEmitter();
    let calls = 0;
    const listener = () => {
      calls += 1;
    };
    const d1 = emitter.subscribe(listener);
    const d2 = emitter.subscribe(listener);
    d1();
    emitter.emit('RequirementIntakeCreated', { intakeId: 'i1' } as any);
    expect(calls).toBe(1);
    d2();
    emitter.emit('RequirementIntakeCreated', { intakeId: 'i2' } as any);
    expect(calls).toBe(1);
    expect(emitter.listenerCount).toBe(0);
  });
});
