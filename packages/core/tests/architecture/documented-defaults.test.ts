import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CONFIG_BEHAVIOR_DEFAULTS as defaults } from '../../src/storage/config-loader/defaults.js';

function documented(file: string, key: string, column: number) {
  const text = readFileSync(new URL('../../../../docs/' + file, import.meta.url), 'utf8');
  const header = column === 2 ? '| Setting | Fresh profile |' : '| Field | Type | Default |';
  const table = text.split(header)[1]?.split(/\r?\n\r?\n/)[0];
  const rows =
    table
      ?.split('\n')
      .map((line) => line.split('|'))
      .filter((cells) => cells[1]?.trim() === '`' + key + '`') ?? [];
  expect(rows, file + ': expected a unique row for ' + key).toHaveLength(1);
  return rows[0]?.[column]?.trim();
}

describe('published fresh-profile defaults', () => {
  it.each([
    ['yolo', defaults.yolo],
    ['autonomy.defaultMode', defaults.autonomy?.defaultMode],
    ['tools.restrictToProjectRoot', defaults.tools.restrictToProjectRoot],
  ] as const)('matches the permission guide for %s', (key, value) => {
    expect(documented('yolo-mode.md', key, 2)).toBe('`' + value + '`');
  });

  it('matches the configuration reference for auto-approval', () => {
    expect(documented('configuration.md', 'yolo', 3)).toBe('`' + defaults.yolo + '`');
  });
});
