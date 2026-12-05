import { render } from 'ink-testing-library';
import React from 'react';
import { describe, expect, it } from 'vitest';
import { HelpOverlay, helpSections } from '../src/components/help-overlay.js';
import { renderRealTty, settle } from './helpers/real-tty.js';

describe('helpSections', () => {
  it('returns all sections with entries', () => {
    const sections = helpSections();
    expect(sections.length).toBeGreaterThanOrEqual(5);
    const titles = sections.map((s) => s.title);
    expect(titles).toContain('Navigation');
    expect(titles).toContain('Monitors');
    expect(titles).toContain('Editing');
    expect(titles).toContain('Commands');
    expect(titles).toContain('Settings');
    expect(titles).toContain('Tool Colors');
  });

  it('Navigation section has arrow key entries', () => {
    const sections = helpSections();
    const nav = sections.find((s) => s.title === 'Navigation')!;
    expect(nav.entries.length).toBeGreaterThanOrEqual(2);
    expect(nav.entries.some((e) => e.keys.includes('↑'))).toBe(true);
  });

  it('Monitors section has Esc entry', () => {
    const sections = helpSections();
    const monitors = sections.find((s) => s.title === 'Monitors')!;
    expect(monitors.entries.some((e) => e.keys === 'Esc')).toBe(true);
  });

  it('Editing section has Enter and other keys', () => {
    const sections = helpSections();
    const editing = sections.find((s) => s.title === 'Editing')!;
    expect(editing.entries.length).toBeGreaterThan(3);
    expect(editing.entries.some((e) => e.keys === 'Enter')).toBe(true);
  });

  it('Commands section has /help entry', () => {
    const sections = helpSections();
    const cmds = sections.find((s) => s.title === 'Commands')!;
    expect(cmds.entries.some((e) => e.keys === '/help')).toBe(true);
  });

  it('Settings section has many entries', () => {
    const sections = helpSections();
    const settings = sections.find((s) => s.title === 'Settings')!;
    expect(settings.entries.length).toBeGreaterThan(10);
  });

  it('Tool Colors section has legend entries', () => {
    const sections = helpSections();
    const tools = sections.find((s) => s.title === 'Tool Colors')!;
    expect(tools.entries.length).toBeGreaterThan(20);
    expect(tools.entries.some((e) => e.keys.includes('read/write'))).toBe(true);
    expect(tools.entries.some((e) => e.keys.includes('terminal'))).toBe(true);
  });
});

describe('HelpOverlay', () => {
  it('finds shortcuts from other tabs and returns to the current tab on Escape', async () => {
    const view = renderRealTty(React.createElement(HelpOverlay), { columns: 60, rows: 14 });
    try {
      await settle();
      view.stdin.write('/');
      await settle();
      view.stdin.write('paste');
      await settle();
      expect(view.lastFrame()).toContain('Find help');
      expect(view.lastFrame()).toContain('Ctrl+V');
      view.stdin.write('zzzz');
      await settle();
      expect(view.lastFrame()).toContain('No matching shortcuts');
      view.stdin.write('\x1b');
      await settle();
      expect(view.lastFrame()).toContain('[Start]');
    } finally {
      view.unmount();
    }
  });

  it('renders the header title', () => {
    const view = render(React.createElement(HelpOverlay));
    const frame = view.lastFrame() ?? '';
    expect(frame).toContain('Help');
    expect(frame).toContain('Esc close');
    view.unmount();
  });

  it('starts with everyday actions and keeps reference entries in other tabs', () => {
    const view = render(React.createElement(HelpOverlay));
    const frame = view.lastFrame() ?? '';
    expect(frame).toContain('[Start]');
    expect(frame).toContain('Send a message');
    expect(frame).toContain('Find and run a command');
    expect(frame).toContain('Choose workflow tags');
    expect(frame).not.toContain('Tool Colors');
    view.unmount();
  });

  it('keeps the overlay within the fallback terminal height', () => {
    const view = render(React.createElement(HelpOverlay));
    const lines = (view.lastFrame() ?? '').split('\n');
    expect(lines.length).toBeLessThanOrEqual(24);
    view.unmount();
  });

  it('opens the reference tab with the arrow keys', async () => {
    const view = render(React.createElement(HelpOverlay));
    view.stdin.write('\x1b[C');
    await new Promise((resolve) => setImmediate(resolve));
    view.stdin.write('\x1b[C');
    await new Promise((resolve) => setImmediate(resolve));
    const frame = view.lastFrame() ?? '';
    expect(frame).toContain('[Keys]');
    expect(frame).toContain('↑/↓');
    expect(frame).toContain('previous / next input');
    view.unmount();
  });

  it('scrolls to the tool color section via PgDn + down-arrow keys', async () => {
    const view = render(React.createElement(HelpOverlay));
    // Page past the end (clamped), then step with ↓ at the bottom. 100 single
    // ↓ re-renders took ~16 s alone and timed out under a loaded coverage run.
    const press = async (seq: string, times: number) => {
      for (let i = 0; i < times; i++) {
        view.stdin.write(seq);
        await new Promise((resolve) => setImmediate(resolve));
      }
    };
    await press('\x1b[D', 1);
    await press('\x1b[6~', 12);
    await press('\x1b[B', 3);
    const frame = view.lastFrame() ?? '';
    // At the exact bottom the section header AND the earliest pair rows are
    // above the fold; the bottom-most pair row + the 'N more' indicator are
    // the only assertions stable across window-size changes.
    expect(frame).toContain('tool_use');
    expect(frame).toContain('tool chain');
    // Match the indicator line itself — a bare '↑' also matches the header's
    // '↑/↓ scroll' hint and would pass even if the indicator went missing.
    expect(frame).toMatch(/↑ \d+ more/);
    expect(frame).toContain('more');
    view.unmount();
  });

  it('renders without crashing for any terminal width', () => {
    const view = render(React.createElement(HelpOverlay));
    expect(view.lastFrame()?.length).toBeGreaterThan(50);
    view.unmount();
  });

  it('keeps the title and close hint on one header row at 52 columns', async () => {
    const view = renderRealTty(React.createElement(HelpOverlay), { columns: 52, rows: 24 });
    try {
      await settle();
      const lines = view.lines().filter((line) => line.trim() !== '');
      const titleRow = lines.findIndex((line) => line.includes('Help'));
      const hintRow = lines.findIndex((line) => line.includes('Esc close'));
      expect(titleRow).toBeGreaterThanOrEqual(0);
      expect(hintRow).toBe(titleRow);
      expect(lines.length).toBeLessThanOrEqual(24);
    } finally {
      view.unmount();
    }
  });
});
