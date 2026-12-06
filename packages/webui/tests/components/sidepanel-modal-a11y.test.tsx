// The mobile sidebar declares role="dialog" aria-modal="true". That contract is
// only honest if keyboard focus enters the panel, Tab stays inside it, Escape
// closes it, and focus returns to the control that opened it.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/hooks/useViewport', () => ({
  useViewport: () => ({ isMobile: true, isSmall: true, width: 390 }),
}));

vi.mock('@/hooks/useWebSocket', () => ({
  useWebSocket: () => ({
    sendMessage: vi.fn(),
    sendAbort: vi.fn(),
    client: { send: vi.fn(() => true), withSession: (x: unknown) => x },
  }),
}));

vi.mock('@/i18n', () => ({
  useAppTranslation: () => ({ t: (key: string) => key }),
}));

import { isFocusTrapCandidate, SidePanel } from '../../src/components/SidePanel/index.js';
import { useUIStore } from '../../src/stores/index.js';

describe('SidePanel mobile dialog', () => {
  beforeEach(() => {
    useUIStore.setState({ activeActivity: 'chat', sidebarOpen: true, sidebarWidth: 304 });
  });

  afterEach(() => cleanup());

  it('focuses the dialog on open, closes on Escape, and restores focus', () => {
    const trigger = document.createElement('button');
    document.body.append(trigger);
    trigger.focus();

    const view = render(<SidePanel />);
    const dialog = screen.getByRole('dialog');
    expect(document.activeElement).toBe(dialog);

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(useUIStore.getState().sidebarOpen).toBe(false);

    view.unmount();
    expect(document.activeElement).toBe(trigger);
    trigger.remove();
  });

  it('keeps Tab and Shift+Tab inside the dialog', () => {
    render(<SidePanel />);
    const dialog = screen.getByRole('dialog');
    const focusables = [
      ...dialog.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ),
    ].filter(isFocusTrapCandidate);
    const first = focusables[0] as HTMLElement;
    const last = focusables[focusables.length - 1] as HTMLElement;

    last.focus();
    fireEvent.keyDown(window, { key: 'Tab' });
    expect(document.activeElement).toBe(first);

    first.focus();
    fireEvent.keyDown(window, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(last);
  });

  it('rejects focusables hidden by CSS or by a hidden/aria-hidden ancestor', () => {
    const root = document.createElement('div');
    root.innerHTML = [
      '<button id="visible">visible</button>',
      '<button id="display" style="display:none">display</button>',
      '<button id="visibility" style="visibility:hidden">visibility</button>',
      '<div hidden><button id="hidden-attr">hidden</button></div>',
      '<div aria-hidden="true"><button id="aria">aria</button></div>',
    ].join('');
    document.body.append(root);
    const get = (id: string) => root.querySelector(`#${id}`) as HTMLElement;

    expect(isFocusTrapCandidate(get('visible'))).toBe(true);
    expect(isFocusTrapCandidate(get('display'))).toBe(false);
    expect(isFocusTrapCandidate(get('visibility'))).toBe(false);
    expect(isFocusTrapCandidate(get('hidden-attr'))).toBe(false);
    expect(isFocusTrapCandidate(get('aria'))).toBe(false);
    root.remove();
  });
});
