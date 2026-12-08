/**
 * @vitest-environment jsdom
 */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { referenceMessage } from '../src/composer-resources-model';
import type { ChatMessage } from '../src/engine-state';
import { PromptRail } from '../src/PromptRail';
import {
  type PromptRailEntry,
  promptAt,
  promptPreview,
  promptRailEntries,
  sameEntries,
} from '../src/prompt-rail-model';

const message = (id: string, role: ChatMessage['role'], text: string): ChatMessage => ({
  id,
  role,
  text,
});

describe('prompt rail model', () => {
  it('lists only the reader prompts, at their transcript index, without the file-reference block', () => {
    const entries = promptRailEntries([
      message('u1', 'user', 'first   question\n\nwith lines'),
      message('a1', 'assistant', 'answer'),
      message('u2', 'user', referenceMessage('look at this', [{ path: 'src/a.ts' }], 'D:/repo')),
    ]);
    expect(entries.map((entry) => [entry.key, entry.target])).toEqual([
      ['u1', 0],
      ['u2', 2],
    ]);
    expect(entries[0]?.preview).toBe('first question with lines');
    expect(entries[1]?.preview).toBe('look at this');
  });

  it('cuts a long prompt with an ellipsis', () => {
    const preview = promptPreview('x'.repeat(500), 20);
    expect(preview).toHaveLength(20);
    expect(preview.endsWith('…')).toBe(true);
  });

  it('marks the last prompt at or above the top row, and the newest one at the end', () => {
    const entries = [{ target: 0 }, { target: 4 }, { target: 9 }];
    expect(promptAt(entries, -1, false)).toBe(-1);
    expect(promptAt(entries, 0, false)).toBe(0);
    expect(promptAt(entries, 5, false)).toBe(1);
    expect(promptAt(entries, 9, false)).toBe(2);
    expect(promptAt(entries, 5, true)).toBe(2);
    expect(promptAt([], 5, true)).toBe(-1);
  });

  it('treats an unchanged prompt list as the same rail', () => {
    const a: PromptRailEntry[] = [{ key: 'u1', target: 0, preview: 'p' }];
    expect(sameEntries(a, [{ key: 'u1', target: 0, preview: 'p' }])).toBe(true);
    expect(sameEntries(a, [{ key: 'u1', target: 1, preview: 'p' }])).toBe(false);
    expect(sameEntries(a, [])).toBe(false);
  });
});

