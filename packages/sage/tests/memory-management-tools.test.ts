import { describe, expect, it, vi } from 'vitest';
import { createSageTools } from '../src/tools/memory-tools.js';

import { createMockService } from './memory-tools-service-fixture.js';

describe('memory_verify tool', () => {
  it('calls verify with memory_id', async () => {
    const verify = vi.fn().mockResolvedValue([]);
    const service = createMockService();
    service.verify = verify;

    const tools = createSageTools(service);
    const tool = tools.find((t) => t.name === 'memory_verify')!;
    const signal = new AbortController().signal;
    await tool.execute({ memory_id: 'mem_123' }, {} as never, { signal } as never);

    expect(verify).toHaveBeenCalledWith('mem_123', signal);
  });

  it('calls verify without memory_id', async () => {
    const verify = vi.fn().mockResolvedValue([]);
    const service = createMockService();
    service.verify = verify;

    const tools = createSageTools(service);
    const tool = tools.find((t) => t.name === 'memory_verify')!;
    const signal = new AbortController().signal;
    await tool.execute({}, {} as never, { signal } as never);

    expect(verify).toHaveBeenCalledWith(undefined, signal);
  });

  it('fails the call for an unknown memory_id instead of returning []', async () => {
    const verify = vi.fn().mockResolvedValue([]);
    const service = createMockService();
    service.verify = verify;
    service.getSage = vi.fn().mockResolvedValue(null);

    const tool = createSageTools(service).find((t) => t.name === 'memory_verify')!;
    await expect(
      tool.execute(
        { memory_id: 'mem_missing' },
        {} as never,
        { signal: new AbortController().signal } as never,
      ),
    ).rejects.toThrow(/SAGE "mem_missing" not found/);
    expect(verify).not.toHaveBeenCalled();
  });
});

describe('memory_hygiene tool', () => {
  it('calls hygiene with options', async () => {
    const hygiene = vi.fn().mockResolvedValue({
      examined: 5,
      startedAt: '',
      completedAt: '',
      deduplicated: 0,
      superseded: 0,
      contradicted: 0,
      staled: 0,
      archived: 0,
      deleted: 0,
      verified: 0,
    });
    const service = createMockService();
    service.hygiene = hygiene;

    const tools = createSageTools(service);
    const tool = tools.find((t) => t.name === 'memory_hygiene')!;
    const signal = new AbortController().signal;
    await tool.execute({ retentionDays: 30 }, {} as never, { signal } as never);

    expect(hygiene).toHaveBeenCalledWith({ retentionDays: 30 }, signal);
  });
});

