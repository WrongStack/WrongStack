import type { ContextBreakdown } from '@wrongstack/core/agent';
import { render } from 'ink-testing-library';
import React from 'react';
import { describe, expect, it } from 'vitest';
import { ContextPanel, type ContextPanelData } from '../src/components/context-panel.js';
import { MonitorViewportProvider } from '../src/components/monitor-shell.js';
import { emptyMemoryContextMonitor } from '../src/memory-context-monitor.js';
import { displayWidth } from '../src/terminal-width.js';
import { waitForFrame } from './helpers/frame-wait.js';
import { renderRealTty, settle } from './helpers/real-tty.js';

const ESC = String.fromCharCode(27);
const RIGHT = `${ESC}[C`;
const LEFT = `${ESC}[D`;

/** Flush ink's input handling + React re-render before reading the frame. */
const flush = () => new Promise((resolve) => setImmediate(resolve));

function breakdown(): ContextBreakdown {
  return {
    system: {
      total: 30_000,
      bySource: {
        identity: 18_000,
        'tool-usage': 6_000,
        environment: 4_000,
        'user-instructions': 0,
        'project-instructions': 0,
        skills: 2_000,
        glossary: 0,
        mode: 0,
        plan: 0,
        'leader-after-task': 0,
        contributor: 0,
        ledger: 0,
        peers: 0,
        nextsteps: 0,
        other: 0,
      },
    },
    tools: { total: 12_000, builtin: 7_000, mcp: 5_000, count: 42, mcpByServer: { gmail: 5_000 } },
    history: {
      total: 41_000,
      text: 25_000,
      toolInputs: 5_000,
      toolResults: 8_000,
      thinking: 3_000,
      other: 0,
      messageCount: 12,
    },
    volatile: { ledger: 300, nextsteps: 100, total: 400 },
    total: 83_400,
    effectiveMaxContext: 200_000,
    usedPct: 0.417,
    warnings: [],
  };
}

function baseData(overrides: Partial<ContextPanelData> = {}): ContextPanelData {
  return {
    ctxPct: 0.42,
    ctxTokens: 83_400,
    ctxMaxTokens: 200_000,
    provider: 'anthropic',
    model: 'claude-opus-4-8',
    mode: 'default',
    uptime: '3m',
    breakdown: breakdown(),
    fleetEntries: [],
    leaderIterations: 4,
    leaderToolCalls: 9,
    leaderStatus: 'idle',
    memoryContext: emptyMemoryContextMonitor(),
    ...overrides,
  };
}

