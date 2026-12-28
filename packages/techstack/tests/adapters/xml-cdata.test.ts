import { expect, it } from 'vitest';
import { xmlTagValue } from '../../src/adapters/parse-utils.js';

it.each([
  ['<![CDATA[org.example]]>', 'org.example'],
  ['org.<![CDATA[example]]>', 'org.example'],
  ['<![CDATA[&amp;]]>&amp;', '&amp;&'],
])('reads XML text and CDATA in %s', (body, expected) => {
  expect(xmlTagValue(`<groupId>${body}</groupId>`, 'groupId')).toBe(expected);
});