describe('memory_candidates tool', () => {
  it('lists candidates by default', async () => {
    const listCandidates = vi.fn().mockResolvedValue([]);
    const service = createMockService();
    service.listCandidates = listCandidates;

    const tools = createSageTools(service);
    const tool = tools.find((t) => t.name === 'memory_candidates')!;
    const signal = new AbortController().signal;
    await tool.execute({}, {} as never, { signal } as never);

    expect(listCandidates).toHaveBeenCalledWith(false);
  });

  it('lists candidates with include_resolved', async () => {
    const listCandidates = vi.fn().mockResolvedValue([]);
    const service = createMockService();
    service.listCandidates = listCandidates;

    const tools = createSageTools(service);
    const tool = tools.find((t) => t.name === 'memory_candidates')!;
    await tool.execute(
      { include_resolved: true },
      {} as never,
      { signal: new AbortController().signal } as never,
    );

    expect(listCandidates).toHaveBeenCalledWith(true);
  });

  it('accepts a candidate', async () => {
    const acceptCandidate = vi.fn().mockResolvedValue({ id: 'mem_1', text: 'Accepted' });
    const service = createMockService();
    service.acceptCandidate = acceptCandidate;

    const tools = createSageTools(service);
    const tool = tools.find((t) => t.name === 'memory_candidates')!;
    await tool.execute(
      { action: 'accept', candidate_id: 'cand_1' },
      {} as never,
      { signal: new AbortController().signal } as never,
    );

    expect(acceptCandidate).toHaveBeenCalledWith('cand_1');
  });

  it('rejects a candidate', async () => {
    const rejectCandidate = vi.fn().mockResolvedValue(true);
    const service = createMockService();
    service.rejectCandidate = rejectCandidate;

    const tools = createSageTools(service);
    const tool = tools.find((t) => t.name === 'memory_candidates')!;
    const result = await tool.execute(
      { action: 'reject', candidate_id: 'cand_1', reason: 'Not needed' },
      {} as never,
      { signal: new AbortController().signal } as never,
    );

    expect(rejectCandidate).toHaveBeenCalledWith('cand_1', 'Not needed');
    expect(result).toEqual({ rejected: true });
  });

  it('validates candidate_id required for accept/reject', async () => {
    const tools = createSageTools(createMockService());
    const tool = tools.find((t) => t.name === 'memory_candidates')!;
    const errors = tool.validate?.({ action: 'accept' }) ?? [];
    expect(errors).toContain('candidate_id is required for accept or reject');
  });

  it('proposes a candidate with review metadata encoded on tags', async () => {
    const createCandidate = vi.fn().mockResolvedValue({ id: 'candidate_new', status: 'pending' });
    const service = createMockService();
    service.createCandidate = createCandidate;

    const tools = createSageTools(service);
    const tool = tools.find((t) => t.name === 'memory_candidates')!;
    await tool.execute(
      {
        action: 'propose',
        text: 'Outdated convention about callbacks',
        kind: 'convention',
        reason: 'noise',
        suggested_action: 'delete',
        memory_id: 'mem_old',
      },
      {} as never,
      { signal: new AbortController().signal } as never,
    );

    expect(createCandidate).toHaveBeenCalledWith({
      text: 'Outdated convention about callbacks',
      kind: 'convention',
      targetMemoryId: 'mem_old',
      reviewReason: 'noise',
      suggestedAction: 'delete',
    });
  });

  it('requires text for propose', async () => {
    const tools = createSageTools(createMockService());
    const tool = tools.find((t) => t.name === 'memory_candidates')!;
    const errors = tool.validate?.({ action: 'propose' }) ?? [];
    expect(errors).toContain('text is required for propose');
  });

  it('resolves a candidate by applying the decision to the target memory', async () => {
    const resolveCandidate = vi
      .fn()
      .mockResolvedValue({ candidateId: 'cand_1', decision: 'delete', applied: true });
    const service = createMockService();
    service.resolveCandidate = resolveCandidate;

    const tools = createSageTools(service);
    const tool = tools.find((t) => t.name === 'memory_candidates')!;
    const result = await tool.execute(
      { action: 'resolve', candidate_id: 'cand_1', decision: 'delete', reason: 'noise' },
      {} as never,
      { signal: new AbortController().signal } as never,
    );

    expect(resolveCandidate).toHaveBeenCalledWith('cand_1', 'delete', 'noise');
    expect(result).toEqual({ candidateId: 'cand_1', decision: 'delete', applied: true });
  });

  it('requires candidate_id and decision for resolve', async () => {
    const tools = createSageTools(createMockService());
    const tool = tools.find((t) => t.name === 'memory_candidates')!;
    expect(tool.validate?.({ action: 'resolve' }) ?? []).toContain(
      'candidate_id is required for resolve',
    );
    expect(tool.validate?.({ action: 'resolve', candidate_id: 'cand_1' }) ?? []).toContain(
      'decision is required for resolve (delete|archive|keep)',
    );
  });

  it('validation passes for accept with candidate_id', async () => {
    const tools = createSageTools(createMockService());
    const tool = tools.find((t) => t.name === 'memory_candidates')!;
    const errors = tool.validate?.({ action: 'accept', candidate_id: 'cand_1' }) ?? [];
    expect(errors).toHaveLength(0);
  });

  it('validation passes for list action', async () => {
    const tools = createSageTools(createMockService());
    const tool = tools.find((t) => t.name === 'memory_candidates')!;
    const errors = tool.validate?.({ action: 'list' }) ?? [];
    expect(errors).toHaveLength(0);
  });
});