describe('ContextPanel tabs', () => {
  it('shows provider-specific prompt cache hit ratios on the overview', () => {
    const { lastFrame, unmount } = render(
      React.createElement(ContextPanel, {
        data: baseData({
          cacheStats: { readTokens: 1100, writeTokens: 100, hitRatio: 0.6875, savedUsd: 0 },
          providerCacheStats: [
            { provider: 'minimax', input: 200, cacheRead: 800, cacheWrite: 0, hitRatio: 0.8 },
            {
              provider: 'anthropic',
              input: 100,
              cacheRead: 300,
              cacheWrite: 100,
              hitRatio: 0.6,
            },
          ],
        }),
        onClose: () => {},
      }),
    );
    const frame = lastFrame() ?? '';
    // Each provider now occupies its own row with the hit ratio plus the
    // per-provider read/write token totals. We assert each piece separately
    // because the row wraps per provider and uses different text colors.
    expect(frame).toContain('minimax');
    expect(frame).toContain('80%');
    expect(frame).toContain('anthropic');
    expect(frame).toContain('60%');
    // Per-provider token counts must be visible — without them the panel
    // hides the most informative numbers for Anthropic-family routing.
    expect(frame).toContain('read');
    expect(frame).toContain('800');
    expect(frame).toContain('write');
    expect(frame).toContain('100');
    unmount();
  });

  it('renders savedUsd and the Anthropic TTL split when the upstream exposes them', () => {
    const { lastFrame, unmount } = render(
      React.createElement(ContextPanel, {
        data: baseData({
          cacheStats: {
            readTokens: 900,
            writeTokens: 1200,
            cacheWrite5m: 800,
            cacheWrite1h: 400,
            hitRatio: 0.45,
            savedUsd: 0.42,
          },
          providerCacheStats: [
            {
              provider: 'minimax',
              input: 200,
              cacheRead: 900,
              cacheWrite: 1200,
              cacheWrite5m: 800,
              cacheWrite1h: 400,
              hitRatio: 0.45,
            },
          ],
        }),
        onClose: () => {},
      }),
    );
    const frame = lastFrame() ?? '';
    // savedUsd appears as `~ $0.42` next to the aggregate row.
    expect(frame).toContain('saved');
    expect(frame).toContain('$0.42');
    // The dedicated Write TTL row breaks the 5-min / 1-hour split out of
    // the aggregate so the user can see which tier is responsible for the
    // write cost — the exact gap the MiniMax-on-Anthropic investigation
    // surfaced in the cache-hit panel.
    expect(frame).toContain('Write TTL');
    expect(frame).toContain('5m');
    expect(frame).toContain('800');
    expect(frame).toContain('1h');
    expect(frame).toContain('400');
    unmount();
  });

  it('opens on the Overview tab and does not render other tabs', () => {
    const { lastFrame, unmount } = render(
      React.createElement(ContextPanel, { data: baseData(), onClose: () => {} }),
    );
    const frame = lastFrame() ?? '';
    expect(frame).toContain('PRESSURE');
    expect(frame).toContain('TOKEN METRICS');
    // Only the active tab renders — Composition/Threshold sections are hidden.
    expect(frame).not.toContain('CONTEXT COMPOSITION');
    expect(frame).not.toContain('THRESHOLD MAP');
    unmount();
  });

  it('jumps to the Composition tab with a number key and shows measured (not fake) data', async () => {
    const { lastFrame, stdin, unmount } = render(
      React.createElement(ContextPanel, { data: baseData(), onClose: () => {} }),
    );
    stdin.write('2');
    const frame = await waitForFrame({ lastFrame }, (f) => f.includes('CONTEXT COMPOSITION'));
    expect(frame).toContain('CONTEXT COMPOSITION');
    expect(frame).toContain('Estimated breakdown');
    expect(frame).toContain('System');
    expect(frame).toContain('History');
    expect(frame).toContain('inputs 5.0k');
    expect(frame).toContain('thinking 3.0k');
    // Overview content is gone once we switch away.
    expect(frame).not.toContain('PRESSURE');
    unmount();
  });

  it('cycles tabs with the right/left arrows and wraps around', async () => {
    const { lastFrame, stdin, unmount } = render(
      React.createElement(ContextPanel, { data: baseData(), onClose: () => {} }),
    );
    stdin.write(RIGHT); // overview -> composition
    expect(await waitForFrame({ lastFrame }, (f) => f.includes('CONTEXT COMPOSITION'))).toContain(
      'CONTEXT COMPOSITION',
    );
    stdin.write(RIGHT); // composition -> thresholds
    expect(await waitForFrame({ lastFrame }, (f) => f.includes('THRESHOLD MAP'))).toContain(
      'THRESHOLD MAP',
    );
    stdin.write(LEFT); // thresholds -> composition
    expect(await waitForFrame({ lastFrame }, (f) => f.includes('CONTEXT COMPOSITION'))).toContain(
      'CONTEXT COMPOSITION',
    );
    unmount();
  });

  it('shows an honest empty state on the Composition tab when no request is assembled', async () => {
    const { lastFrame, stdin, unmount } = render(
      React.createElement(ContextPanel, {
        data: baseData({ breakdown: undefined }),
        onClose: () => {},
      }),
    );
    stdin.write('2');
    const frame = await waitForFrame({ lastFrame }, (f) => f.includes('No request assembled yet'));
    expect(frame).toContain('CONTEXT COMPOSITION');
    expect(frame).toContain('No request assembled yet');
    unmount();
  });

  it('closes on q and leaves Esc to the central ESC_CLOSE_PANELS table', async () => {
    let closed = false;
    const { stdin, unmount } = render(
      React.createElement(ContextPanel, {
        data: baseData(),
        onClose: () => {
          closed = true;
        },
      }),
    );
    // Esc is deliberately NOT handled by the panel — the central table in
    // esc-close-panels.ts dispatches toggleContextPanel. Handling it here too
    // double-fired the toggle and re-opened the panel on a single keypress.
    stdin.write(ESC);
    // A lone ESC must clear ink's escape-sequence disambiguation window before
    // it commits to `key.escape`, so wait a real tick rather than a microtask.
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(closed).toBe(false);
    stdin.write('q');
    await flush();
    expect(closed).toBe(true);
    unmount();
  });

  it.each([
    [32, 8],
    [40, 12],
  ])('shows live counts before scrolling at %ix%i', async (columns, rows) => {
    const view = render(
      <MonitorViewportProvider value={{ columns, rows }}>
        <ContextPanel
          data={baseData({
            model: 'model-'.repeat(20),
            cacheStats: { readTokens: 1100, writeTokens: 100, hitRatio: 0.6875, savedUsd: 0.42 },
          })}
          onClose={() => {}}
        />
      </MonitorViewportProvider>,
    );
    try {
      await settle();
      const frame = view.lastFrame() ?? '';
      expect(frame).toContain('83,400 / 200,000');
      expect(frame).toContain('116,600 free');
      expect(frame).toContain('Esc close');
      expect(frame.split('\n').length).toBeLessThanOrEqual(rows);
      if (columns === 40) {
        expect(frame).toContain('Largest · History 41.0k (49%)');
        expect(frame).toContain('saved ~$0.42');
        expect(frame).not.toContain('scroll');
        view.stdin.write('2');
        const composition = await waitForFrame(view, (f) => f.includes('Volatile'));
        expect(composition.indexOf('History')).toBeLessThan(composition.indexOf('System'));
        expect(composition).toContain('Tools');
      }
    } finally {
      view.unmount();
    }
  });
  it('keeps cache-only telemetry accessible without claiming healthy usage', () => {
    const view = render(
      <ContextPanel
        data={baseData({
          ctxPct: undefined,
          ctxTokens: undefined,
          breakdown: undefined,
          cacheCoverageTokens: 1234,
        })}
        onClose={() => {}}
      />,
    );
    try {
      const frame = view.lastFrame();
      expect(frame).toContain('Cached prefix 1,234 tokens');
      expect(frame).toContain('Usage unavailable');
      expect(frame).not.toContain('HEALTHY');
    } finally {
      view.unmount();
    }
  });
  it.each([
    [60, 'WARNING'],
    [85, 'CRITICAL'],
    [95, 'DANGER'],
  ] as const)(
    'uses the same threshold at %i percent in the header and map',
    async (percent, label) => {
      const view = render(
        <ContextPanel
          data={baseData({ ctxPct: undefined, ctxTokens: percent * 2000 })}
          onClose={() => {}}
        />,
      );
      try {
        view.stdin.write('3');
        const frame = await waitForFrame(view, (f) => f.includes('THRESHOLD MAP'));
        expect(frame).toContain(percent + '% ' + label);
        expect(frame).toContain('> from ' + percent + '%  ' + label);
      } finally {
        view.unmount();
      }
    },
  );
  it('keeps all six tab labels and the close affordance inside a 40x12 terminal', async () => {
    const view = renderRealTty(
      React.createElement(ContextPanel, { data: baseData(), onClose: () => {} }),
      { columns: 40, rows: 12 },
    );
    try {
      await settle();
      const lines = view.lines();
      const frame = lines.join('\n');
      for (const label of [
        'Overview',
        'Composition',
        'Thresholds',
        'Agents',
        'Memory',
        'Residency',
      ]) {
        expect(frame, `${label} tab label`).toContain(label);
      }
      expect(frame).toContain('CONTEXT WINDOW');
      expect(frame).toContain('Esc');
      expect(lines.length).toBeLessThanOrEqual(12);
      expect(Math.max(...lines.map((line) => displayWidth(line.trimEnd())))).toBeLessThanOrEqual(
        40,
      );
    } finally {
      view.unmount();
    }
  });
});
