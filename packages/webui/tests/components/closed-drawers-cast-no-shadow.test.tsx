import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { MemoryInjectorPanel } from '../../src/components/MemoryManager/MemoryInjectorPanel';
import { WorkspaceDockInspector } from '../../src/components/WorkspaceDock.js';
import { useUIStore } from '../../src/stores/index.js';

afterEach(() => {
  cleanup();
  useUIStore.setState({ dockSection: null });
});

// A closed drawer waits just outside the right edge, so its shadow would fall onto the page.
it('gives the memory drawer its shadow only while it is open', () => {
  const { rerender } = render(<MemoryInjectorPanel open={false} onClose={() => {}} />);
  const panel = screen.getByTestId('memory-injector-panel');
  expect(panel.classList.contains('ws-dialog')).toBe(false);
  rerender(<MemoryInjectorPanel open onClose={() => {}} />);
  expect(panel.classList.contains('ws-dialog')).toBe(true);
});

it('gives the workspace inspector its shadow only while it is open', () => {
  const { container } = render(<WorkspaceDockInspector sessionId="s" />);
  const drawer = container.querySelector('#workspace-dock-inspector');
  expect(drawer?.className).not.toContain('shadow-[');
  act(() => useUIStore.getState().setDockSection('work'));
  expect(drawer?.className).toContain('shadow-[');
});
