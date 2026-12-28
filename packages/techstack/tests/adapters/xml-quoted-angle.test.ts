import { expect, it } from 'vitest';
import { xmlTagValue } from '../../src/adapters/parse-utils.js';

it.each(['hint=">"', "hint='>'", 'hint="a > b" other="x"'])(
  'reads tag values after quoted attribute %s',
  (attributes) => {
    expect(xmlTagValue(`<Version ${attributes}>1.2.3</Version>`, 'Version')).toBe('1.2.3');
  },
);