describe('remember tool (structured write)', () => {
  it('forwards full structured args to rememberSage', async () => {
    const rememberSage = vi
      .fn()
      .mockResolvedValue({ id: 'mem_1', kind: 'decision', text: 'x', tags: [] });
    const service = createMockService();
    service.rememberSage = rememberSage;

    const tool = createSageTools(service).find((t) => t.name === 'remember')!;
    expect(tool.name).toBe('remember');
    await tool.execute(
      {
        text: 'Use pnpm v9',
        kind: 'convention',
        scope: 'project',
        tags: ['pnpm'],
        anchors: [{ type: 'file', path: 'package.json' }],
        audience: { roles: ['reviewer'] },
        importance: 0.9,
        supersedes: ['mem_old'],
      } as never,
      {} as never,
      { signal: new AbortController().signal } as never,
    );

    expect(rememberSage).toHaveBeenCalledWith(
      expect.objectContaining({
        text: 'Use pnpm v9',
        kind: 'convention',
        scope: 'project',
        tags: ['pnpm'],
        anchors: [{ type: 'file', path: 'package.json' }],
        audience: { roles: ['reviewer'] },
        importance: 0.9,
        supersedes: ['mem_old'],
      }),
    );
  });

  it('auto-detects agent role from ctx.meta when no explicit audience is given', async () => {
    const rememberSage = vi
      .fn()
      .mockResolvedValue({ id: 'mem_2', kind: 'convention', text: 'x', tags: [] });
    const service = createMockService();
    service.rememberSage = rememberSage;

    const tool = createSageTools(service).find((t) => t.name === 'remember')!;
    await tool.execute(
      { text: 'Always verify migration reversibility.' } as never,
      { meta: { agentRole: 'reviewer' } } as never,
      { signal: new AbortController().signal } as never,
    );

    expect(rememberSage).toHaveBeenCalledWith(
      expect.objectContaining({
        text: 'Always verify migration reversibility.',
        audience: { roles: ['reviewer'] },
      }),
    );
  });

  it('does not auto-detect when ctx.meta has no agentRole (leader agent)', async () => {
    const rememberSage = vi
      .fn()
      .mockResolvedValue({ id: 'mem_3', kind: 'fact', text: 'x', tags: [] });
    const service = createMockService();
    service.rememberSage = rememberSage;

    const tool = createSageTools(service).find((t) => t.name === 'remember')!;
    await tool.execute(
      { text: 'General project note.' } as never,
      { meta: {} } as never,
      { signal: new AbortController().signal } as never,
    );

    expect(rememberSage).toHaveBeenCalledWith(
      expect.objectContaining({
        text: 'General project note.',
        audience: undefined,
      }),
    );
  });

  it('explicit audience wins over auto-detected role', async () => {
    const rememberSage = vi
      .fn()
      .mockResolvedValue({ id: 'mem_4', kind: 'fact', text: 'x', tags: [] });
    const service = createMockService();
    service.rememberSage = rememberSage;

    const tool = createSageTools(service).find((t) => t.name === 'remember')!;
    await tool.execute(
      {
        text: 'Scoped memory.',
        audience: { roles: ['refactor-planner'], taskTypes: ['refactor'] },
      } as never,
      { meta: { agentRole: 'reviewer' } } as never,
      { signal: new AbortController().signal } as never,
    );

    expect(rememberSage).toHaveBeenCalledWith(
      expect.objectContaining({
        text: 'Scoped memory.',
        audience: { roles: ['refactor-planner'], taskTypes: ['refactor'] },
      }),
    );
  });

  it('no_auto_audience flag prevents auto-scoping despite having a role', async () => {
    const rememberSage = vi
      .fn()
      .mockResolvedValue({ id: 'mem_5', kind: 'fact', text: 'x', tags: [] });
    const service = createMockService();
    service.rememberSage = rememberSage;

    const tool = createSageTools(service).find((t) => t.name === 'remember')!;
    await tool.execute(
      { text: 'General note from a subagent.', no_auto_audience: true } as never,
      { meta: { agentRole: 'reviewer', mode: 'teach' } } as never,
      { signal: new AbortController().signal } as never,
    );

    expect(rememberSage).toHaveBeenCalledWith(
      expect.objectContaining({
        text: 'General note from a subagent.',
        audience: undefined,
      }),
    );
  });
});

