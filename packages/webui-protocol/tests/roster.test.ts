import { describe, expect, it } from 'vitest';
import { rosterGroup, rosterGroups, rosterRequirements } from '../src/roster.js';

describe('roster metadata', () => {
  it.each([
    ['essential', 'permanent'],
    ['specialist', 'specialists'],
    ['redesigned', 'specialists'],
    ['custom', 'custom'],
    ['system', 'system'],
    // An older engine reports no placement, and a newer one may report a new word.
    [undefined, 'unknown'],
    ['later', 'unknown'],
  ])('puts placement %s in the group %s', (placement, group) => {
    expect(rosterGroup(placement)).toBe(group);
    expect(rosterGroups).toContain(group);
  });

  it('keeps only usable skill names', () => {
    expect(rosterRequirements(['testing', '', 3, null, 'chimera'])).toEqual(['testing', 'chimera']);
    expect(rosterRequirements(undefined)).toEqual([]);
    expect(rosterRequirements('testing')).toEqual([]);
  });
});
