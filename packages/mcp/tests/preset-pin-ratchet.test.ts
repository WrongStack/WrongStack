import { allServers } from '@wrongstack/core/infrastructure';
import { describe, expect, it } from 'vitest';
import { searchMcpPresets } from '../src/preset-search.js';

/**
 * Ratchet on the bundled presets' supply-chain pinning (ADR-005).
 *
 * A preset that runs `npx -y <pkg>` or `uvx <pkg>` with no exact version
 * re-resolves the package on every start, so the code that runs can change
 * with no change to the preset. This list may only SHRINK: pin a preset, then
 * delete it here. A new preset must be pinned (or be remote/local) to land.
 */
const KNOWN_UNPINNED = [
  // Every package below is deprecated or archived on its registry, so there is
  // no maintained version to pin. They are replace-or-remove decisions
  // (ADR-005), not pin candidates.
  'block',
  'brave-search',
  'everart',
  'github',
  'gitlab',
  'google-maps',
  'postgres',
  'puppeteer',
  'slack',
];

describe('bundled MCP preset pinning ratchet', () => {
  const hits = searchMcpPresets(allServers(), '');

  it('has exactly the known unpinned presets', () => {
    const unpinned = hits
      .filter((hit) => hit.pin === 'unpinned')
      .map((hit) => hit.name)
      .sort();
    expect(unpinned).toEqual([...KNOWN_UNPINNED].sort());
  });

  it.each([
    'aws',
    'docker',
    'fetch',
    'filesystem',
    'git',
    'memory',
    'minimax-vision',
    'playwright',
    'sentry',
    'sequential-thinking',
    'sqlite',
    'ssh',
    'zai-vision',
  ])('%s stays pinned to an exact version', (name) => {
    expect(hits.find((hit) => hit.name === name)?.pin).toBe('pinned');
  });
});
