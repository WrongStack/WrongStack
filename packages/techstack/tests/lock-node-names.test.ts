import { describe, expect, it } from 'vitest';
import { pnpmNodes, tomlNodes } from '../src/adapters/relationships.js';

describe('lockfile graph nodes', () => {
  it.each([
    ['react-dom@19.1.0(react@19.1.0)', 'react-dom', '19.1.0'],
    [
      "'@radix-ui/react-slot@1.2.0(@types/react@19.1.0)(react@19.1.0)'",
      '@radix-ui/react-slot',
      '1.2.0',
    ],
    ['/react-dom@18.2.0(react@18.2.0)', 'react-dom', '18.2.0'],
  ])('reads the package, not its peer, from pnpm key %s', (key, name, version) => {
    const [node] = pnpmNodes(`snapshots:\n  ${key}:\n    dependencies:\n      scheduler: 0.26.0\n`);
    expect(node).toEqual({ name, version, children: [{ name: 'scheduler', version: '0.26.0' }] });
  });

  it('keeps the uv dependencies that follow one with extras', () => {
    const [node] = tomlNodes(
      '[[package]]\nname = "pytest-cov"\nversion = "6.0.0"\ndependencies = [\n    { name = "coverage", extra = ["toml"] },\n    { name = "pluggy" },\n    { name = "pytest" },\n]\n',
      true,
    );
    expect(node?.children.map((child) => child.name)).toEqual(['coverage', 'pluggy', 'pytest']);
  });
});
