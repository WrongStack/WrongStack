import { expect, it } from 'vitest';
import { assessLicense, createLicenseFinding } from '../../src/policy/license.js';

// PyPI and Maven Central publish license names, not only SPDX ids.
it.each([
  'GNU General Public License v3',
  'GNU General Public License v3 or later (GPLv3+)',
  'GNU GENERAL PUBLIC LICENSE Version 2, June 1991',
  'GNU Affero General Public License v3',
  'General Public License',
])('does not call "%s" safe for closed source', (name) => {
  expect(assessLicense(name)).toMatchObject({
    category: 'strong_copyleft',
    isCommercialSafe: false,
  });
  expect(createLicenseFinding('d', 'pkg', name)?.action).toBe('investigate');
});

it.each([
  'GNU Lesser General Public License v2.1',
  'GNU Lesser General Public License v3 or later',
  'GNU Library General Public License',
  'GNU Library or Lesser General Public License (LGPL)',
])('keeps "%s" weak copyleft', (name) => {
  expect(assessLicense(name).category).toBe('weak_copyleft');
});

it.each([
  'CC-BY-NC-3.0',
  'CC-BY-NC-ND-4.0',
  'CC-BY-NC-SA-2.5',
  'PolyForm-Noncommercial-1.0.0',
  'Elastic-2.0',
  'MIT AND CC-BY-NC-ND-4.0',
])('reports the restriction of %s', (id) => {
  expect(assessLicense(id)).toMatchObject({ category: 'restrictive', isCommercialSafe: false });
});

it('leaves licenses without that restriction alone', () => {
  for (const id of ['CC-BY-4.0', 'CC-BY-SA-4.0', 'Mozilla Public License 2.0'])
    expect(assessLicense(id).category, id).toBe('unknown');
});