describe('forget tool', () => {
  it('calls forget with query and default scope', async () => {
    const forget = vi.fn().mockResolvedValue(2);
    const service = createMockService();
    service.forget = forget;

    const tool = createSageTools(service).find((t) => t.name === 'forget')!;
    expect(tool.name).toBe('forget');
    const result = await tool.execute(
      { query: 'stale note' } as never,
      {} as never,
      { signal: new AbortController().signal } as never,
    );

    expect(forget).toHaveBeenCalledWith('stale note', 'project-memory');
    expect(result).toEqual({ removed: 2, scope: 'project-memory' });
  });

  // `forget` is strictly more destructive than `memory_delete` — one query,
  // every match — yet it shipped with no `force` gate while `memory_delete`
  // required one for a single entry. Both are `permission: 'confirm'` +
  // `riskTier: 'standard'`, so any surface that exposes one exposes the other.
  describe('bulk-delete gate', () => {
    function forgetTool() {
      return createSageTools(createMockService()).find((t) => t.name === 'forget')!;
    }

    it('requires force: true, like memory_delete', () => {
      const errors = forgetTool().validate?.({ query: 'stale note' } as never);
      expect(errors?.join(' ')).toContain('force: true is required');
    });

    it('accepts a specific query with force: true', () => {
      expect(forgetTool().validate?.({ query: 'stale note', force: true } as never)).toEqual([]);
    });

    it('refuses a query short enough to match everything, even with force', () => {
      // `forget({ query: 'e' })` was the reported knowledge-base wipe.
      const errors = forgetTool().validate?.({ query: 'e', force: true } as never);
      expect(errors?.join(' ')).toContain('at least 3 characters');
    });

    it('declares force as required in its input schema', () => {
      const schema = forgetTool().inputSchema as { required?: string[] };
      expect(schema.required).toContain('force');
    });

    it('is gated no more weakly than memory_delete, its narrower sibling', () => {
      const tools = createSageTools(createMockService());
      const forget = tools.find((t) => t.name === 'forget')!;
      const del = tools.find((t) => t.name === 'memory_delete')!;
      // Same exposure tier — so the same authorization floor.
      expect(forget.permission).toBe(del.permission);
      expect(forget.riskTier).toBe(del.riskTier);
      expect(typeof forget.validate).toBe('function');
      expect(forget.validate?.({ query: 'anything' } as never)).not.toEqual([]);
    });
  });
});

describe('memory_update tool', () => {
  it('applies a patch by id and requires at least one field', async () => {
    const updateSage = vi
      .fn()
      .mockResolvedValue({ id: 'mem_1', kind: 'fact', status: 'stale', text: 'x' });
    const service = createMockService();
    service.updateSage = updateSage;

    const tool = createSageTools(service).find((t) => t.name === 'memory_update')!;
    expect(tool.name).toBe('memory_update');
    expect(tool.validate?.({ id: 'mem_1' } as never)).toContain(
      'at least one field to update is required',
    );

    await tool.execute(
      { id: 'mem_1', status: 'stale', tags: ['x'] } as never,
      {} as never,
      { signal: new AbortController().signal } as never,
    );
    expect(updateSage).toHaveBeenCalledWith('mem_1', { status: 'stale', tags: ['x'] });
  });
});

describe('memory_delete tool', () => {
  it('soft-deletes by id with force authorization', async () => {
    const deleteSage = vi.fn().mockResolvedValue(undefined);
    const service = createMockService();
    service.deleteSage = deleteSage;

    const tool = createSageTools(service).find((t) => t.name === 'memory_delete')!;
    expect(tool.name).toBe('memory_delete');
    const result = await tool.execute(
      { id: 'mem_1', reason: 'obsolete', force: true } as never,
      {} as never,
      { signal: new AbortController().signal } as never,
    );

    expect(deleteSage).toHaveBeenCalledWith('mem_1', 'obsolete', { force: true });
    expect(result).toEqual({ deleted: true, id: 'mem_1' });
  });

  it('rejects deletion without force', async () => {
    const tool = createSageTools(createMockService()).find((t) => t.name === 'memory_delete')!;
    const errors = tool.validate?.({ id: 'mem_1', reason: 'test' } as never) ?? [];
    expect(errors).toContain(
      'force: true is required to delete any memory. This prevents accidental or autonomous deletions. Pass force: true to authorize; the override is audit-logged. For non-destructive review, use memory_candidates({ action: "propose" }) instead.',
    );
  });

  it('safely executes memory tools without opts and falls back to ctx.signal', async () => {
    const service = createMockService();
    const tools = createSageTools(service);
    const ctx = {} as never;

    const rememberTool = tools.find((t) => t.name === 'remember')!;
    const searchTool = tools.find((t) => t.name === 'memory_search')!;
    const forgetTool = tools.find((t) => t.name === 'forget')!;

    const rememberRes = await Reflect.apply(rememberTool.execute, rememberTool, [
      { text: 'test note' },
      ctx,
    ]);
    expect(rememberRes).toHaveProperty('id');

    const searchRes = await Reflect.apply(searchTool.execute, searchTool, [{ query: 'test' }, ctx]);
    expect(Array.isArray(searchRes)).toBe(true);

    const forgetRes = await Reflect.apply(forgetTool.execute, forgetTool, [{ query: 'test' }, ctx]);
    expect(forgetRes).toHaveProperty('removed');

    const ac = new AbortController();
    ac.abort();
    const ctxWithSignal = { signal: ac.signal } as never;
    await expect(
      Reflect.apply(rememberTool.execute, rememberTool, [{ text: 'test note' }, ctxWithSignal]),
    ).rejects.toThrow();
  });
});
