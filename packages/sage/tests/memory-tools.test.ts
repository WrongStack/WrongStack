import { describe, expect, it, vi } from 'vitest';
import { isSageService } from '../src/service-guard.js';
import { createSageTools } from '../src/tools/memory-tools.js';

import { createMockService } from './memory-tools-service-fixture.js';

describe('isSageService', () => {
  it('accepts the complete service contract', () => {
    expect(isSageService(createMockService())).toBe(true);
  });

  it('rejects partial duck types before their tools are exposed', () => {
    const partial = createMockService();
    delete (partial as unknown as Record<string, unknown>)['findMemoriesForFile'];

    expect(isSageService(partial)).toBe(false);
  });
});

describe('createSageTools', () => {
  it('returns 15 tools with correct names', () => {
    const service = createMockService();
    const tools = createSageTools(service);
    expect(tools).toHaveLength(15);
    expect(tools.map((t) => t.name)).toEqual([
      'memory_for_file',
      'memory_for_path',
      'memory_search',
      'memory_search_explain',
      'memory_graph',
      'memory_gather_batch',
      'memory_verify',
      'memory_hygiene',
      'memory_candidates',
      'remember',
      'forget',
      'memory_update',
      'memory_delete',
      'memory_recover',
      'memory_backfill_recoverable',
    ]);
  });

  it('all tools have expected shape', () => {
    const tools = createSageTools(createMockService());
    for (const tool of tools) {
      expect(tool.category).toBeDefined();
      expect(tool.description).toBeDefined();
      expect(tool.inputSchema).toBeDefined();
      expect(typeof tool.execute).toBe('function');
    }
  });
});

describe('memory_for_file tool', () => {
  it('calls findMemoriesForFile with the provided path and cursor range, defaulting showSuperseded=true and showDeleted=false', async () => {
    const findMemoriesForFile = vi.fn().mockResolvedValue({
      filePath: 'src/file.ts',
      primaryMatches: [],
      symbolMatches: [],
      relatedMatches: [],
      totalCount: 0,
      activeCount: 0,
      supersededCount: 0,
      reviewPendingCount: 0,
    });
    const service = createMockService();
    service.findMemoriesForFile = findMemoriesForFile;

    const tool = createSageTools(service)[0]!;
    const signal = new AbortController().signal;
    await tool.execute(
      { path: 'src/file.ts', lineStart: 42, lineEnd: 60, limit: 5 },
      {} as never,
      { signal } as never,
    );

    expect(findMemoriesForFile).toHaveBeenCalledWith('src/file.ts', {
      lineStart: 42,
      lineEnd: 60,
      limit: 5,
      includeSuperseded: true, // default true
      includeDeleted: false, // default false
    });
  });

  it('omits lineStart/lineEnd when not provided and forwards showDeleted=true verbatim', async () => {
    const findMemoriesForFile = vi.fn().mockResolvedValue({
      filePath: 'src/x.ts',
      primaryMatches: [],
      symbolMatches: [],
      relatedMatches: [],
      totalCount: 0,
      activeCount: 0,
      supersededCount: 0,
      reviewPendingCount: 0,
    });
    const service = createMockService();
    service.findMemoriesForFile = findMemoriesForFile;

    const tool = createSageTools(service)[0]!;
    const signal = new AbortController().signal;
    await tool.execute(
      { path: 'src/x.ts', showDeleted: true, showSuperseded: false },
      {} as never,
      { signal } as never,
    );

    const call = findMemoriesForFile.mock.calls[0]!;
    expect(call[0]).toBe('src/x.ts');
    // Cursor fields must be absent (no undefined keys leaking through).
    expect('lineStart' in (call[1] as object)).toBe(false);
    expect('lineEnd' in (call[1] as object)).toBe(false);
    expect((call[1] as { includeSuperseded: boolean }).includeSuperseded).toBe(false);
    expect((call[1] as { includeDeleted: boolean }).includeDeleted).toBe(true);
  });

  it('throws on abort', async () => {
    const tool = createSageTools(createMockService())[0]!;
    const abort = new AbortController();
    abort.abort();
    await expect(
      tool.execute({ path: 'x' }, {} as never, { signal: abort.signal } as never),
    ).rejects.toThrow();
  });
});

describe('memory_for_path tool', () => {
  it('calls retrieveForPath with includeAncestors: true and default limit 20', async () => {
    const retrieveForPath = vi.fn().mockResolvedValue([]);
    const service = createMockService();
    service.retrieveForPath = retrieveForPath;

    const tools = createSageTools(service);
    const tool = tools[1]!;
    await tool.execute(
      { path: 'src/' },
      {} as never,
      { signal: new AbortController().signal } as never,
    );

    expect(retrieveForPath).toHaveBeenCalledWith({
      path: 'src/',
      limit: 20,
      includeAncestors: true,
    });
  });
});

