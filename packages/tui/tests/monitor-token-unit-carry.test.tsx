import type { ContextBreakdown } from '@wrongstack/core/agent';
import { render } from 'ink-testing-library';
import React from 'react';
import { describe, expect, it } from 'vitest';
import { CompositionSection } from '../src/components/context-panel-sections.js';
import { FleetMonitor } from '../src/components/fleet-monitor.js';

/**
 * Both formatters are module-private, so they are exercised through the
 * components that render them. A count that rounds up to 1000.0k belongs to
 * the next unit.
 */
function compositionFrame(effectiveMaxContext: number): string {
  const breakdown: ContextBreakdown = {
    system: { total: 0, bySource: {} as ContextBreakdown['system']['bySource'] },
    tools: { total: 0, builtin: 0, mcp: 0, count: 0, mcpByServer: {} },
    history: {
      total: 500,
      text: 500,
      toolInputs: 0,
      toolResults: 0,
      thinking: 0,
      other: 0,
      messageCount: 1,
    },
    volatile: { ledger: 0, nextsteps: 0, total: 0 },
    total: 500,
    effectiveMaxContext,
    usedPct: 0.01,
    warnings: [],
  };
  const view = render(React.createElement(CompositionSection, { breakdown, contentWidth: 90 }));
  const frame = view.lastFrame() ?? '';
  view.unmount();
  return frame;
}

function fleetFrame(input: number, output: number): string {
  const view = render(
    React.createElement(FleetMonitor, {
      entries: {},
      totalCost: 0,
      totalTokens: { input, output },
      nowTick: 1_000,
    }),
  );
  const frame = view.lastFrame() ?? '';
  view.unmount();
  return frame;
}

describe('token unit carry in monitor panels', () => {
  it.each([
    [999_949, '999.9k'],
    [999_950, '1.00m'],
    [999_999, '1.00m'],
    [1_000_000, '1.00m'],
    [30_800, '30.8k'],
  ])('context composition renders %i tokens as %s', (tokens, label) => {
    expect(compositionFrame(tokens)).toContain(`of ${label}`);
  });

  it.each([
    [999_949, '999.9k'],
    [999_950, '1.0M'],
    [999_999, '1.0M'],
    [1_000_000, '1.0M'],
    [2_400, '2.4k'],
    [900, '900'],
  ])('fleet monitor renders %i tokens as %s', (tokens, label) => {
    expect(fleetFrame(tokens, tokens)).toContain(`${label}↑ ${label}↓`);
  });
});
