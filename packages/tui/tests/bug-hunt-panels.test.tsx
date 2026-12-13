import { render } from 'ink-testing-library';
import React, { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BugHuntContinuePanel } from '../src/components/bug-hunt-continue-panel.js';
import { BugHuntRunningPanel } from '../src/components/bug-hunt-running-panel.js';
import { Box } from '../src/ink.js';

afterEach(() => {
  vi.useRealTimers();
});

describe('BugHuntRunningPanel', () => {
  it('shows the active hunt, round and stop timing on one line', () => {
    const view = render(
      React.createElement(BugHuntRunningPanel, {
        currentRound: 2,
        totalRounds: 5,
      }),
    );
    const frame = view.lastFrame() ?? '';
    expect(frame).not.toContain('\n');
    expect(frame).toContain('Bug hunting');
    expect(frame).toContain('Round 2/5');
    expect(frame).toContain('/bughunt stop (after this round)');
    view.unmount();
  });

  it('keeps the round and stop command on one narrow line without a total', () => {
    const view = render(
      <Box width={44}>
        <BugHuntRunningPanel currentRound={3} />
      </Box>,
    );
    const frame = view.lastFrame() ?? '';
    expect(frame).not.toContain('\n');
    expect(frame).toContain('Round 3');
    expect(frame).not.toContain('Round 3/');
    expect(frame).toContain('Bug hunting');
    expect(frame.trimEnd()).toMatch(/\/bughunt stop$/);
    view.unmount();
  });

  it('shortens a long hunt title before clipping the round or stop command', () => {
    const view = render(
      <Box width={44}>
        <BugHuntRunningPanel
          currentRound={1}
          totalRounds={5}
          commandName="debloat"
          label="Proof-Driven Dead-Code & Bloat Excisor"
        />
      </Box>,
    );
    const frame = view.lastFrame() ?? '';
    expect(frame).not.toContain('\n');
    expect(frame).toContain('Proof');
    expect(frame).toContain('Round 1/5');
    expect(frame.trimEnd()).toMatch(/\/debloat stop$/);
    view.unmount();
  });

  it.each([
    ['bughunt', 'Proof-Driven Bug Hunter'],
    ['sechunt', 'Proof-Driven Security Hardener'],
    ['racehunt', 'Proof-Driven Race & Leak Hunter'],
    ['debloat', 'Proof-Driven Dead-Code & Bloat Excisor'],
    ['uipolish', 'Proof-Driven UI & Accessibility Ratchet'],
    ['typehunt', 'Proof-Driven Type & Boundary Guard'],
    ['testgap', 'Proof-Driven Blind-Spot & Invariant Tester'],
  ])('keeps the full round and /%s stop at 44 columns', (commandName, label) => {
    const view = render(
      <Box width={44}>
        <BugHuntRunningPanel
          currentRound={12}
          totalRounds={20}
          commandName={commandName}
          label={label}
        />
      </Box>,
    );
    const frame = view.lastFrame() ?? '';
    expect(frame).not.toContain('\n');
    expect(frame.length).toBeLessThanOrEqual(44);
    expect(frame.trimEnd()).toContain(`Round 12/20 · /${commandName} stop`);
    expect(frame).not.toContain('(');
    view.unmount();
  });

  it('renders mode-specific title and stop hint for extended hunt commands', () => {
    const view = render(
      React.createElement(BugHuntRunningPanel, {
        currentRound: 1,
        totalRounds: 5,
        commandName: 'debloat',
        label: 'Proof-Driven Dead-Code & Bloat Excisor',
      }),
    );
    const frame = view.lastFrame() ?? '';
    expect(frame).not.toContain('\n');
    expect(frame).toContain('Proof-Driven Dead-Code & Bloat Excisor');
    expect(frame).toContain('Round 1/5');
    expect(frame).toContain('/debloat stop');
    view.unmount();
  });
});