describe('memory_search tool', () => {
  it('calls searchSage with limit default 20 and active only', async () => {
    const searchSage = vi.fn().mockResolvedValue([]);
    const service = createMockService();
    service.searchSage = searchSage;

    const tools = createSageTools(service);
    const tool = tools[2]!;
    await tool.execute(
      { query: 'test query' },
      {} as never,
      { signal: new AbortController().signal } as never,
    );

    expect(searchSage).toHaveBeenCalledWith('test query', {
      limit: 20,
      includeStatuses: ['active'],
    });
  });

  it('includes stale when include_stale is true', async () => {
    const searchSage = vi.fn().mockResolvedValue([]);
    const service = createMockService();
    service.searchSage = searchSage;

    const tools = createSageTools(service);
    const tool = tools[2]!;
    await tool.execute(
      { query: 'test', include_stale: true },
      {} as never,
      { signal: new AbortController().signal } as never,
    );

    expect(searchSage).toHaveBeenCalledWith('test', {
      limit: 20,
      includeStatuses: ['active', 'stale'],
    });
  });
});

describe('memory_graph tool', () => {
  it('calls graphFor with defaults', async () => {
    const graphFor = vi.fn().mockResolvedValue([]);
    const service = createMockService();
    service.graphFor = graphFor;

    const tools = createSageTools(service);
    const tool = tools.find((t) => t.name === 'memory_graph')!;
    await tool.execute(
      { query: 'test' },
      {} as never,
      { signal: new AbortController().signal } as never,
    );

    expect(graphFor).toHaveBeenCalledWith('test', 2, 100);
  });
});

