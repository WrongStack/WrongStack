import type { ArchitectureDecision } from '@wrongstack/core/storage';
import { describe, expect, it } from 'vitest';
import {
  type AdrSummary,
  adrCounts,
  adrDateTime,
  adrDraftFrom,
  adrIsStale,
  adrLabel,
  adrLineage,
  adrShortId,
  filterAdrs,
  normalizeAdrProposal,
} from '../src/adr/adr-model';

function summary(id: string, extra: Partial<AdrSummary> = {}): AdrSummary {
  return {
    id,
    title: `Decision ${id}`,
    status: 'accepted',
    revision: 1,
    contentHash: 'a'.repeat(64),
    updatedAt: '2026-11-29T00:00:00Z',
    ...extra,
  };
}

const decision = {
  projectId: 'p',
  id: 'ADR-0123abcd-0000-0000-0000-000000000000',
  revision: 3,
  contentHash: 'b'.repeat(64),
  status: 'accepted',
  title: 'Provider boundary',
  context: 'Core stays provider-independent.',
  decision: 'Use a provider port.',
  alternatives: ['Direct imports'],
  consequences: ['More interfaces'],
  constraints: ['No provider imports in core'],
  scope: ['packages/core'],
  revisitWhen: 'A second runtime appears',
  checks: [{ id: 'check_1', path: 'a.txt', kind: 'file_exists' }],
  proposedBy: 'agent',
  createdAt: '2026-11-29T00:00:00Z',
  updatedAt: '2026-11-29T00:00:00Z',
} as unknown as ArchitectureDecision;

describe('ADR register model', () => {
  it('counts every status, including the ones no record has', () => {
    const counts = adrCounts([
      summary('A', { status: 'proposed' }),
      summary('B', { status: 'proposed' }),
      summary('C'),
    ]);
    expect(counts).toMatchObject({
      all: 3,
      proposed: 2,
      accepted: 1,
      superseded: 0,
      rejected: 0,
      deprecated: 0,
    });
  });

  it('filters by status and by every word over title, id and governed paths', () => {
    const records = [
      summary('ADR-1', { title: 'Provider boundary', scope: ['packages/core'] }),
      summary('ADR-2', { title: 'Storage engine', status: 'proposed', scope: ['packages/db'] }),
    ];
    expect(filterAdrs(records, 'all', '').map((r) => r.id)).toEqual(['ADR-1', 'ADR-2']);
    expect(filterAdrs(records, 'proposed', '').map((r) => r.id)).toEqual(['ADR-2']);
    expect(filterAdrs(records, 'all', 'PROVIDER core').map((r) => r.id)).toEqual(['ADR-1']);
    expect(filterAdrs(records, 'all', 'packages/db').map((r) => r.id)).toEqual(['ADR-2']);
    expect(filterAdrs(records, 'all', 'adr-2').map((r) => r.id)).toEqual(['ADR-2']);
    // Every word must match: one that only the other record has excludes both.
    expect(filterAdrs(records, 'all', 'provider storage')).toEqual([]);
    expect(filterAdrs(records, 'accepted', 'storage')).toEqual([]);
  });

  it('walks the replacement chain both ways, oldest first, and stops on a cycle or a gap', () => {
    const records = [
      summary('A', { status: 'superseded', supersededBy: 'B' }),
      summary('B', { status: 'superseded', supersedes: 'A', supersededBy: 'C' }),
      summary('C', { supersedes: 'B' }),
    ];
    const middle = adrLineage('B', records);
    expect(middle.before.map((r) => r.id)).toEqual(['A']);
    expect(middle.after.map((r) => r.id)).toEqual(['C']);
    expect(adrLineage('C', records).before.map((r) => r.id)).toEqual(['A', 'B']);
    expect(adrLineage('A', records).after.map((r) => r.id)).toEqual(['B', 'C']);

    const cycle = [summary('X', { supersedes: 'Y' }), summary('Y', { supersedes: 'X' })];
    expect(adrLineage('X', cycle).before.map((r) => r.id)).toEqual(['Y']);
    expect(adrLineage('C', [summary('C', { supersedes: 'missing' })]).before).toEqual([]);
  });

  it('drafts a revision with the same lineage and a replacement that supersedes the decision', () => {
    const revision = adrDraftFrom(decision);
    expect(revision).toMatchObject({ title: decision.title, checks: decision.checks });
    expect(revision.supersedes).toBeUndefined();
    expect(adrDraftFrom(decision, true).supersedes).toBe(decision.id);
    expect(
      adrDraftFrom({ ...decision, supersedes: 'ADR-old' } as ArchitectureDecision).supersedes,
    ).toBe('ADR-old');
    expect(adrDraftFrom({ ...decision, checks: [] } as ArchitectureDecision)).not.toHaveProperty(
      'checks',
    );
  });

  it('drops blank and padded lines from list fields before a proposal is saved', () => {
    const normalized = normalizeAdrProposal({
      ...adrDraftFrom(decision),
      alternatives: ['  First ', '', '   '],
      scope: ['packages/core', ' '],
    });
    expect(normalized.alternatives).toEqual(['First']);
    expect(normalized.scope).toEqual(['packages/core']);
    expect(normalized.decision).toBe(decision.decision);
  });

  it('marks the open decision stale only when the register shows another revision of it', () => {
    const same = summary(decision.id, { revision: 3, contentHash: decision.contentHash });
    expect(adrIsStale(null, [same])).toBe(false);
    expect(adrIsStale(decision, [same])).toBe(false);
    expect(adrIsStale(decision, [{ ...same, revision: 4 }])).toBe(true);
    expect(adrIsStale(decision, [{ ...same, contentHash: 'c'.repeat(64) }])).toBe(true);
    // Gone from the register (filtered out or paged away) is not a newer revision.
    expect(adrIsStale(decision, [])).toBe(false);
  });

  it('names a decision by its register number when the engine sends one, and finds it by #N', () => {
    expect(adrLabel({ id: decision.id, number: 3 })).toBe('#3');
    expect(adrLabel({ id: decision.id })).toBe('ADR-0123abcd');
    const records = [summary('ADR-1', { number: 1 }), summary('ADR-2', { number: 12 })];
    expect(filterAdrs(records, 'all', '#12').map((r) => r.id)).toEqual(['ADR-2']);
    expect(filterAdrs(records, 'all', '#1').map((r) => r.id)).toEqual(['ADR-1', 'ADR-2']);
  });

  it('shortens generated ids and leaves others as they are', () => {
    expect(adrShortId(decision.id)).toBe('ADR-0123abcd');
    expect(adrShortId('ADR-custom')).toBe('ADR-custom');
  });

  it('writes stored timestamps in the display language and keeps a value that is not a date', () => {
    expect(adrDateTime('2026-11-29T12:00:00Z', 'en-US')).toMatch(/Nov 29, 2026/);
    expect(adrDateTime('not a date', 'en-US')).toBe('not a date');
    expect(adrDateTime('', 'en-US')).toBe('');
  });
});
