// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, describe, expect, it } from 'vitest';
import { DiffPreview, splitDiffRows } from '../src/DiffPreview';
import { lineDiff } from '../src/file-model';
import { surfaceI18n } from '../src/surface-i18n';

const render = (edit: boolean) =>
  renderToStaticMarkup(
    createElement(DiffPreview, {
      before: 'a\n',
      after: 'b\n',
      path: 'src/app.ts',
      ...(edit
        ? { edit: { command: (async () => ({})) as never, onApplied: () => undefined } }
        : {}),
    }),
  );

describe('editable side-by-side diff', () => {
  afterAll(() => surfaceI18n.changeLanguage('en'));

  it('offers the side-by-side editor only where a change can be written back', () => {
    expect(render(true)).toContain('aria-label="Edit side by side"');
    expect(render(false)).not.toContain('Edit side by side');
    // The read-only unified diff stays the first view.
    expect(render(true)).toContain('diff-line-add');
  });

  it('names the editor in the display language', async () => {
    await surfaceI18n.changeLanguage('de');
    expect(render(true)).toContain('aria-label="Nebeneinander bearbeiten"');
  });
});

describe('side-by-side diff rows', () => {
  it('lays a changed line across one row: HEAD left, working tree right', () => {
    const rows = splitDiffRows(lineDiff('a\nold\nz', 'a\nnew\nz'));
    expect(rows.map((r) => [r.left?.text ?? null, r.right?.text ?? null])).toEqual([
      ['a', 'a'],
      ['old', 'new'],
      ['z', 'z'],
    ]);
    expect(rows[1]).toMatchObject({ left: { oldLine: 2 }, right: { newLine: 2 } });
  });

  it('leaves the shorter side empty when a change adds or removes more lines', () => {
    const rows = splitDiffRows(lineDiff('a\nx\nz', 'a\ny1\ny2\nz'));
    expect(rows.map((r) => [r.left?.text ?? null, r.right?.text ?? null])).toEqual([
      ['a', 'a'],
      ['x', 'y1'],
      [null, 'y2'],
      ['z', 'z'],
    ]);
    expect(splitDiffRows(lineDiff('a\nb', 'a')).at(-1)).toMatchObject({
      left: { text: 'b' },
      right: null,
    });
  });

  it('offers a comment action for each side of a paired change', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    const seen: number[] = [];
    await act(async () =>
      root.render(
        createElement(DiffPreview, {
          before: 'a\nold\nz',
          after: 'intro\na\nnew\nz',
          path: 'x.ts',
          onComment: (line: number) => seen.push(line),
        }),
      ),
    );
    await act(async () =>
      host.querySelector<HTMLButtonElement>('button[aria-label="Side by side diff"]')!.click(),
    );
    const paired = [...host.querySelectorAll('.diff-split-row')].find(
      (row) => row.textContent?.includes('old') && row.textContent?.includes('new'),
    )!;
    const buttons = [...paired.querySelectorAll<HTMLButtonElement>('button.diff-line-comment')];
    expect(buttons).toHaveLength(2);
    for (const button of buttons) await act(async () => button.click());
    expect(seen).toEqual([2, 3]);
    await act(async () => root.unmount());
    host.remove();
  });

  it('renders both halves in the same row once side by side is chosen', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    await act(async () =>
      root.render(
        createElement(DiffPreview, { before: 'a\nold\nz', after: 'a\nnew\nz', path: 'x.ts' }),
      ),
    );
    await act(async () =>
      host.querySelector<HTMLButtonElement>('button[aria-label="Side by side diff"]')!.click(),
    );
    const showAll = [...host.querySelectorAll('button')].find(
      (b) => b.textContent === 'Show entire file',
    );
    if (showAll) await act(async () => showAll.click());
    const changed = [...host.querySelectorAll('.diff-split-row')].find((row) =>
      row.textContent?.includes('old'),
    )!;
    expect(changed.querySelector('.diff-old-cell')?.textContent).toContain('old');
    expect(changed.querySelector('.diff-new-cell')?.textContent).toContain('new');
    expect(host.querySelectorAll('.diff-split-row')).toHaveLength(3);
    await act(async () => root.unmount());
    host.remove();
  });
});
