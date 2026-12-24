import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';

const src = path.resolve(import.meta.dirname, '../src');
const locales = readdirSync(path.join(src, 'locales'));

/** `t('key', { …, defaultValue: 'English' })` calls of components that read the desktop catalog. */
function defaultTexts(): Map<string, string> {
  const found = new Map<string, string>();
  for (const file of readdirSync(src, { recursive: true, encoding: 'utf8' })) {
    if (!/\.tsx?$/.test(file)) continue;
    const text = readFileSync(path.join(src, file), 'utf8');
    if (!text.includes('useDesktopText')) continue;
    for (const [, key, options] of text.matchAll(
      /\bt\(\s*'([\w.-]+)',\s*\{([^;]*?)\}\s*,?\s*\)/g,
    )) {
      const value = /defaultValue:\s*(?:'([^']*)'|"([^"]*)")/.exec(options!);
      if (value) found.set(key!, value[1] ?? value[2]!);
    }
  }
  return found;
}

const read = (catalog: unknown, key: string) =>
  key.split('.').reduce<unknown>((at, part) => (at as Record<string, unknown>)?.[part], catalog);

it('has every text with an English default in all display languages', () => {
  const texts = defaultTexts();
  expect(texts.size).toBeGreaterThan(30);
  const missing: string[] = [];
  for (const locale of locales) {
    const file = path.join(src, 'locales', locale, 'desktop.json');
    const catalog: unknown = JSON.parse(readFileSync(file, 'utf8'));
    for (const [key, english] of texts) {
      const value = read(catalog, key);
      if (typeof value !== 'string' || !value) missing.push(`${locale}: ${key}`);
      else if (locale === 'en') expect(value, key).toBe(english);
      else
        for (const [slot] of english.matchAll(/\{\{\w+\}\}/g))
          expect(value, `${locale}: ${key}`).toContain(slot);
    }
  }
  expect(missing).toEqual([]);
});
