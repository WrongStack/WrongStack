import { DatabaseSync } from 'node:sqlite';
import { expect, it } from 'vitest';
import { LANG_FAMILY_ENTRIES } from '../src/languages.js';
import { seedLangFamilies } from '../src/writer-init.js';
import { LANG_FAMILY_TABLE_SQL, LANG_FAMILY_WILDCARD } from '../src/writer-schema.js';

it('seeds the language catalog atomically and does not rewrite it on every engine boot', () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(LANG_FAMILY_TABLE_SQL);
    const seed = () => seedLangFamilies((sql) => db.prepare(sql));
    const changes = () => db.prepare('SELECT total_changes() AS n').get()?.['n'];
    seed();
    const count = LANG_FAMILY_ENTRIES.length + 1;
    expect(changes()).toBe(count);
    expect(db.prepare("SELECT family FROM lang_family WHERE lang = ''").get()?.['family']).toBe(
      LANG_FAMILY_WILDCARD,
    );
    seed();
    expect(changes()).toBe(count);
    db.exec("UPDATE lang_family SET family = 'old' WHERE lang = ''");
    seed();
    expect(changes()).toBe(count + 2);
  } finally {
    db.close();
  }
});
