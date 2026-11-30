import { describe, expect, it } from 'vitest';
import { byteText, durationText, markdownExcerpt } from '../src/engine-values';

describe('engine values in words', () => {
  it('reads Markdown as one line of plain text for previews', () => {
    expect(
      markdownExcerpt(
        '## Plan\n\n**Ship** the _fix_ now. See [docs](https://x.y/z) and `npm test`.\n\n- one\n- [x] two\n1. three',
      ),
    ).toBe('Plan · Ship the fix now. See docs and npm test. one two three');
    expect(markdownExcerpt('# Investigation\nPlease review.')).toBe(
      'Investigation · Please review.',
    );
    expect(markdownExcerpt('# Done.\nShipped.')).toBe('Done. Shipped.');
    expect(markdownExcerpt('Text\n\n## Trailing')).toBe('Text Trailing');
    expect(markdownExcerpt('## Closed ##\nBody')).toBe('Closed · Body');
    // Long blank runs stay linear and outside the preview window.
    expect(markdownExcerpt(`#${' '.repeat(20_000)}x\n${'\t'.repeat(20_000)}`)).toBe('');
    expect(markdownExcerpt('```ts\nconst a = 1;\n```\nDone.')).toBe('const a = 1; Done.');
    expect(markdownExcerpt('| a | b |\n|---|:-:|\n| 1 | 2 |')).toBe('a b 1 2');
    expect(markdownExcerpt('snake_case_name and 2*3*4 stay')).toBe(
      'snake_case_name and 2*3*4 stay',
    );
    expect(markdownExcerpt('x'.repeat(200), 10)).toBe(`${'x'.repeat(9)}…`);
    expect(markdownExcerpt('## Final Section\n```')).toBe('Final Section');
    expect(markdownExcerpt('Hello world', 0)).toBe('');
  });

  it('keeps a complete emoji when it fits before the ellipsis', () => {
    const prefix = 'a'.repeat(137);
    expect(markdownExcerpt(`${prefix}🚀 continues`, 140)).toBe(`${prefix}🚀…`);
  });

  it('does not display half an emoji at the mailbox preview limit', () => {
    const prefix = 'a'.repeat(138);
    expect(markdownExcerpt(`${prefix}🚀 continues`, 140)).toBe(`${prefix}…`);
  });

  it('does not expose half an emoji at the Markdown source limit', () => {
    const short = 'Ready';
    const body = `${short}${' '.repeat(3999 - short.length)}🚀 continues`;
    expect(markdownExcerpt(body, 140)).toBe(short);
  });

  it('keeps "Label: value" lines apart and leaves wrapped prose joined', () => {
    expect(markdownExcerpt('Manifest: package.json\nFile: package.json\nEvent: change')).toBe(
      'Manifest: package.json · File: package.json · Event: change',
    );
    expect(markdownExcerpt('Chimera completed with no actionable\nfindings in the diff')).toBe(
      'Chimera completed with no actionable findings in the diff',
    );
    expect(markdownExcerpt('Done.\nNext: ship it')).toBe('Done. Next: ship it');
  });

  it('states sizes in binary units and spans in the largest unit', () => {
    expect(byteText(512, 'en')).toBe('512 B');
    expect(byteText(1024, 'en')).toBe('1 KiB');
    expect(byteText(64 * 1024 * 1024, 'en')).toBe('64 MiB');
    expect(byteText(1536, 'de')).toBe('1,5 KiB');
    expect(byteText(Number.NaN, 'en')).toBe('—');
    expect(byteText(-512, 'en')).toBe('—');
    expect(durationText(600_000, 'en')).toBe('10 min');
    expect(durationText(10_000, 'en')).toBe('10 sec');
  });
});
