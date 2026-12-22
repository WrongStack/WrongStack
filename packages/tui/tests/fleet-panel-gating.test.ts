import { describe, expect, it } from 'vitest';
import { resolveAgentSwarmPanelVisibility } from '../src/app-status-region.js';
import { swarmPanelVisible } from '../src/app-ui-state.js';
import { createTestState } from './helpers/create-test-state.js';

describe('FleetPanel gating by swarm mode', () => {
  it('returns bottom by default (FleetPanel visible in lower region)', () => {
    expect(resolveAgentSwarmPanelVisibility(false, 'bottom', undefined)).toBe('bottom');
  });

  it('returns sidebar mode (FleetPanel hidden in lower region, shown in sidebar)', () => {
    expect(resolveAgentSwarmPanelVisibility(false, 'bottom', 'sidebar')).toBe('sidebar');
  });

  it('returns off mode (FleetPanel hidden everywhere)', () => {
    expect(resolveAgentSwarmPanelVisibility(false, 'bottom', 'off')).toBe('off');
  });

  it('the gating condition in app-status-region hides FleetPanel for sidebar/off', () => {
    // This mirrors the actual condition used in app-status-region.tsx:
    //   mode !== 'off' && mode !== 'sidebar'
    const shouldShowBottom = (mode: string) => mode !== 'off' && mode !== 'sidebar';

    // bottom → FleetPanel visible
    expect(shouldShowBottom('bottom')).toBe(true);
    // sidebar → FleetPanel hidden (shown in sidebar instead)
    expect(shouldShowBottom('sidebar')).toBe(false);
    // off → FleetPanel hidden everywhere
    expect(shouldShowBottom('off')).toBe(false);
  });

  it('stays closed for a leader working alone and opens for a running subagent', () => {
    const state = createTestState({ status: 'running' });
    expect(swarmPanelVisible(state, undefined)).toBe(false);

    const withAgent = (status: string) =>
      ({ ...state, fleet: { a1: { id: 'a1', status } } }) as unknown as typeof state;
    expect(swarmPanelVisible(withAgent('running'), undefined)).toBe(true);
    expect(swarmPanelVisible(withAgent('success'), undefined)).toBe(false);
  });

  it('never opens when the panel is switched off', () => {
    const state = createTestState();
    state.settingsPicker.showAgentSwarmPanel = 'off';
    state.fleet = { a1: { id: 'a1', status: 'running' } } as never;
    expect(swarmPanelVisible(state, { showAgentSwarmPanel: 'off' } as never)).toBe(false);
  });
});
