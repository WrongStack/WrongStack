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
  'aws',
  'block',
  'brave-search',
  'docker',
  'everart',
  'fetch',
  'github',
  'gitlab',
  'google-maps',
  'minimax-vision',
  'postgres',
  'puppeteer',
  'sentry',
  'sequential-thinking',
  'slack',
  'ssh',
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

  it.each(['filesystem', 'memory', 'git', 'sqlite', 'playwright', 'zai-vision'])(
    '%s stays pinned to an exact version',
    (name) => {
      expect(hits.find((hit) => hit.name === name)?.pin).toBe('pinned');
    },
  );
});
