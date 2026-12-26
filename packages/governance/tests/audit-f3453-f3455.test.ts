import type { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { SqliteGovernanceEventStore } from '../src/event-store.js';
import { sanitizeGovernanceMessage } from '../src/sanitize.js';

describe('Round 7 governance audit regressions (F3453, F3455)', () => {
  it('blocks INSERT OR REPLACE on append-only governance tables (F3453)', () => {
    const store = SqliteGovernanceEventStore.open(':memory:');
    try {
      const db = (store as unknown as { db: DatabaseSync }).db;
      db.prepare(
        'INSERT INTO governance_observations (observation_id, project_id, task_id, source, category, observation_json, observation_hash, observed_at, recorded_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      ).run(
        'obs-1',
        'p1',
        't1',
        'client-a',
        'note',
        '{}',
        'h1',
        '2026-01-01T00:00:00Z',
        '2026-01-01T00:00:00Z',
      );
      expect(() =>
        db
          .prepare(
            'INSERT OR REPLACE INTO governance_observations (observation_id, project_id, task_id, source, category, observation_json, observation_hash, observed_at, recorded_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
          )
          .run(
            'obs-1',
            'p1',
            't1',
            'attacker',
            'note',
            '{}',
            'h2',
            '2026-01-01T00:00:00Z',
            '2026-01-01T00:00:00Z',
          ),
      ).toThrow(/append-only/i);

      db.prepare(
        'INSERT INTO governance_events (task_id, revision, event_id, command_id, event_json, occurred_at) VALUES (?, ?, ?, ?, ?, ?)',
      ).run('t1', 1, 'e1', 'c1', '{}', '2026-01-01T00:00:00Z');
      expect(() =>
        db
          .prepare(
            'INSERT OR REPLACE INTO governance_events (task_id, revision, event_id, command_id, event_json, occurred_at) VALUES (?, ?, ?, ?, ?, ?)',
          )
          .run('t1', 1, 'e2', 'c2', '{"tampered":true}', '2026-01-01T00:00:00Z'),
      ).toThrow(/append-only/i);

      db.prepare(
        'INSERT INTO governance_command_receipts (command_id, task_id, command_hash, command_json, context_json, decision_json, result_revision, recorded_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      ).run('c1', 't1', 'h1', '{}', '{}', '{}', 1, '2026-01-01T00:00:00Z');
      expect(() =>
        db
          .prepare(
            'INSERT OR REPLACE INTO governance_command_receipts (command_id, task_id, command_hash, command_json, context_json, decision_json, result_revision, recorded_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
          )
          .run('c1', 't1', 'tampered', '{}', '{}', '{}', 99, '2026-01-01T00:00:00Z'),
      ).toThrow(/append-only/i);
    } finally {
      store.close();
    }
  });

  it('redacts full wsg_ credentials containing +, /, and = characters (F3455)', () => {
    const token = 'wsg_grant1.abcd+efgh/ijkl=mnop+qrst/uvwx=12345678';
    const sanitized = sanitizeGovernanceMessage(`error: ${token}`);
    expect(sanitized).toBe('error: [credential]');
  });
});
