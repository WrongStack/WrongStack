import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ComposerPermissionChip } from '../../src/components/ChatInput/composer-permission-chip.js';
import { acpModeKey, useAcpModeStore } from '../../src/stores/acp-mode-store.js';
import { useLocalPrefs } from '../../src/stores/local-prefs.js';

const mockRequestAcpMode = vi.fn(async () => ({ modes: [] }));

vi.mock('../../src/lib/acp-runtime.js', () => ({
  requestAcpMode: (...args: unknown[]) => mockRequestAcpMode(...(args as [])),
}));

vi.mock('../../src/hooks/useWebSocket.js', () => ({
  useWebSocket: () => ({ updatePrefs: vi.fn() }),
}));

vi.mock('../../src/lib/ws-client.js', () => ({
  getWSClient: () => ({ status: { state: 'closed' } }),
}));

describe('<ComposerPermissionChip /> ACP mode selectors', () => {
  beforeEach(() => {
    mockRequestAcpMode.mockClear();
    useLocalPrefs.getState().set({ yolo: false, yoloPlus: false, activeSessionId: 'sess-1' });
    useAcpModeStore.setState({ byKey: {} });
  });

  it('groups multi-selector ACP modes under subheadings and reflects secondary non-default modes on the chip', async () => {
    useAcpModeStore.getState().record(acpModeKey('sess-1', 'codex-cli'), [
      {
        id: 'mode',
        name: 'Session mode',
        category: 'mode',
        currentValue: 'agent',
        options: [
          { value: 'agent', name: 'Agent' },
          { value: 'agent-full-access', name: 'Full Access' },
        ],
        selectableValues: ['agent', 'agent-full-access'],
      },
      {
        id: 'collaboration_mode',
        name: 'Collaboration mode',
        category: 'collaboration_mode',
        currentValue: 'plan',
        options: [
          { value: 'default', name: 'Default' },
          { value: 'plan', name: 'Plan' },
        ],
        selectableValues: ['default', 'plan'],
      },
    ]);

    render(<ComposerPermissionChip acpAgentId="codex-cli" inline />);
    const chip = screen.getByTestId('composer-permission-chip');
    expect(chip.textContent).toContain('Agent · Plan');

    fireEvent.click(chip);
    await waitFor(() => expect(mockRequestAcpMode).toHaveBeenCalledTimes(1));
    expect(screen.getByText('Session mode')).toBeTruthy();
    expect(screen.getByText('Collaboration mode')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeTruthy();
  });

  it('tints the chip as danger when an unprofiled/Gemini ACP client is in yolo mode', () => {
    useAcpModeStore.getState().record(acpModeKey('sess-1', 'gemini-cli'), [
      {
        id: 'mode',
        name: 'Session mode',
        category: 'mode',
        currentValue: 'yolo',
        options: [
          { value: 'default', name: 'Default' },
          { value: 'yolo', name: 'YOLO' },
        ],
        selectableValues: ['default', 'yolo'],
      },
    ]);

    render(<ComposerPermissionChip acpAgentId="gemini-cli" inline />);
    const chip = screen.getByTestId('composer-permission-chip');
    expect(chip.getAttribute('data-risk')).toBe('danger');
    expect(chip.textContent).toContain('YOLO');
  });
});
