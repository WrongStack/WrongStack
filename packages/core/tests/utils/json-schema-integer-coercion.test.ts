import { expect, it } from 'vitest';
import { coerceAgainstSchema } from '../../src/utils/json-schema-validate.js';

it.each(['9007199254740993', '-9007199254740993', '9.007199254740993e15'])(
  'leaves unsafe integer coercion %s for validation instead of rounding it',
  (value) => {
    expect(coerceAgainstSchema(value, { type: 'integer' })).toEqual({ value, changed: false });
  },
);

it.each([
  '42.000000000000001',
  '9007199254740990.5',
  '-1.0000000000000001',
  '1e-400',
  '42000000000000001e-15',
])('does not turn a non-integral decimal %s into a rounded tool argument', (row) => {
  const input = { row };
  const schema = { type: 'object', properties: { row: { type: 'integer' } } };
  expect(coerceAgainstSchema(input, schema)).toEqual({ value: input, changed: false });
});

it('still coerces fractions for a number schema', () => {
  expect(coerceAgainstSchema('42.5', { type: 'number' })).toEqual({ value: 42.5, changed: true });
});

it.each([
  '9007199254740991',
  '-9007199254740991',
  '42',
  '1e3',
  '42.0',
  '420e-1',
  '-4.20E+1',
  '.5e1',
  '0e-400',
])('keeps safe integer coercion %s', (value) => {
  expect(coerceAgainstSchema(value, { type: 'integer' })).toEqual({
    value: Number(value),
    changed: true,
  });
});