describe('BugHuntContinuePanel', () => {
  it('renders panel with total rounds and controls hint', () => {
    const view = render(
      React.createElement(BugHuntContinuePanel, {
        completedRounds: 2,
        totalRounds: 4,
        onDecision: vi.fn(),
      }),
    );
    const frame = view.lastFrame() ?? '';
    expect(frame).toContain('Proof-Driven Bug Hunter — Round 2/4 completed');
    expect(frame).toContain('Continue with the next proof-driven round?');
    expect(frame).toContain('Automatically continuing in 30s.');
    expect(frame).toContain('[Enter/Y]');
    expect(frame).toContain('[Esc/S/N]');
    view.unmount();
  });

  it('renders panel without total rounds', () => {
    const view = render(
      React.createElement(BugHuntContinuePanel, {
        completedRounds: 1,
        onDecision: vi.fn(),
      }),
    );
    const frame = view.lastFrame() ?? '';
    expect(frame).toContain('Proof-Driven Bug Hunter — Round 1 completed');
    view.unmount();
  });

  it('renders custom mode label when provided', () => {
    const view = render(
      React.createElement(BugHuntContinuePanel, {
        completedRounds: 1,
        totalRounds: 3,
        label: 'Proof-Driven Security Hardener',
        onDecision: vi.fn(),
      }),
    );
    const frame = view.lastFrame() ?? '';
    expect(frame).toContain('Proof-Driven Security Hardener — Round 1/3 completed');
    view.unmount();
  });

  it('automatically continues when timer expires', () => {
    vi.useFakeTimers();
    const onDecision = vi.fn();
    const view = render(
      React.createElement(BugHuntContinuePanel, {
        completedRounds: 1,
        onDecision,
      }),
    );

    expect(view.lastFrame() ?? '').toContain('Automatically continuing in 30s.');
    act(() => vi.advanceTimersByTime(10_000));
    expect(view.lastFrame() ?? '').toContain('Automatically continuing in 20s.');

    act(() => vi.advanceTimersByTime(20_000));
    expect(onDecision).toHaveBeenCalledWith('yes');
    view.unmount();
  });

  it('decides yes on Enter keypress', () => {
    const onDecision = vi.fn();
    const { stdin, unmount } = render(
      React.createElement(BugHuntContinuePanel, {
        completedRounds: 1,
        onDecision,
      }),
    );
    stdin.write('\r');
    expect(onDecision).toHaveBeenCalledWith('yes');
    unmount();
  });

  it('decides yes on "y" keypress', () => {
    const onDecision = vi.fn();
    const { stdin, unmount } = render(
      React.createElement(BugHuntContinuePanel, {
        completedRounds: 1,
        onDecision,
      }),
    );
    stdin.write('y');
    expect(onDecision).toHaveBeenCalledWith('yes');
    unmount();
  });

  it('decides stop on "s" keypress', () => {
    const onDecision = vi.fn();
    const { stdin, unmount } = render(
      React.createElement(BugHuntContinuePanel, {
        completedRounds: 1,
        onDecision,
      }),
    );
    stdin.write('s');
    expect(onDecision).toHaveBeenCalledWith('stop');
    unmount();
  });

  it('decides stop on "n" keypress', () => {
    const onDecision = vi.fn();
    const { stdin, unmount } = render(
      React.createElement(BugHuntContinuePanel, {
        completedRounds: 1,
        onDecision,
      }),
    );
    stdin.write('n');
    expect(onDecision).toHaveBeenCalledWith('stop');
    unmount();
  });

  it('only fires decision once even with multiple keypresses', () => {
    const onDecision = vi.fn();
    const { stdin, unmount } = render(
      React.createElement(BugHuntContinuePanel, {
        completedRounds: 1,
        onDecision,
      }),
    );
    stdin.write('y');
    stdin.write('s');
    stdin.write('n');
    expect(onDecision).toHaveBeenCalledTimes(1);
    expect(onDecision).toHaveBeenCalledWith('yes');
    unmount();
  });
});
