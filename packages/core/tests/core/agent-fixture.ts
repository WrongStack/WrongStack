import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { Container } from '@wrongstack/contracts/kernel/container';
import { EventBus } from '@wrongstack/contracts/kernel/events';
import { TOKENS } from '@wrongstack/contracts/kernel/tokens';
import type { Tool } from '@wrongstack/contracts/types/tool';
import { Agent, createDefaultPipelines } from '../../src/core/agent.js';
import { Context } from '../../src/core/context.js';
import { DefaultErrorHandler } from '../../src/execution/error-handler.js';
import { DefaultRetryPolicy } from '../../src/execution/retry-policy.js';
import { ToolExecutor } from '../../src/execution/tool-executor.js';
import type { ExtensionRegistry } from '../../src/extension/registry.js';
import { DefaultLogger } from '../../src/infrastructure/logger.js';
import { DefaultTokenCounter } from '../../src/infrastructure/token-counter.js';
import { ProviderRegistry } from '../../src/registry/provider-registry.js';
import { ToolRegistry } from '../../src/registry/tool-registry.js';
import { DefaultPermissionPolicy } from '../../src/security/permission-policy.js';
import { DefaultSecretScrubber } from '../../src/security/secret-scrubber.js';
import { DefaultSessionStore } from '../../src/storage/session-store.js';
import type { MockProvider } from '../helpers/mock-provider.js';

import { removeProjectFixtureDirectory } from '../helpers/project-server-harness.js';

// Every session writer holds a JSONL FileHandle. Tests that never close their
// session leave it for GC, which Node now reports as an uncaught
// ERR_INVALID_STATE attributed to whichever test happens to be running.
const openSessions = new Set<{ close(): Promise<void> }>();

export async function closeOpenSessions(): Promise<void> {
  const sessions = [...openSessions];
  openSessions.clear();
  await Promise.allSettled(sessions.map((s) => s.close()));
}

export async function cleanupTestDirs(dirs: readonly string[]): Promise<void> {
  await closeOpenSessions();
  for (const d of dirs) {
    await removeProjectFixtureDirectory(d, { maxRetries: 10, retryDelay: 50 });
  }
}

export async function buildAgent(
  provider: MockProvider,
  extraTools: Tool[] = [],
  extensions?: ExtensionRegistry,
  options?: {
    refreshSystemPrompt?: boolean;
    systemPromptBuild?: (
      ctx: import('@wrongstack/contracts/types/system-prompt').BuildContext,
    ) => Promise<import('@wrongstack/contracts/types/blocks').TextBlock[]>;
  },
): Promise<{
  agent: Agent;
  ctx: Context;
  tools: ToolRegistry;
  tmp: string;
  sessionStore: DefaultSessionStore;
}> {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'wstack-ag-'));
  const trustFile = path.join(tmp, 'trust.json');
  const sessionDir = path.join(tmp, 'sessions');

  const container = new Container();
  container.bind(TOKENS.Logger, () => new DefaultLogger({ level: 'error', stderr: false }));
  container.bind(TOKENS.RetryPolicy, () => new DefaultRetryPolicy());
  container.bind(TOKENS.ErrorHandler, () => new DefaultErrorHandler());
  container.bind(TOKENS.SecretScrubber, () => new DefaultSecretScrubber());
  container.bind(TOKENS.TokenCounter, () => new DefaultTokenCounter());
  container.bind(
    TOKENS.PermissionPolicy,
    () => new DefaultPermissionPolicy({ trustFile, yolo: true }),
  );
  if (options?.systemPromptBuild) {
    container.bind(TOKENS.SystemPromptBuilder, () => ({ build: options.systemPromptBuild! }));
  }

  const tools = new ToolRegistry();
  for (const t of extraTools) tools.register(t);
  const providers = new ProviderRegistry();
  const events = new EventBus();
  const pipelines = createDefaultPipelines();

  const sessionStore = new DefaultSessionStore({ dir: sessionDir });
  const create = sessionStore.create.bind(sessionStore);
  sessionStore.create = async (...args) => {
    const created = await create(...args);
    openSessions.add(created);
    return created;
  };
  const session = await sessionStore.create({ id: '', model: 'test', provider: 'mock' });

  const ctx = new Context({
    systemPrompt: [{ type: 'text', text: 'You are a test agent.' }],
    provider,
    session,
    signal: new AbortController().signal,
    tokenCounter: container.resolve(TOKENS.TokenCounter),
    cwd: tmp,
    projectRoot: tmp,
    model: 'test-model',
  });

  const secretScrubber = container.resolve(TOKENS.SecretScrubber);
  const toolExecutor = new ToolExecutor(tools, {
    permissionPolicy: container.resolve(TOKENS.PermissionPolicy),
    secretScrubber,
    events,
    confirmAwaiter: undefined,
    iterationTimeoutMs: 300_000,
    perIterationOutputCapBytes: 100_000,
    tracer: undefined,
  });

  const agent = new Agent({
    container,
    tools,
    providers,
    events,
    pipelines,
    context: ctx,
    maxIterations: 10,
    toolExecutor,
    extensions,
    refreshSystemPrompt: options?.refreshSystemPrompt,
  });
  return { agent, ctx, tools, tmp, sessionStore };
}
