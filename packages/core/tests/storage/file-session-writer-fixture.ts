import { vi } from 'vitest';
import type { SessionMetadata } from '../../src/index.js';
// ---------------------------------------------------------------------------
// Mock the underlying append-only file handle
// ---------------------------------------------------------------------------
export function mockHandle(): Record<
  'appendFile' | 'close' | 'write' | 'datasync' | 'stat',
  ReturnType<typeof vi.fn>
> {
  return {
    appendFile: vi.fn().mockResolvedValue(undefined),
    close: vi.fn().mockResolvedValue(undefined),
    write: vi.fn().mockResolvedValue(undefined),
    datasync: vi.fn().mockResolvedValue(undefined),
    stat: vi.fn().mockResolvedValue({ size: 1000 }),
  };
}

// ---------------------------------------------------------------------------
// Test helpers
// ---------------------------------------------------------------------------
export const now = () => new Date().toISOString();

export function makeMeta(): Omit<SessionMetadata, 'startedAt'> {
  return { id: TEST_ID, model: 'gpt-4', provider: 'openai' };
}

export const TEST_ID = '2026-01-01/sess_test';
export const STARTED_AT = '2026-01-01T00:00:00.000Z';
