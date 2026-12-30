import { describe, expect, it } from 'vitest';
import { readFindings } from '../src/scan-parts.js';

describe('scan-parts open list depth underflow regression', () => {
  it('does not drop subsequent objects after a stray closing brace', () => {
    const res = readFindings('[{"title":"a"}}, {"title":"b"}', true);
    expect(res.items).toEqual([{ title: 'a' }, { title: 'b' }]);
  });
});
