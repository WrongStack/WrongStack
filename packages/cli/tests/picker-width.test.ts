import { stripVTControlCharacters } from 'node:util';
import { expect, it, vi } from 'vitest';
import { renderLiveModelList } from '../src/picker-model-picker.js';
import { renderLiveProviderList } from '../src/picker-provider-list.js';
import { boxBottom, boxDivider, boxRow, boxTop, padVisible } from '../src/picker-ui.js';

it('keeps the active end of long filters visible', () => {
  const query = '界'.repeat(100) + 'xyz';
  for (const frame of [
    renderLiveProviderList(query, [], 0),
    renderLiveModelList(query, [], 0, 'Models'),
  ]) {
    expect(stripVTControlCharacters(frame)).toContain('xyz▏');
  }
});

it('pads by terminal columns and never splits a visible character', () => {
  expect(padVisible('界', 3)).toBe('界 ');
  expect(padVisible('e\u0301', 2)).toBe('e\u0301 ');
  expect(padVisible('a😃xyz', 3)).toBe('a… ');
  expect(padVisible('abc', 0)).toBe('');
});

it.each([24, 48, 80])('fits all frame rows into %i columns', (columns) => {
  const out = Object.create(process.stdout, { columns: { value: columns } });
  const spy = vi.spyOn(process, 'stdout', 'get').mockReturnValue(out);
  try {
    const rows = [
      boxTop('A long provider title '.repeat(5)),
      boxRow('abc'),
      boxDivider(),
      boxBottom(),
    ];
    for (const row of rows) expect(stripVTControlCharacters(row)).toHaveLength(columns);
  } finally {
    spy.mockRestore();
  }
});