describe('PromptRail', () => {
  let root: Root;
  let host: HTMLDivElement;
  const entries: PromptRailEntry[] = [
    { key: 'u1', target: 0, preview: 'first prompt' },
    { key: 'u2', target: 2, preview: '' },
    { key: 'u3', target: 5, preview: 'third prompt' },
  ];
  const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
  const render = async (props: Partial<Parameters<typeof PromptRail>[0]> = {}) => {
    await act(async () => {
      root.render(
        createElement(PromptRail, {
          entries,
          locate: () => 1,
          onJump: () => {},
          label: 'Your prompts',
          tickLabel: (n) => `Prompt ${n}`,
          emptyPreview: 'Attachment only',
          ...props,
        }),
      );
    });
    // Effects commit when the first act settles; the rail reads its position on the next frame.
    await act(async () => {
      await frame();
    });
  };
  const ticks = () => Array.from(host.querySelectorAll<HTMLButtonElement>('.prompt-rail-tick'));

  beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it('draws one labelled tick per prompt and marks the one being read', async () => {
    await render();
    expect(host.querySelector('nav')?.getAttribute('aria-label')).toBe('Your prompts');
    // Short, unique names; the prompt itself is the description.
    expect(
      ticks().map((tick) => [
        tick.getAttribute('aria-label'),
        tick.getAttribute('aria-description'),
      ]),
    ).toEqual([
      ['Prompt 1', 'first prompt'],
      ['Prompt 2', 'Attachment only'],
      ['Prompt 3', 'third prompt'],
    ]);
    expect(ticks().map((tick) => tick.getAttribute('aria-current'))).toEqual([
      null,
      'location',
      null,
    ]);
    // Only the current tick is in the tab order; arrows move between ticks.
    expect(ticks().map((tick) => tick.tabIndex)).toEqual([-1, 0, -1]);
  });

  it('stays hidden for a conversation with a single prompt', async () => {
    await render({ entries: entries.slice(0, 1) });
    expect(host.querySelector('nav')).toBeNull();
  });

  it('jumps to the chosen prompt and shows its text on hover', async () => {
    const onJump = vi.fn();
    await render({ onJump });
    act(() => ticks()[2]!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })));
    expect(host.querySelector('.prompt-rail-tip')?.textContent).toBe('#3third prompt');
    act(() => ticks()[2]!.click());
    expect(onJump).toHaveBeenCalledWith(entries[2]);
    act(() =>
      host.querySelector('nav')!.dispatchEvent(new MouseEvent('mouseout', { bubbles: true })),
    );
    expect(host.querySelector('.prompt-rail-tip')).toBeNull();
  });

  it('follows the reader through scroll events of the box it sits in', async () => {
    let reading = 0;
    await render({ locate: () => reading });
    expect(ticks()[0]!.getAttribute('aria-current')).toBe('location');
    reading = 2;
    await act(async () => {
      host.dispatchEvent(new Event('scroll'));
      await frame();
    });
    expect(ticks()[2]!.getAttribute('aria-current')).toBe('location');
  });

  it('keeps a chosen prompt marked at the end until the reader scrolls themselves', async () => {
    // At the end of the conversation the position alone names the newest prompt.
    await render({ locate: () => 2 });
    act(() => ticks()[1]!.click());
    const scrolled = async () =>
      act(async () => {
        host.dispatchEvent(new Event('scroll'));
        await frame();
      });
    await scrolled();
    expect(ticks()[1]!.getAttribute('aria-current')).toBe('location');
    // Wheel on the rail itself does not count as the reader moving the conversation.
    act(() => {
      host
        .querySelector('.prompt-rail-track')!
        .dispatchEvent(new Event('wheel', { bubbles: true }));
    });
    await scrolled();
    expect(ticks()[1]!.getAttribute('aria-current')).toBe('location');
    act(() => {
      host.dispatchEvent(new Event('wheel'));
    });
    await scrolled();
    expect(ticks()[2]!.getAttribute('aria-current')).toBe('location');
  });

  it('keeps a chosen prompt marked while the composer is typed in or pressed', async () => {
    await render({ locate: () => 2 });
    act(() => ticks()[1]!.click());
    expect(ticks()[1]!.getAttribute('aria-current')).toBe('location');
    // The composer is a field beside the rail inside the same host.
    const composer = document.createElement('textarea');
    host.appendChild(composer);
    await act(async () => {
      composer.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
      await frame();
    });
    expect(ticks()[1]!.getAttribute('aria-current')).toBe('location');
    await act(async () => {
      composer.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      await frame();
    });
    expect(ticks()[1]!.getAttribute('aria-current')).toBe('location');
  });

  it('still releases the chosen prompt on a key or pointer press in the transcript', async () => {
    await render({ locate: () => 2 });
    act(() => ticks()[1]!.click());
    expect(ticks()[1]!.getAttribute('aria-current')).toBe('location');
    await act(async () => {
      const transcript = document.createElement('div');
      transcript.tabIndex = 0;
      host.appendChild(transcript);
      transcript.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
      await frame();
    });
    expect(ticks()[2]!.getAttribute('aria-current')).toBe('location');
    act(() => ticks()[1]!.click());
    expect(ticks()[1]!.getAttribute('aria-current')).toBe('location');
    await act(async () => {
      host
        .querySelector('div[tabindex="0"]')!
        .dispatchEvent(new Event('pointerdown', { bubbles: true }));
      await frame();
    });
    expect(ticks()[2]!.getAttribute('aria-current')).toBe('location');
  });

  it('moves focus between ticks with the arrow keys', async () => {
    await render();
    act(() => ticks()[1]!.focus());
    act(() => {
      ticks()[1]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    });
    expect(document.activeElement).toBe(ticks()[2]);
    act(() => {
      ticks()[2]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
    });
    expect(document.activeElement).toBe(ticks()[0]);
  });
});

describe('prompt rail wording', () => {
  it('names the rail in every desktop language', () => {
    for (const language of ['de', 'en', 'es', 'fr', 'it', 'pt-BR', 'tr', 'zh-CN', 'zh-TW']) {
      const catalog = JSON.parse(
        readFileSync(
          resolve(import.meta.dirname, `../src/locales/${language}/desktop.json`),
          'utf8',
        ),
      ) as { promptRail?: Record<string, string> };
      expect(catalog.promptRail?.label, language).toBeTruthy();
      expect(catalog.promptRail?.attachmentOnly, language).toBeTruthy();
      expect(catalog.promptRail?.tick, language).toMatch(/^[^{}]*\{\{n\}\}[^{}]*$/);
    }
  });
});
