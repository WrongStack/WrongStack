import { beforeEach, expect, it, vi } from 'vitest';

// A SQLite that refuses the switch to WAL a given number of times, as it does without
// waiting when several processes open a new database together.
const refusal = vi.hoisted(() => ({ times: 0, message: '', switches: 0 }));
vi.mock('@wrongstack/persistence', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@wrongstack/persistence')>();
  return {
    ...actual,
    loadRuntimeDatabaseSync: () => {
      const Real = actual.loadRuntimeDatabaseSync();
      // A function, not a subclass: on Bun the constructor returns its own adapter object.
      return function Database(path: string) {
        const db = new Real(path);
        const exec = db.exec.bind(db);
        db.exec = (sql) => {
          if (sql.includes('journal_mode') && ++refusal.switches <= refusal.times)
            throw new Error(refusal.message);
          exec(sql);
        };
        return db;
      };
    },
  };
});

import { TechStackStore } from '../../src/store/sqlite.js';

const open = () => new TechStackStore({ projectSlug: 'x', dbPath: ':memory:' });
beforeEach(() => {
  refusal.switches = 0;
});

it('asks again while another process does the switch', () => {
  Object.assign(refusal, { times: 3, message: 'database is locked' });
  const store = open();
  expect(store.listJobs('p')).toEqual([]);
  expect(refusal.switches).toBe(4);
  store.close();
});

it('reports any other failure at once', () => {
  Object.assign(refusal, { times: 1, message: 'disk I/O error' });
  expect(open).toThrow('disk I/O error');
  expect(refusal.switches).toBe(1);
});
