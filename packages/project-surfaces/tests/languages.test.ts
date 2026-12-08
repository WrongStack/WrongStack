import { describe, expect, it } from 'vitest';
import { LANGUAGES, normalizeLocale, SUPPORTED_LNGS } from '../src/lib/languages';

describe('display languages', () => {
  it('registers both Chinese catalogs with endonyms', () => {
    expect(SUPPORTED_LNGS).toContain('zh-CN');
    expect(SUPPORTED_LNGS).toContain('zh-TW');
    expect(LANGUAGES).toEqual(
      expect.arrayContaining([
        { code: 'zh-CN', name: '简体中文' },
        { code: 'zh-TW', name: '繁體中文' },
      ]),
    );
  });

  it.each([
    ['zh', 'zh-CN'],
    ['zh-cn', 'zh-CN'],
    ['ZH-SG', 'zh-CN'],
    ['zh-Hans', 'zh-CN'],
    ['zh-Hans-US', 'zh-CN'],
    ['zh_CN', 'zh-CN'],
    ['zh-MY', 'zh-CN'],
    ['zh_Hans_TW', 'zh-CN'],
    ['zh-tw', 'zh-TW'],
    ['ZH-HK', 'zh-TW'],
    ['zh-mo', 'zh-TW'],
    ['zh-Hant', 'zh-TW'],
    ['zh-Hant-CN', 'zh-TW'],
    ['zh_TW', 'zh-TW'],
    ['zh_Hant_CN', 'zh-TW'],
    ['pt-br', 'pt-BR'],
    ['PT-BR', 'pt-BR'],
  ])('normalizes %s to %s', (input, expected) => {
    expect(normalizeLocale(input)).toBe(expected);
  });
});
