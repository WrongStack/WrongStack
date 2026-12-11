import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseAdrMarkdown } from '../src/portable-commands/adr-docs-import.js';

/**
 * Pins the ADR conventions written in docs/README.md ("Writing an ADR") against the hand-written
 * files in docs/adr/. Files generated from the register carry a `<!-- wrongstack-adr ... -->`
 * marker and follow their own template, so they are left to adr-docs.test.ts.
 */
const ADR_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../docs/adr');

const handWritten = readdirSync(ADR_DIR)
  .filter((name) => name.endsWith('.md') && name !== 'README.md')
  .map((name) => ({ name, text: readFileSync(path.join(ADR_DIR, name), 'utf8') }))
  .filter(({ text }) => !text.includes('<!-- wrongstack-adr'));

/** Lines outside fenced code, so an example heading inside a code block is not judged. */
function proseLines(text: string): string[] {
  const out: string[] = [];
  let fence: string | undefined;
  for (const line of text.replace(/\r\n?/g, '\n').split('\n')) {
    const marker = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
    if (marker && (!fence || marker.startsWith(fence))) {
      fence = fence ? undefined : marker;
      continue;
    }
    if (!fence) out.push(line);
  }
  return out;
}

/** Letters outside A-Z: a heading or field name written in another language. */
const nonEnglishLetters = (value: string) =>
  [...value.replace(/`[^`]*`/g, '')].filter((ch) => /\p{L}/u.test(ch) && !/[A-Za-z]/.test(ch));

describe('docs/adr conventions', () => {
  it('has hand-written ADRs to check', () => {
    expect(handWritten.length).toBeGreaterThan(0);
  });

  it('names each file adr-NNN-<ascii-kebab-slug>.md with a number used once', () => {
    const numbers = handWritten.map(({ name }) => {
      expect(name).toMatch(/^adr-\d{3}-[a-z0-9]+(-[a-z0-9]+)*\.md$/);
      return name.slice(4, 7);
    });
    expect(new Set(numbers).size).toBe(numbers.length);
  });

  it.each(handWritten)('$name: H1 carries the prefix and the file number', ({ name, text }) => {
    const h1 = text.split(/\r?\n/, 1)[0] ?? '';
    const match = /^# Architecture Decision Record — (\d{3}): \S/.exec(h1);
    expect(match?.[1], h1).toBe(name.slice(4, 7));
  });

  it.each(handWritten)('$name: metadata has a Date and a known Status', ({ text }) => {
    const lines = proseLines(text);
    const cell = (field: string) =>
      lines
        .map((line) => new RegExp(`^\\|\\s*\\*\\*${field}\\*\\*\\s*\\|\\s*(.+?)\\s*\\|`).exec(line))
        .find(Boolean)?.[1];
    expect(cell('Date')).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(cell('Status')).toMatch(/^(Proposed|Accepted|Rejected|Superseded)\b/);
  });

  it.each(handWritten)('$name: headings and field names are in English', ({ text }) => {
    const lines = proseLines(text);
    const labels = [
      ...lines.filter((line) => /^#{1,6} /.test(line)),
      ...lines.map((line) => /^\|\s*\*\*(.+?)\*\*\s*\|/.exec(line)?.[1]).filter(Boolean),
    ] as string[];
    for (const label of labels) expect(nonEnglishLetters(label), label).toEqual([]);
  });

  it.each(handWritten)(
    '$name: has the Context and Decision sections the importer needs',
    ({ name, text }) => {
      const parsed = parseAdrMarkdown(text, `docs/adr/${name}`);
      expect(parsed.reason).toBeUndefined();
      expect(parsed.title).not.toMatch(/^Architecture Decision Record/);
    },
  );
});
