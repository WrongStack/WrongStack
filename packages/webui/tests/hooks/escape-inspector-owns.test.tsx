// Bug-hunt round 10 (2026-12-06) — Escape while the inspector is open must
// collapse it WITHOUT also aborting an in-flight run. The collapse block did
// not return, and the run-abort block re-reads the store (now inspectorOpen
// =false), so one Escape both collapsed the inspector and aborted the run.
// The existing use-global-keyboard-shortcuts suite masks this because it
// replaces setInspectorOpen with a no-op spy; this guard uses the REAL action
// so the state actually flips, reproducing the production double-action.
import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetArrowPaneRegistryForTests } from '../../src/lib/arrow-pane-registry';
import { resetOpenModalRegistryForTests } from '../../src/lib/open-modal-registry';

const wsClient = {
  sendAbort: vi.fn(),
  send: vi.fn(),
  getPlan: vi.fn(),
  listSessions: vi.fn(),
  clearContext: vi.fn(),
  newSession: vi.fn(),
};
vi.mock('@/lib/ws-client', () => ({ getWSClient: () => wsClient }));
vi.mock('@/lib/stream-coalescer', () => ({ streamCoalescer: { dropAll: vi.fn() } }));
const nav = {
  ACTIVITY_SHORTCUT_BY_KEY: {} as Record<string, string>,
  navigateToView: vi.fn(),
  openMainView: vi.fn(),
  openPanel: vi.fn(),
  showPanel: vi.fn(),
};
vi.mock('@/components/activity-bar/nav', () => nav);
vi.mock('@/components/CommandPalette', () => ({ downloadChatAsMarkdown: vi.fn() }));

const { useChatStore, useLocalPrefs, useUIStore } = await import('../../src/stores');
const { useGlobalKeyboardShortcuts } = await import('../../src/hooks/useGlobalKeyboardShortcuts');

const opts = {
  toggleSidebar: vi.fn(),
  setSearchOpen: vi.fn(),
  toggleInspector: vi.fn(),
  setInspectorTab: vi.fn(),
};
function mount() {
  return renderHook(() => useGlobalKeyboardShortcuts(opts));
}
function press(key: string, init: KeyboardEventInit = {}): void {
  document.body.dispatchEvent(
    new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }),
  );
}

beforeEach(() => {
  document.body.innerHTML = '';
  wsClient.sendAbort.mockReset();
  useLocalPrefs.setState({ keyboardShortcuts: true });
  useChatStore.setState({ isLoading: false } as never);
  // Seed STATE only; keep the real useUIStore actions so the collapse flips it.
  useUIStore.setState({ inspectorOpen: false } as never);
  resetOpenModalRegistryForTests();
  resetArrowPaneRegistryForTests();
});
afterEach(() => vi.restoreAllMocks());

describe('Escape owns the inspector collapse (real store action)', () => {
  it('collapses an open inspector WITHOUT aborting an in-flight run', () => {
    useChatStore.setState({ isLoading: true } as never);
    useUIStore.setState({ inspectorOpen: true } as never);
    mount();
    press('Escape');
    expect(useUIStore.getState().inspectorOpen).toBe(false);
    expect(wsClient.sendAbort).not.toHaveBeenCalled();
  });

  it('does not also dismiss a focused bubble on the same Escape (collapse wins)', () => {
    useChatStore.setState({ isLoading: true } as never);
    useUIStore.setState({ inspectorOpen: true } as never);
    const bubble = document.createElement('div');
    bubble.setAttribute('data-message-id', 'm0');
    bubble.setAttribute('data-focused', 'true');
    bubble.scrollIntoView = vi.fn();
    document.body.appendChild(bubble);
    mount();
    press('Escape');
    expect(useUIStore.getState().inspectorOpen).toBe(false);
    expect(wsClient.sendAbort).not.toHaveBeenCalled();
    expect(bubble.getAttribute('data-focused')).toBe('true');
  });

  it('CONTROL: inspector closed + loading → Escape aborts the run', () => {
    useChatStore.setState({ isLoading: true } as never);
    useUIStore.setState({ inspectorOpen: false } as never);
    mount();
    press('Escape');
    expect(wsClient.sendAbort).toHaveBeenCalled();
  });

  it('CONTROL: inspector open + not loading → Escape collapses, no abort', () => {
    useChatStore.setState({ isLoading: false } as never);
    useUIStore.setState({ inspectorOpen: true } as never);
    mount();
    press('Escape');
    expect(useUIStore.getState().inspectorOpen).toBe(false);
    expect(wsClient.sendAbort).not.toHaveBeenCalled();
  });
});