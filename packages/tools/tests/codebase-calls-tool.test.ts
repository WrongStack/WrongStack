import { ToolValidationError } from '@wrongstack/contracts/types';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { codebaseCallsTool } from '../src/codebase-index/codebase-calls-tool.js';
import { codebaseIncomingCallsTool } from '../src/codebase-index/codebase-incoming-calls-tool.js';
import { codebaseOutgoingCallsTool } from '../src/codebase-index/codebase-outgoing-calls-tool.js';

const mockCtx = { projectRoot: process.cwd(), cwd: process.cwd() } as never;
const opts = { signal: new AbortController().signal };

describe('codebase-calls tool', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('rejects empty symbol and invalid direction', async () => {
    await expect(codebaseCallsTool.execute({ symbol: '   ' }, mockCtx, opts)).rejects.toThrow(
      ToolValidationError,
    );
    await expect(
      codebaseCallsTool.execute({ symbol: 'foo', direction: 'sideways' as never }, mockCtx, opts),
    ).rejects.toThrow(ToolValidationError);
  });

  it('defaults to incoming calls and forwards query options', async () => {
    const incomingSpy = vi.spyOn(codebaseIncomingCallsTool, 'execute').mockResolvedValue({
      symbol: 'foo',
      calls: [],
      total: 2,
    });
    const outgoingSpy = vi.spyOn(codebaseOutgoingCallsTool, 'execute');

    const result = await codebaseCallsTool.execute(
      { symbol: 'foo', file: 'src/a.ts', limit: 10, transitive: true },
      mockCtx,
      opts,
    );

    expect(incomingSpy).toHaveBeenCalledWith(
      { symbol: 'foo', file: 'src/a.ts', limit: 10, transitive: true },
      mockCtx,
      opts,
    );
    expect(outgoingSpy).not.toHaveBeenCalled();
    expect(result).toEqual({
      symbol: 'foo',
      direction: 'incoming',
      incoming: { symbol: 'foo', calls: [], total: 2 },
      total: 2,
    });
  });

  it('routes outgoing calls only when direction="outgoing"', async () => {
    const incomingSpy = vi.spyOn(codebaseIncomingCallsTool, 'execute');
    const outgoingSpy = vi.spyOn(codebaseOutgoingCallsTool, 'execute').mockResolvedValue({
      symbol: 'bar',
      calls: [],
      total: 3,
    });

    const result = await codebaseCallsTool.execute(
      { symbol: 'bar', direction: 'outgoing' },
      mockCtx,
      opts,
    );

    expect(incomingSpy).not.toHaveBeenCalled();
    expect(outgoingSpy).toHaveBeenCalledWith({ symbol: 'bar' }, mockCtx, undefined);
    expect(result).toEqual({
      symbol: 'bar',
      direction: 'outgoing',
      outgoing: { symbol: 'bar', calls: [], total: 3 },
      total: 3,
    });
  });

  it('queries both incoming and outgoing in parallel when direction="both"', async () => {
    const incomingSpy = vi.spyOn(codebaseIncomingCallsTool, 'execute').mockResolvedValue({
      symbol: 'baz',
      calls: [],
      total: 4,
    });
    const outgoingSpy = vi.spyOn(codebaseOutgoingCallsTool, 'execute').mockResolvedValue({
      symbol: 'baz',
      calls: [],
      total: 5,
    });

    const result = await codebaseCallsTool.execute(
      { symbol: 'baz', direction: 'both' },
      mockCtx,
      opts,
    );

    expect(incomingSpy).toHaveBeenCalledTimes(1);
    expect(outgoingSpy).toHaveBeenCalledTimes(1);
    expect(result.direction).toBe('both');
    expect(result.total).toBe(9);
    expect(result.incoming?.total).toBe(4);
    expect(result.outgoing?.total).toBe(5);
  });
});