describe('memory_gather_batch tool', () => {
  it('calls listSagePage with provided filters and returns GatherBatchResult', async () => {
    const listSagePage = vi.fn().mockResolvedValue({
      memories: [{ id: 'mem_1', text: 'Alpha', kind: 'fact', status: 'active' }],
      nextCursor: null,
      total: 1,
      statusCounts: { active: 1 },
    });
    const service = createMockService();
    service.listSagePage = listSagePage;

    const tools = createSageTools(service);
    const tool = tools.find((t) => t.name === 'memory_gather_batch')!;
    expect(tool.name).toBe('memory_gather_batch');

    const result = (await tool.execute(
      { kind: 'fact', limit: 10, includeRelations: false } as never,
      {} as never,
      { signal: new AbortController().signal } as never,
    )) as {
      memories: unknown[];
      relations: unknown[];
      relationsScannedAt: number;
      nextCursor: string | null;
      total: number;
    };

    expect(listSagePage).toHaveBeenCalledWith(expect.objectContaining({ kind: 'fact', limit: 10 }));
    expect(result.memories).toHaveLength(1);
    expect(result.relations).toEqual([]);
    expect(result.relationsScannedAt).toBe(0);
    expect(result.nextCursor).toBeNull();
    expect(result.total).toBe(1);
  });

  it('gathers graph relations by default and sets relationsScannedAt', async () => {
    const listSagePage = vi.fn().mockResolvedValue({
      memories: [
        { id: 'mem_1', text: 'First', status: 'active' },
        { id: 'mem_2', text: 'Second', status: 'active' },
      ],
      nextCursor: 'cursor_abc',
      total: 2,
      statusCounts: { active: 2 },
    });
    const graphFor = vi
      .fn()
      .mockResolvedValue([
        { id: 'edge_1', sourceId: 'mem_1', targetId: 'mem_2', relation: 'related' },
      ]);
    const service = createMockService();
    service.listSagePage = listSagePage;
    service.graphFor = graphFor;

    const tool = createSageTools(service).find((t) => t.name === 'memory_gather_batch')!;
    const result = (await tool.execute(
      {} as never,
      {} as never,
      { signal: new AbortController().signal } as never,
    )) as {
      relations: unknown[];
      relationsScannedAt: number;
      nextCursor: string | null;
    };

    expect(graphFor).toHaveBeenCalledTimes(2);
    expect(graphFor).toHaveBeenCalledWith('mem_1', 1, 100);
    expect(graphFor).toHaveBeenCalledWith('mem_2', 1, 100);
    expect(result.relations).toHaveLength(1);
    expect(result.relationsScannedAt).toBe(2);
    // nextCursor from page is forwarded
    expect(result.nextCursor).toBe('cursor_abc');
  });

  it('deduplicates graph edges via seen set', async () => {
    const listSagePage = vi.fn().mockResolvedValue({
      memories: [
        { id: 'mem_1', text: 'A', status: 'active' },
        { id: 'mem_2', text: 'B', status: 'active' },
      ],
      nextCursor: null,
      total: 2,
      statusCounts: { active: 2 },
    });
    // Both memories return the same edge id
    const graphFor = vi
      .fn()
      .mockResolvedValue([
        { id: 'edge_shared', sourceId: 'mem_1', targetId: 'mem_2', relation: 'duplicate' },
      ]);
    const service = createMockService();
    service.listSagePage = listSagePage;
    service.graphFor = graphFor;

    const tool = createSageTools(service).find((t) => t.name === 'memory_gather_batch')!;
    const result = (await tool.execute(
      {} as never,
      {} as never,
      { signal: new AbortController().signal } as never,
    )) as {
      relations: unknown[];
      relationsScannedAt: number;
    };

    // Only one copy of the shared edge, not two
    expect(result.relations).toHaveLength(1);
    expect(result.relationsScannedAt).toBe(2);
  });

  it('caps graph relation scan at BATCH_GRAPH_SCAN_LIMIT (10) memories', async () => {
    const memories = Array.from({ length: 15 }, (_, i) => ({
      id: `mem_${i + 1}`,
      text: `Memory ${i + 1}`,
      status: 'active',
    }));
    const listSagePage = vi.fn().mockResolvedValue({
      memories,
      nextCursor: null,
      total: 15,
      statusCounts: { active: 15 },
    });
    const graphFor = vi.fn().mockResolvedValue([]);
    const service = createMockService();
    service.listSagePage = listSagePage;
    service.graphFor = graphFor;

    const tool = createSageTools(service).find((t) => t.name === 'memory_gather_batch')!;
    const result = (await tool.execute(
      {} as never,
      {} as never,
      { signal: new AbortController().signal } as never,
    )) as {
      relations: unknown[];
      relationsScannedAt: number;
    };

    // Only first 10 memories scanned; last 5 untouched
    expect(graphFor).toHaveBeenCalledTimes(10);
    expect(graphFor).toHaveBeenCalledWith('mem_1', 1, 100);
    expect(graphFor).toHaveBeenCalledWith('mem_10', 1, 100);
    expect(graphFor).not.toHaveBeenCalledWith('mem_11', 1, 100);
    expect(result.relationsScannedAt).toBe(10);
  });

  it('swallows graphFor errors for individual memories', async () => {
    const listSagePage = vi.fn().mockResolvedValue({
      memories: [
        { id: 'mem_1', text: 'A', status: 'active' },
        { id: 'mem_2', text: 'B', status: 'active' },
      ],
      nextCursor: null,
      total: 2,
      statusCounts: { active: 2 },
    });
    const graphFor = vi
      .fn()
      .mockResolvedValueOnce([
        { id: 'edge_ok', sourceId: 'mem_1', targetId: 'mem_3', relation: 'r' },
      ])
      .mockRejectedValueOnce(new Error('graph lookup failed'));
    const service = createMockService();
    service.listSagePage = listSagePage;
    service.graphFor = graphFor;

    const tool = createSageTools(service).find((t) => t.name === 'memory_gather_batch')!;
    const result = (await tool.execute(
      {} as never,
      {} as never,
      { signal: new AbortController().signal } as never,
    )) as {
      relations: unknown[];
      relationsScannedAt: number;
    };

    // One edge from mem_1, mem_2's error swallowed
    expect(result.relations).toHaveLength(1);
    expect(result.relationsScannedAt).toBe(2);
  });

  it('fails the call when every graph lookup fails (outage, not "no relations")', async () => {
    const service = createMockService();
    service.listSagePage = vi.fn().mockResolvedValue({
      memories: [
        { id: 'mem_1', text: 'A', status: 'active' },
        { id: 'mem_2', text: 'B', status: 'active' },
      ],
      nextCursor: null,
      total: 2,
      statusCounts: { active: 2 },
    });
    service.graphFor = vi.fn().mockRejectedValue(new Error('graph store closed'));

    const tool = createSageTools(service).find((t) => t.name === 'memory_gather_batch')!;
    await expect(
      tool.execute({} as never, {} as never, { signal: new AbortController().signal } as never),
    ).rejects.toThrow(/relation lookup failed for all 2 memories \(graph store closed\)/);
  });

  it('throws on abort signal', async () => {
    const tool = createSageTools(createMockService()).find((t) => t.name === 'memory_graph')!;
    const abort = new AbortController();
    abort.abort();
    await expect(
      tool.execute({} as never, {} as never, { signal: abort.signal } as never),
    ).rejects.toThrow();
  });
});
