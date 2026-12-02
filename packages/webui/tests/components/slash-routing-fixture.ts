import { beforeEach, type Mock, vi } from 'vitest';
import {
  type RunChatSlashCommandOptions,
  runChatSlashCommand as routeSlashCommand,
} from '../../src/components/ChatInput/slash-routing.js';
import type { SlashRoutingClient } from '../../src/components/ChatInput/slash-routing-types.js';
import { useBugHuntRunStore } from '../../src/stores/bug-hunt-run-store.js';
import { useGoalCatalogStore } from '../../src/stores/goal-catalog-store.js';

beforeEach(() => {
  useGoalCatalogStore.setState({ selectedGoalId: null, goals: [] });
  useBugHuntRunStore.setState({ runs: {} });
});

// Mock external store dependencies and downloadChatAsMarkdown
const mocks = vi.hoisted(() => {
  const spy = (): Mock<(...args: unknown[]) => void> => vi.fn();
  const fns = {
    setAgentsMonitorOpen: spy(),
    setFleetMonitorOpen: spy(),
    setQueuePanelOpen: spy(),
    setProcessMonitorOpen: spy(),
    setDockSection: spy(),
    setWorkDashboardTab: spy(),
    setDockCustomizeOpen: spy(),
    setSidebarOpen: spy(),
    selectActivity: spy(),
    setCurrentViewUI: spy(),
    setTerminalOpen: spy(),
    setPromptLibraryOpen: spy(),
    setChangesPanelTab: spy(),
    setAgentRosterActiveTab: spy(),
    setSettingsActiveTab: spy(),
  };

  // Shared factory used by both @/stores and @/stores/ui-store mocks so
  // view-navigation.ts (imports from @/stores/ui-store) and slash-routing.ts
  // (imports from @/stores) observe the same store shape.
  const createMockUIStore = () => ({
    currentView: 'chat',
    refineEnabled: false,
    setAgentsMonitorOpen: fns.setAgentsMonitorOpen,
    setFleetMonitorOpen: fns.setFleetMonitorOpen,
    setQueuePanelOpen: fns.setQueuePanelOpen,
    setProcessMonitorOpen: fns.setProcessMonitorOpen,
    setDockSection: fns.setDockSection,
    setWorkDashboardTab: fns.setWorkDashboardTab,
    setDockCustomizeOpen: fns.setDockCustomizeOpen,
    setSidebarOpen: fns.setSidebarOpen,
    selectActivity: fns.selectActivity,
    setCurrentView: fns.setCurrentViewUI,
    setTerminalOpen: fns.setTerminalOpen,
    setPromptLibraryOpen: fns.setPromptLibraryOpen,
    setChangesPanelTab: fns.setChangesPanelTab,
    setAgentRosterActiveTab: fns.setAgentRosterActiveTab,
    setSettingsActiveTab: fns.setSettingsActiveTab,
  });

  return {
    ...fns,
    createMockUIStore,
    goalRunState: { status: 'idle', graphId: null as string | null, clear: spy() },
  };
});

vi.mock('@/stores', () => ({
  useGoalRunStore: { getState: () => mocks.goalRunState },
  useSessionStore: {
    getState: () => ({
      cwd: '/work/proj',
      todos: [
        { id: '1', content: 'Write tests', status: 'completed' },
        { id: '2', content: 'Ship feature', status: 'in_progress', activeForm: 'Shipping feature' },
      ],
    }),
  },
  useUIStore: { getState: mocks.createMockUIStore },
}));

vi.mock('@/stores/ui-store', () => ({
  useUIStore: { getState: mocks.createMockUIStore },
}));

vi.mock('../../src/components/CommandPalette/export-utils.js', () => ({
  downloadChatAsMarkdown: vi.fn(),
}));

/**
 * The options this fixture builds always carry a client; the routing options themselves take
 * one optionally. Typed this way, a test that replaces `on` or `send` spreads the fixture's
 * client and is still checked against the real contract instead of casting the whole mock away.
 */
export type SlashRoutingFixtureOptions = RunChatSlashCommandOptions & {
  client: SlashRoutingClient;
};

export function makeOptions(
  overrides: Partial<Omit<RunChatSlashCommandOptions, 'client'>> & {
    client?: SlashRoutingClient | undefined;
  } = {},
): SlashRoutingFixtureOptions {
  return {
    raw: '',
    addMessage: vi.fn(),
    clearMessages: vi.fn(),
    client: {
      send: vi.fn(),
      // Mirrors the real WS client's session-stamping wrapper: every
      // session-sensitive slash command must carry the foreground tab's id.
      withSession: <T extends Record<string, unknown>>(p: T) =>
        ({ ...p, sessionId: 'sess-fg' }) as T,
      clearContext: vi.fn(),
      newSession: vi.fn(),
      compactContext: vi.fn(),
      repairContext: vi.fn(),
      clearTodos: vi.fn(),
    },
    queue: [],
    isLoading: false,
    sendAbort: vi.fn(),
    sendMsg: vi.fn(),
    setLoading: vi.fn(),
    setCurrentView: vi.fn(),
    toggleRefineEnabled: vi.fn(),
    setProcessMonitorOpen: vi.fn(),
    setQueuePanelOpen: vi.fn(),
    ws: {
      listTools: vi.fn(),
      listMemory: vi.fn(),
      listSkills: vi.fn(),
      getDiag: vi.fn(),
      getStats: vi.fn(),
      saveSession: vi.fn(),
      listSessions: vi.fn(),
      getPlan: vi.fn(),
    },
    onOpenBreakdown: vi.fn(),
    handleNextList: vi.fn(() => true),
    handleNextSelect: vi.fn(() => true),
    ...overrides,
  };
}

export function runChatSlashCommand(options: RunChatSlashCommandOptions): boolean {
  return routeSlashCommand(options);
}

export { mocks, type RunChatSlashCommandOptions };
