import { describe, expect, it } from 'vitest';
import { parseSymbols } from '../src/yaml-parser.js';

const symbolNames = (content: string): string[] =>
  parseSymbols({ file: 'fixture.yaml', content, lang: 'yaml' }).symbols.map(
    (symbol) => symbol.name,
  );

describe('yaml block scalars', () => {
  it('keeps a sibling key that follows a list-item block scalar', () => {
    // The block scalar header is the FIRST key of the list item, so its body is
    // indented past the KEY column. `name` sits at that key column and is YAML
    // structure. Indenting the body scan from the dash instead put `name` above
    // the threshold, so it was swallowed as scalar text and never indexed.
    const names = symbolNames(
      ['steps:', '  - run: |', '      echo hello', '    name: Test', ''].join('\n'),
    );

    expect(names).toContain('run');
    expect(names).toContain('name');
  });

  it('indexes structure after a block scalar whose key is on its own line', () => {
    const names = symbolNames(['job:', '  run: |', '    echo hi', '  name: Test', ''].join('\n'));

    expect(names).toContain('run');
    expect(names).toContain('name');
  });

  it('does not emit symbols for text inside a block scalar', () => {
    const names = symbolNames(
      ['deploy:', '  script: |', '    # install', '    install: true', '    echo done', ''].join(
        '\n',
      ),
    );

    expect(names).toContain('deploy');
    expect(names).toContain('script');
    // `install:` is scalar TEXT, not a mapping key.
    expect(names).not.toContain('install');
  });

  it('keeps a bare list-item block scalar body out of the symbol list', () => {
    const names = symbolNames(['jobs:', '  - |', '      echo hi', '    echo again', ''].join('\n'));

    expect(names).toContain('jobs');
    expect(names).not.toContain('echo');
  });
});
