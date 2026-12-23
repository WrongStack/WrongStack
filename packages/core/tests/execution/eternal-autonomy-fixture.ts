import { EventBus } from '@wrongstack/contracts/kernel/events';
import { createBoard, getBoard, listBoards, removeBoard } from '@wrongstack/kanban';
import { addTask, updateTask } from '@wrongstack/kanban/test-support';
import { vi } from 'vitest';
import type { Agent } from '../../src/core/agent.js';
import { setBoardStorePort } from '../../src/storage/board-store-port.js';

setBoardStorePort({ addTask, createBoard, getBoard, listBoards, removeBoard, updateTask });

export interface MockAgentSetup {
  todos?: Array<{ id: string; content: string; status: 'pending' | 'in_progress' | 'completed' }>;
  runImpl?: (input: unknown) => Promise<{ status: string; iterations: number; finalText?: string }>;
  tokenCounter?: {
    total: () => { input: number; output: number };
    estimateCost: () => { total: number };
    currentRequestTokens?: () => { input: number; cacheRead: number; cacheWrite: number };
  };
}

export function makeMockAgent(setup: MockAgentSetup = {}): Agent {
  const events = new EventBus();
  const ctx = {
    todos: setup.todos ?? [],
    tokenCounter: setup.tokenCounter,
    // Goal coordination writes durable board events for the session running
    // the autonomy loop.
    eventSessionId: () => '2026-08-26/sess_01TESTETERNALAUTONOMY000',
  };
  const runMock = vi.fn(async (input: unknown) => {
    if (setup.runImpl) return setup.runImpl(input);
    return { status: 'done', iterations: 1, finalText: 'ok' };
  });
  return {
    run: runMock,
    register: vi.fn(),
    use: vi.fn(),
    container: null,
    tools: null,
    providers: null,
    events,
    pipelines: null,
    ctx,
  } as never as Agent;
}
