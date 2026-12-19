import { wireKanbanPorts } from '@wrongstack/runtime';
import { beforeEach, vi } from 'vitest';

wireKanbanPorts();

import { Container, EventBus, TOKENS } from '@wrongstack/contracts/kernel';
import type {
  ConfigStore,
  SessionWriter,
  SystemPromptBuilder,
  TokenCounter,
} from '@wrongstack/contracts/types';
import { defaultAgentCoordination } from '@wrongstack/coordination';
import { AGENT_COORDINATION } from '@wrongstack/core/agent';
import { DefaultErrorHandler, DefaultRetryPolicy } from '@wrongstack/core/execution';
import { DefaultLogger } from '@wrongstack/core/infrastructure';
import { ProviderRegistry, ToolRegistry } from '@wrongstack/core/registry';
import { DefaultSecretScrubber } from '@wrongstack/core/security';
import type { MultiAgentDeps } from '@wrongstack/fleet';
import { capabilitiesFor } from '@wrongstack/providers';

beforeEach(() => {
  vi.mocked(capabilitiesFor).mockClear();
});

export function makeDeps(): MultiAgentDeps {
  const configStore = {
    get: vi.fn(() => ({
      provider: 'anthropic',
      model: 'claude',
      apiKey: 'fake',
    })),
    watch: vi.fn(() => () => {}),
  } as never as ConfigStore;

  const systemPromptBuilder = {
    build: vi.fn(async () => [{ type: 'text', text: 'sys' }]),
  } as never as SystemPromptBuilder;

  const session = {
    id: 'sess-test',
    pendingToolUses: [],
    append: vi.fn(async () => undefined),
    appendBatch: vi.fn(async () => undefined),
    flush: vi.fn(async () => undefined),
    close: vi.fn(async () => undefined),
    recordFileChange: vi.fn(() => undefined),
    writeCheckpoint: vi.fn(async () => undefined),
    writeFileSnapshot: vi.fn(async () => undefined),
    truncateToCheckpoint: vi.fn(async () => 0),
    clearSession: vi.fn(async () => undefined),
    writeInFlightMarker: vi.fn(async () => undefined),
    clearInFlightMarker: vi.fn(async () => undefined),
  } as never as SessionWriter;

  const tokenCounter: TokenCounter = {
    account: vi.fn(),
    currentRequestTokens: vi.fn(() => ({ input: 0, cacheRead: 0 })),
    total: vi.fn(() => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0 })),
    estimateCost: vi.fn(() => ({ input: 0, output: 0, total: 0, currency: 'USD' })),
    cacheStats: vi.fn(() => ({ readTokens: 0, writeTokens: 0, hitRatio: 0 })),
    reset: vi.fn(),
  } as never as TokenCounter;

  const container = new Container();
  // Host wiring (createDefaultContainer) binds the production coordination.
  container.bind(AGENT_COORDINATION, () => defaultAgentCoordination);
  container.bind(TOKENS.Logger, () => new DefaultLogger({ level: 'error', stderr: false }));
  container.bind(TOKENS.ErrorHandler, () => new DefaultErrorHandler());
  container.bind(TOKENS.RetryPolicy, () => new DefaultRetryPolicy());

  return {
    container,
    fallbackProfileManager: {} as never,
    toolRegistry: new ToolRegistry(),
    providerRegistry: new ProviderRegistry(),
    configStore,
    events: new EventBus(),
    systemPromptBuilder,
    session,
    tokenCounter,
    projectRoot: '/tmp/proj',
    cwd: '/tmp/proj',
    secretScrubber: new DefaultSecretScrubber(),
  };
}
