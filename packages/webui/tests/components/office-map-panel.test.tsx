import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OfficeMapPanel } from '../../src/components/OfficeMapPanel';
import { useOfficeMapStore } from '../../src/stores/office-map-store';

vi.mock('@/i18n', () => ({
  useAppTranslation: () => ({
    t: (key: string) =>
      ({
        'activity:agentOffice.office': 'Office',
        'activity:agentOffice.topology': 'Topology',
        'activity:agentOffice.officeDescription': 'Live agent desks and work',
        'activity:agentOffice.topologyDescription': 'Clients, agents and connections',
        'activity:agentOffice.campus': 'Campus',
        'activity:agentOffice.campusDescription': '3D office campus, live',
      })[key] ?? key,
  }),
}));

vi.mock('@wrongstack/project-surfaces/lib/i18n', () => ({
  useAppTranslation: () => ({
    t: (key: string) =>
      ({
        'activity:agentOffice.office': 'Office',
        'activity:agentOffice.topology': 'Topology',
        'activity:agentOffice.officeDescription': 'Live agent desks and work',
        'activity:agentOffice.topologyDescription': 'Clients, agents and connections',
        'activity:agentOffice.campus': 'Campus',
        'activity:agentOffice.campusDescription': '3D office campus, live',
      })[key] ?? key,
  }),
}));

vi.mock('@wrongstack/project-surfaces/office/AgentOfficeView', () => ({
  AgentOfficeView: () => <div>Office content</div>,
}));

vi.mock('@wrongstack/project-surfaces/office/OfficeMapCanvas', () => ({
  OfficeMapCanvas: () => <div>Topology content</div>,
}));

// The real campus pulls in three.js and needs WebGL; the panel only decides when to show it.
vi.mock('@wrongstack/project-surfaces/office/campus/CampusView', () => ({
  default: () => <div>Campus content</div>,
  CampusView: () => <div>Campus content</div>,
}));

vi.mock('@xyflow/react', () => ({
  ReactFlowProvider: ({ children }: { children: ReactNode }) => children,
}));

describe('OfficeMapPanel view navigation', () => {
  beforeEach(() => {
    useOfficeMapStore.setState({ viewMode: 'office' });
  });

  afterEach(cleanup);

  it('keeps all three primary tabs visible while switching views', () => {
    render(<OfficeMapPanel />);

    const officeTab = screen.getByRole('tab', { name: /Office/ });
    const topologyTab = screen.getByRole('tab', { name: /Topology/ });
    expect(officeTab.getAttribute('aria-selected')).toBe('true');
    expect(screen.getByText('Office content')).toBeTruthy();

    fireEvent.click(topologyTab);

    expect(topologyTab.getAttribute('aria-selected')).toBe('true');
    expect(officeTab.getAttribute('aria-selected')).toBe('false');
    expect(screen.getByText('Topology content')).toBeTruthy();
    expect(screen.getAllByRole('tab')).toHaveLength(3);
  });

  it('opens the 3D campus lazily from its own tab', async () => {
    render(<OfficeMapPanel />);

    const campusTab = screen.getByRole('tab', { name: /Campus/ });
    fireEvent.click(campusTab);

    expect(campusTab.getAttribute('aria-selected')).toBe('true');
    expect(useOfficeMapStore.getState().viewMode).toBe('campus');
    expect(await screen.findByText('Campus content')).toBeTruthy();
  });

  it('supports arrow-key navigation between the tabs', () => {
    render(<OfficeMapPanel />);

    const officeTab = screen.getByRole('tab', { name: /Office/ });
    const topologyTab = screen.getByRole('tab', { name: /Topology/ });
    fireEvent.keyDown(officeTab, { key: 'ArrowRight' });

    expect(topologyTab.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(topologyTab);

    fireEvent.keyDown(topologyTab, { key: 'End' });
    const campusTab = screen.getByRole('tab', { name: /Campus/ });
    expect(campusTab.getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(campusTab, { key: 'ArrowRight' });
    expect(officeTab.getAttribute('aria-selected')).toBe('true');
  });
});
