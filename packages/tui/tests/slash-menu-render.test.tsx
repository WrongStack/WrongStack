import { render } from 'ink-testing-library';
import React from 'react';
import { describe, expect, it } from 'vitest';
import type { SlashCommandMatch } from '../src/app-state.js';
import { SlashMenu } from '../src/components/slash-menu.js';

function command(overrides: Partial<SlashCommandMatch> = {}): SlashCommandMatch {
  return {
    name: '/help',
    description: 'Show help.',
    category: 'App',
    isBuiltin: true,
    ...overrides,
  };
}

describe('SlashMenu rendering', () => {
  it('renders command palette chrome with query and selection metadata', () => {
    const { lastFrame, unmount } = render(
      React.createElement(SlashMenu, {
        query: 'he',
        matches: [
          command(),
          command({ name: '/history', description: 'Show history.', matchedAlias: 'h' }),
        ],
        selected: 1,
      }),
    );

    const frame = lastFrame() ?? '';
    expect(frame).toContain('Commands');
    expect(frame).toContain('/he');
    expect(frame).toContain('(2/2)');
    expect(frame).not.toContain('Type to find a command.');
    expect(frame.split('\n').find((line) => line.includes('› /history'))).not.toContain('alias /h');
    expect(frame).toContain('alias /h · Show history.');
    expect(frame.match(/\/history/gu)).toHaveLength(1);
    expect(frame).toContain('↑↓ · Enter run · Tab fill · Esc close');
    unmount();
  });

  it('renders a clearer empty state inside the framed palette', () => {
    const { lastFrame, unmount } = render(
      React.createElement(SlashMenu, {
        query: 'missing',
        matches: [],
        selected: 0,
      }),
    );

    const frame = lastFrame() ?? '';
    expect(frame).toContain('Commands');
    expect(frame).toContain('/missing');
    expect(frame).toContain('(no matches)');
    expect(frame).toContain('No matching commands');
    unmount();
  });
});
