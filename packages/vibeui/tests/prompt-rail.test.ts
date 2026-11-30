/**
 * @vitest-environment jsdom
 */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConversationPromptRail } from '../src/components/prompt-rail';
import { promptAtLine, promptPreview, promptRailEntries } from '../src/lib/prompt-rail';

describe('prompt rail model', () => {
  it('lists the reader prompts on one line each', () => {
    const entries = promptRailEntries([
      { id: 'u1', role: 'user', text: 'fix   the\nbuild' },
      { id: 'a1', role: 'assistant', text: 'done' },
      { id: 'u2', role: 'user', text: '' },
    ]);
    expect(entries).toEqual([
      { key: 'u1', target: 0, preview: 'fix the build' },
      { key: 'u2', target: 2, preview: '' },
    ]);
    expect(promptPreview('b'.repeat(300), 12)).toBe(`${'b'.repeat(11)}…`);
  });

  it('marks the last prompt that has reached the reading line', () => {
    expect(promptAtLine([-400, 50, 900], 100, false)).toBe(1);
    expect(promptAtLine([150, 900], 100, false)).toBe(-1);
    expect(promptAtLine([undefined, 50], 100, false)).toBe(1);
    expect(promptAtLine([-400, 50, 900], 100, true)).toBe(2);
  });
});

describe('ConversationPromptRail', () => {
  let root: Root;
  let area: HTMLDivElement;
  let scroller: HTMLElement;
  const tops: Record<string, number> = { u1: -300, u2: 10, u3: 700 };

  beforeEach(() => {
    area = document.createElement('div');
    scroller = document.createElement('main');
    for (const id of Object.keys(tops)) {
      const article = document.createElement('article');
      article.id = `chat-${id}`;
      article.getBoundingClientRect = () => ({ top: tops[id] }) as DOMRect;
      scroller.appendChild(article);
    }
    scroller.getBoundingClientRect = () => ({ top: 0 }) as DOMRect;
    Object.defineProperties(scroller, {
      scrollHeight: { value: 2000 },
      clientHeight: { value: 600 },
    });
    area.appendChild(scroller);
    document.body.appendChild(area);
    // The rail renders beside the scroller, as in .conversation-area.
    const mount = document.createElement('div');
    area.appendChild(mount);
    root = createRoot(mount);
  });
  afterEach(() => {
    act(() => root.unmount());
    area.remove();
  });

  it('marks the prompt being read and jumps to the chosen one', async () => {
    const onJump = vi.fn();
    await act(async () => {
      root.render(
        createElement(ConversationPromptRail, {
          messages: [
            { id: 'u1', role: 'user', text: 'first' },
            { id: 'a1', role: 'assistant', text: 'answer' },
            { id: 'u2', role: 'user', text: 'second' },
            { id: 'u3', role: 'user', text: 'third' },
          ],
          scroller: { current: scroller },
          onJump,
        }),
      );
    });
    await act(async () => {
      await new Promise((done) => requestAnimationFrame(done));
    });
    const ticks = Array.from(area.querySelectorAll<HTMLButtonElement>('.prompt-rail-tick'));
    expect(
      ticks.map((tick) => [tick.getAttribute('aria-label'), tick.getAttribute('aria-description')]),
    ).toEqual([
      ['Prompt 1', 'first'],
      ['Prompt 2', 'second'],
      ['Prompt 3', 'third'],
    ]);
    expect(ticks.map((tick) => tick.getAttribute('aria-current'))).toEqual([
      null,
      'location',
      null,
    ]);
    act(() => ticks[2]!.click());
    expect(onJump).toHaveBeenCalledWith('u3');
  });

  it('keeps a chosen prompt marked when the composer is pressed', async () => {
    await act(async () => {
      root.render(
        createElement(ConversationPromptRail, {
          messages: [
            { id: 'u1', role: 'user', text: 'first' },
            { id: 'a1', role: 'assistant', text: 'answer' },
            { id: 'u2', role: 'user', text: 'second' },
            { id: 'u3', role: 'user', text: 'third' },
          ],
          scroller: { current: scroller },
          onJump: () => {},
        }),
      );
    });
    await act(async () => {
      await new Promise((done) => requestAnimationFrame(done));
    });
    const ticks = Array.from(area.querySelectorAll<HTMLButtonElement>('.prompt-rail-tick'));
    act(() => ticks[0]!.click());
    expect(ticks[0]!.getAttribute('aria-current')).toBe('location');
    const host = area.querySelector('nav')!.parentElement!;
    const composer = document.createElement('textarea');
    host.appendChild(composer);
    await act(async () => {
      composer.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      await new Promise((done) => requestAnimationFrame(done));
    });
    expect(ticks[0]!.getAttribute('aria-current')).toBe('location');
  });
});
