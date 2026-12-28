import { ESSENTIAL_ROLES } from '@wrongstack/agent-catalog';
import { EventBus } from '@wrongstack/contracts/kernel/events';
import type { SubagentRunOutcome } from '@wrongstack/contracts/types/multi-agent';
import type { Tool } from '@wrongstack/contracts/types/tool';
import { ToolCapabilities } from '@wrongstack/core/security';
import { describe, expect, it, vi } from 'vitest';
import { createDelegateTool, type DelegateHost } from '../src/delegate-tool.js';
import { Director } from '../src/director.js';
import { FLEET_ROSTER } from '../src/fleet.js';
import {
  BOUNDARY,
  buildHost,
  buildLiveDirector,
  exec,
  fakeDirector,
  TEST_SESSION_ID,
} from './delegate-tool-fixtures.js';

/**
 * Tests the `delegate` LLM-callable tool. The tool is the
 * one-call-does-everything entry point that auto-promotes the host to
 * director mode if needed, spawns a subagent, assigns the task, and
 * returns the result. These tests cover:
 *
 *  - successful end-to-end delegation through a role
 *  - successful delegation with explicit name/provider/model
 *  - error path: unknown role
 *  - error path: no role + no name
 *  - error path: missing task
 *  - timeout path
 *  - host that refuses promotion (legacy non-director path)
 *  - auto-promotion: ensureDirector returns null then promoteToDirector succeeds
 */

describe('createDelegateTool', () => {
  let director: Director;
  it('declares subagent.spawn capability for subagent guards', () => {
    const tool = createDelegateTool({ host: buildHost(null) });
    expect(tool.capabilities).toContain(ToolCapabilities.SUBAGENT_SPAWN);
  });

  // Regression for H-10 (AT-03):
  //   part (a): the previous `permission:'auto'` combined with the
  //     spawned worker's `WIDE_SUBAGENT_CAPABILITIES` (SHELL_ARBITRARY,
  //     SHELL_RESTRICTED, SHELL_EXEC, PACKAGE_INSTALL, FS_WRITE) made
  //     every delegation a zero-prompt-surface shell+install+write grant
  //     to a model-chosen nickname.
  //   part (b): no `subjectKey`/`subjectFields` meant the approval
  //     subject fell through to `input.name` — the worker nickname
  //     the model picked.
  // The fix: `permission:'confirm'` and `subjectKey:'name'`.
  it('names installed external agents under provider only when there are some', () => {
    const providerText = (tool: Tool) =>
      String(
        (tool.inputSchema as { properties: { provider: { description: string } } }).properties
          .provider.description,
      );
    const plain = createDelegateTool({ host: buildHost(null) });
    expect(providerText(plain)).not.toContain('acp');
    const withClaude = createDelegateTool({
      host: buildHost(null),
      externalAgents: ['claude-code'],
    });
    expect(providerText(withClaude)).toContain('"acp" with `name` set to');
    expect(providerText(withClaude)).toContain('(claude-code)');
    expect(providerText(withClaude).length).toBeLessThanOrEqual(768);
  });

  it('names the models an external agent serves on `model`, within the wire budget', () => {
    const modelText = (tool: Tool) =>
      String(
        (tool.inputSchema as { properties: { model: { description: string } } }).properties.model
          .description,
      );
    const tool = createDelegateTool({
      host: buildHost(null),
      externalAgents: ['claude-code', 'wrongforge'],
      externalAgentModels: {
        wrongforge: { models: ['m-small', 'm-big'], default: 'm-small' },
      },
    });
    expect(modelText(tool)).toContain(
      'For `wrongforge` (provider "wrongforge"): one of m-small, m-big (default m-small)',
    );
    expect(modelText(tool)).not.toContain('claude-code');
    expect(modelText(tool).length).toBeLessThanOrEqual(768);
    expect(modelText(createDelegateTool({ host: buildHost(null) }))).toBe(
      'Model id within the provider. Defaults to host model.',
    );
  });

  it('prompts on every call (part a) and exposes the name as subject (part b)', () => {
    const tool = createDelegateTool({ host: buildHost(null) });
    expect(tool.permission).toBe('confirm');
    expect(tool.subjectKey).toBe('name');
  });

  it('runs a delegated task end-to-end via roster role', async () => {
    director = buildLiveDirector();
    const tool = createDelegateTool({ host: buildHost(director), roster: FLEET_ROSTER });
    const out = (await exec(
      tool,
      { role: 'bug-hunter', task: 'audit src/parser.ts', ...BOUNDARY },
      null as never,
      { signal: new AbortController().signal },
    )) as { ok: boolean; status?: string; result?: unknown };
    expect(out.ok).toBe(true);
    expect(out.status).toBe('success');
    // The runner echoes `done:${task.description}`; the description now
    // carries the composed boundary block after the objective.
    expect(String(out.result)).toContain('done:audit src/parser.ts');
    expect(String(out.result)).toContain('TASK BOUNDARY');
    expect(String(out.result)).toContain('- Do not modify any files');
  });

  it('can delegate the same roster role more than once', async () => {
    director = buildLiveDirector();
    const tool = createDelegateTool({ host: buildHost(director), roster: FLEET_ROSTER });

    const first = (await exec(
      tool,
      { role: 'security-scanner', task: 'scan command injection', ...BOUNDARY },
      null as never,
      { signal: new AbortController().signal },
    )) as { ok: boolean; subagentId?: string };
    const second = (await exec(
      tool,
      { role: 'security-scanner', task: 'scan path traversal', ...BOUNDARY },
      null as never,
      { signal: new AbortController().signal },
    )) as { ok: boolean; subagentId?: string };

    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    expect(first.subagentId).toMatch(/^security-scanner-/);
    expect(second.subagentId).toMatch(/^security-scanner-/);
    expect(second.subagentId).not.toBe(first.subagentId);
  });

  it('accepts name + provider + model without a roster role', async () => {
    director = buildLiveDirector();
    const tool = createDelegateTool({ host: buildHost(director), roster: FLEET_ROSTER });
    const out = (await exec(
      tool,
      {
        name: 'oneoff',
        provider: 'anthropic',
        model: 'claude-haiku',
        task: 'just do it',
        ...BOUNDARY,
      },
      null as never,
      { signal: new AbortController().signal },
    )) as { ok: boolean; result?: unknown };
    expect(out.ok).toBe(true);
    expect(String(out.result)).toContain('done:just do it');
    expect(String(out.result)).toContain('Out of scope');
  });

  it('rejects unknown role with a helpful error', async () => {
    director = buildLiveDirector();
    const tool = createDelegateTool({ host: buildHost(director), roster: FLEET_ROSTER });
    const events = new EventBus();
    const completed: unknown[] = [];
    events.on('delegate.completed', (e) => completed.push(e));
    const tool2 = createDelegateTool({ host: buildHost(director), roster: FLEET_ROSTER, events });
    await expect(
      exec(tool2, { role: 'does-not-exist', task: 'x', ...BOUNDARY }, null as never, {
        signal: new AbortController().signal,
      }),
    ).rejects.toThrow(/Unknown role/);
    // Input errors never started a delegation, so no outcome line is emitted.
    expect(completed).toHaveLength(0);
    expect(tool.name).toBe('delegate');
  });

  it('rejects when neither role nor name is provided and there is no roster', async () => {
    director = buildLiveDirector();
    const tool = createDelegateTool({ host: buildHost(director) });
    await expect(
      exec(tool, { task: 'x', ...BOUNDARY }, null as never, {
        signal: new AbortController().signal,
      }),
    ).rejects.toThrow(/role.*name/i);
  });

  // The leader's default spawn tool used to throw here, so a leader that could
  // not recall one of ~80 role ids had no way to reach a specialist, and the
  // spawn never reached `/fleet routing` either.
  it('routes the task to a specialist when neither role nor name is given', async () => {
    director = buildLiveDirector();
    const routed: unknown[] = [];
    (director as unknown as { onSpawnRouted: (e: unknown) => void }).onSpawnRouted = (e) =>
      routed.push(e);
    const tool = createDelegateTool({ host: buildHost(director), roster: FLEET_ROSTER });
    const out = (await exec(
      tool,
      {
        task: 'translate the locale files and fix missing i18n keys for the german locale',
        ...BOUNDARY,
      },
      null as never,
      { signal: new AbortController().signal },
    )) as { ok: boolean; subagentId?: string };
    expect(out.ok).toBe(true);
    expect(out.subagentId).toMatch(/^debugger-/);
    const explicit = await exec(
      tool,
      { role: 'i18n', task: 'translate the locale files', ...BOUNDARY },
      null,
      { signal: new AbortController().signal },
    );
    expect(explicit).toMatchObject({ ok: true, subagentId: expect.stringMatching(/^i18n-/) });
    expect(routed).toEqual([
      expect.objectContaining({ role: 'debugger', source: 'description', tool: 'delegate' }),
      expect.objectContaining({ role: 'i18n', source: 'explicit-role', tool: 'delegate' }),
    ]);
  });

  it('records explicit-role and name-only delegations in routing telemetry', async () => {
    director = buildLiveDirector();
    const routed: Array<{ role: string; source: string; tool?: string }> = [];
    (director as unknown as { onSpawnRouted: (e: unknown) => void }).onSpawnRouted = (e) =>
      routed.push(e as { role: string; source: string; tool?: string });
    const tool = createDelegateTool({ host: buildHost(director), roster: FLEET_ROSTER });
    const signal = new AbortController().signal;
    await exec(tool, { role: 'bug-hunter', task: 'audit', ...BOUNDARY }, null as never, { signal });
    await exec(tool, { name: 'oneoff', task: 'do it', ...BOUNDARY }, null as never, { signal });
    expect(routed.map(({ role, source, tool }) => ({ role, source, tool }))).toEqual([
      { role: 'bug-hunter', source: 'explicit-role', tool: 'delegate' },
      { role: 'oneoff', source: 'name-only', tool: 'delegate' },
    ]);
  });

  it('rejects when task is missing or empty', async () => {
    director = buildLiveDirector();
    const tool = createDelegateTool({ host: buildHost(director), roster: FLEET_ROSTER });
    await expect(
      exec(tool, { role: 'bug-hunter' }, null as never, {
        signal: new AbortController().signal,
      }),
    ).rejects.toThrow(/task.*required/i);
  });

  // ─────────────────────────────────────────────────────────────────
  // Task boundary enforcement — delegate rejects assignments whose
  // scope/out-of-scope edges are not explicit, and composes the
  // boundary into the canonical brief the worker receives.
  // ─────────────────────────────────────────────────────────────────

  it('rejects when the boundary is missing (no scope/outOfScope)', async () => {
    director = buildLiveDirector();
    const tool = createDelegateTool({ host: buildHost(director), roster: FLEET_ROSTER });
    await expect(
      exec(tool, { role: 'bug-hunter', task: 'audit the parser', outOfScope: [] }, null as never, {
        signal: new AbortController().signal,
      }),
    ).rejects.toThrow(/boundary incomplete[\s\S]*`scope`/);
    // Rejected before any spawn cost was incurred.
    expect(director.status().subagents).toHaveLength(0);
  });

  it('rejects placeholder outOfScope entries with a teaching error', async () => {
    director = buildLiveDirector();
    const tool = createDelegateTool({ host: buildHost(director), roster: FLEET_ROSTER });
    await expect(
      exec(
        tool,
        {
          role: 'bug-hunter',
          task: 'audit the parser',
          scope: 'packages/core/src/parser only.',
          outOfScope: ['none', 'n/a', '-'],
        },
        null as never,
        { signal: new AbortController().signal },
      ),
    ).rejects.toThrow(/placeholder/);
  });

  it('composes the boundary block into the brief the worker receives', async () => {
    director = buildLiveDirector();
    const tool = createDelegateTool({ host: buildHost(director), roster: FLEET_ROSTER });
    const out = (await exec(
      tool,
      {
        role: 'bug-hunter',
        task: 'audit src/parser.ts',
        scope: 'packages/core/src/parser.ts only.',
        outOfScope: ['Do not edit files', 'No dependency changes'],
      },
      null as never,
      { signal: new AbortController().signal },
    )) as { ok: boolean; result?: unknown };
    expect(out.ok).toBe(true);
    expect(String(out.result)).toContain('audit src/parser.ts');
    expect(String(out.result)).toContain('Scope (what this task covers):');
    expect(String(out.result)).toContain('packages/core/src/parser.ts only.');
    expect(String(out.result)).toContain('- Do not edit files');
    expect(String(out.result)).toContain('- No dependency changes');
  });

  it('carries the boundary block into handoff continuations', async () => {
    const assigned: string[] = [];
    let attempt = 0;
    const d = fakeDirector({
      assign: vi.fn(async (task: { id: string; description: string }) => {
        assigned.push(task.description);
        return task.id;
      }) as never,
      awaitTasks: vi.fn(async ([taskId]: string[]) => {
        attempt += 1;
        if (attempt === 1) {
          return [
            {
              status: 'success',
              result: 'First half complete.',
              report: {
                summary: 'Checkpoint.',
                findings: [],
                files_examined: [],
                confidence: 0.9,
                suggested_next_steps: [],
                completion: 'partial',
                remaining_work: 'Scan packages N through Z.',
              },
              iterations: 5,
              toolCalls: 5,
              durationMs: 20,
              subagentId: 'sub-1',
              taskId,
            },
          ];
        }
        return [
          {
            status: 'success',
            result: 'All packages scanned.',
            iterations: 5,
            toolCalls: 5,
            durationMs: 20,
            subagentId: 'sub-2',
            taskId,
          },
        ];
      }) as never,
    });
    const tool = createDelegateTool({ host: buildHost(d), roster: FLEET_ROSTER });
    const out = (await exec(
      tool,
      {
        role: 'bug-hunter',
        task: 'Scan every package',
        maxHandoffs: 1,
        ...BOUNDARY,
      },
      null as never,
      { signal: new AbortController().signal },
    )) as { ok: boolean };
    expect(out.ok).toBe(true);
    expect(assigned).toHaveLength(2);
    expect(assigned[0]).toContain('TASK BOUNDARY');
    // The fresh worker inherits the original edges verbatim via the
    // "Original task:" carry-over in the handoff brief.
    expect(assigned[1]).toContain('TASK BOUNDARY');
    expect(assigned[1]).toContain('- Do not modify any files');
  });

  it('schema makes the boundary fields required', () => {
    const tool = createDelegateTool({ host: buildHost(null), roster: FLEET_ROSTER });
    const schema = tool.inputSchema as {
      required?: string[];
      properties?: Record<string, { type?: string }>;
    };
    expect(schema.required).toEqual(['task', 'scope', 'outOfScope']);
    expect(schema.properties?.['scope']?.type).toBe('string');
    expect(schema.properties?.['outOfScope']?.type).toBe('array');
  });

  it('auto-promotes when ensureDirector returns null but promote succeeds', async () => {
    director = buildLiveDirector();
    const host = buildHost(null, director); // promoteToDirector will return the director
    const tool = createDelegateTool({ host, roster: FLEET_ROSTER });
    const out = (await exec(
      tool,
      { role: 'bug-hunter', task: 'scan', ...BOUNDARY },
      null as never,
      { signal: new AbortController().signal },
    )) as { ok: boolean };
    expect(out.ok).toBe(true);
  });

  it('fails cleanly when promote is impossible', async () => {
    const host: DelegateHost = {
      isDirectorMode: () => false,
      ensureDirector: async () => null,
      promoteToDirector: async () => null,
    };
    const tool = createDelegateTool({ host, roster: FLEET_ROSTER });
    const out = (await exec(tool, { role: 'bug-hunter', task: 'x', ...BOUNDARY }, null as never, {
      signal: new AbortController().signal,
    })) as { ok: boolean; error?: string };
    expect(out.ok).toBe(false);
    expect(out.error).toMatch(/Director could not be activated/);
  });

  it('returns a timeout error when the subagent does not finish in time', async () => {
    // Custom director whose runner never completes — we'll set a tiny
    // timeout to force the race to resolve to the timeout branch.
    const runner = vi.fn(
      () =>
        new Promise<SubagentRunOutcome>(() => {
          /* never resolves */
        }),
    );
    director = new Director({
      sessionId: TEST_SESSION_ID,
      config: {
        coordinatorId: 'hang-director',
        doneCondition: { type: 'all_tasks_done' },
        maxConcurrent: 1,
      },
      runner,
    });
    const tool = createDelegateTool({
      host: buildHost(director),
      roster: FLEET_ROSTER,
      defaultTimeoutMs: 60_000, // won't be hit; we override per-call below
    });
    const out = (await exec(
      tool,
      { role: 'bug-hunter', task: 'wait forever', timeoutMs: 50, ...BOUNDARY },
      null as never,
      { signal: new AbortController().signal },
    )) as { ok: boolean; stopReason?: string; error?: string };
    expect(out.ok).toBe(false);
    // `timedOut: true` was the old flag; the new return shape uses
    // `stopReason` so the host LLM can distinguish host-side timeout
    // from a subagent-internal timeout, budget exhaustion, abort, etc.
    expect(out.stopReason).toBe('host_timeout');
    expect(out.error).toMatch(/did not finish/);
    expect(director.status().subagents.every((subagent) => subagent.status !== 'running')).toBe(
      true,
    );
    await director.shutdown();
  });

  it('lists only permanent roles in its prompt menu, not in the wire schema', () => {
    const tool = createDelegateTool({
      host: buildHost(null),
      roster: FLEET_ROSTER,
    });
    const schema = tool.inputSchema as {
      properties?: { role?: { description?: string; enum?: unknown } };
    };
    // The schema rides on every request; the roster stays out of it.
    expect(schema.properties?.role?.enum).toBeUndefined();
    expect(schema.properties?.role?.description ?? '').not.toContain('bug-hunter');
    const menu = tool.promptVars?.roleList ?? '';
    const ids = menu.split('\n').flatMap((line) => line.slice(line.indexOf(': ') + 2).split(', '));
    expect(ids.sort()).toEqual([...ESSENTIAL_ROLES].sort());
    expect(menu).toMatch(/^- verify: .*bug-hunter/m);
    expect(createDelegateTool({ host: buildHost(null) }).promptVars?.roleList).toBeUndefined();
  });

  // ─────────────────────────────────────────────────────────────────
  // D5/T6 — Partial-output reader robustness on missing/corrupt JSONL
  // ─────────────────────────────────────────────────────────────────
  //
  // When a subagent times out or busts a budget the delegate tool tries
  // to read the per-subagent JSONL transcript to extract `partial`
  // output for the orchestrator LLM. The disk path can be in any state:
  //   - sessionsRoot doesn't exist at all
  //   - sessionsRoot exists but has no run dir for this subagent
  //   - the JSONL is half-flushed and contains a corrupt last line
  // None of these may crash the tool — the orchestrator must still get
  // a structured error (with status='timeout' or kind='budget_*') even
  // if the partial is missing or incomplete.

  it('T6: timeout with missing JSONL transcript still returns structured error', async () => {
    const runner = vi.fn(
      () =>
        new Promise<SubagentRunOutcome>(() => {
          /* never resolves */
        }),
    );
    director = new Director({
      sessionId: TEST_SESSION_ID,
      config: {
        coordinatorId: 'partial-test',
        doneCondition: { type: 'all_tasks_done' },
        maxConcurrent: 1,
      },
      runner,
    });
    const tool = createDelegateTool({
      host: buildHost(director),
      roster: FLEET_ROSTER,
      // Point sessionsRoot at a path that *does not exist* — the reader
      // must catch ENOENT silently and the tool must still return.
      sessionsRoot: '/this/path/definitely/does/not/exist/abcd1234',
      directorRunId: 'phantom-run',
    });
    const out = (await exec(
      tool,
      { role: 'bug-hunter', task: 'wait forever', timeoutMs: 30, ...BOUNDARY },
      null as never,
      { signal: new AbortController().signal },
    )) as { ok: boolean; stopReason?: string; partial?: unknown; error?: string };

    expect(out.ok).toBe(false);
    expect(out.stopReason).toBe('host_timeout');
    // Partial may be absent when the file isn't found — that's fine, the
    // contract is "don't crash" and "carry stopReason". The orchestrator
    // can fall back to the error message.
    expect(out.error).toBeTruthy();
    await director.shutdown();
  });

  it('T6-b: corrupt JSONL line is skipped, surrounding lines still parse', async () => {
    // Set up an actual on-disk JSONL with a mix of valid + corrupt
    // lines so the reader is exercised end-to-end. The reader uses
    // line-level try/catch so one bad line must not poison the whole
    // file.
    const fs = await import('node:fs/promises');
    const os = await import('node:os');
    const path = await import('node:path');
    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'wstack-delegate-t6-'));
    const runId = 'partial-run';
    const subagentDir = path.join(tmpRoot, runId);
    await fs.mkdir(subagentDir, { recursive: true });
    // The subagent id used by the test director must match the file
    // name. The runner stalls forever, so the spawn() side picks an
    // id we can't predict — solve it by writing a JSONL for every
    // possible id-prefix the test might land on: scan after the
    // timeout fires and verify the reader doesn't throw.
    //
    // Simpler: pre-create a JSONL for a known id by overriding spawn
    // to use a stable id. But Director.spawn allocates the id, so
    // we instead seed a JSONL for the directorRunId path and rely on
    // the reader's directorRunId branch which scans the whole run
    // directory.
    //
    // We test the most stress-prone variant: write a known JSONL and
    // a deliberately corrupt last line. The reader should swallow the
    // parse error and still return whatever it could read.
    const jsonl = [
      JSON.stringify({ type: 'session_start', ts: '2026-01-01T00:00:00Z' }),
      JSON.stringify({ type: 'user_input', content: 'investigate' }),
      JSON.stringify({
        type: 'llm_response',
        stopReason: 'tool_use',
        content: [{ type: 'text', text: 'I will check the file.' }],
      }),
      JSON.stringify({ type: 'tool_use', name: 'read' }),
      // Deliberately corrupt — half-flushed line, what you'd see on
      // a crashed writer.
      '{"type":"llm_response","content":[{"type":"text","text":"par',
      JSON.stringify({ type: 'session_end' }),
      '', // trailing blank
    ].join('\n');

    const stubRunner = vi.fn(
      () =>
        new Promise<SubagentRunOutcome>(() => {
          /* never resolves — forces timeout path */
        }),
    );
    director = new Director({
      sessionId: TEST_SESSION_ID,
      config: {
        coordinatorId: 'partial-test',
        doneCondition: { type: 'all_tasks_done' },
        maxConcurrent: 1,
      },
      runner: stubRunner,
    });
    // Intercept Director.spawn so we know the assigned id and can
    // place the JSONL at the right path BEFORE the timeout fires.
    const origSpawn = director.spawn.bind(director);
    director.spawn = async (config, priceLookup) => {
      const id = await origSpawn(config, priceLookup);
      await fs.writeFile(path.join(subagentDir, `${id}.jsonl`), jsonl);
      return id;
    };

    const tool = createDelegateTool({
      host: buildHost(director),
      roster: FLEET_ROSTER,
      sessionsRoot: tmpRoot,
      directorRunId: runId,
    });

    const out = (await exec(
      tool,
      { role: 'bug-hunter', task: 'investigate', timeoutMs: 30, ...BOUNDARY },
      null as never,
      { signal: new AbortController().signal },
    )) as {
      ok: boolean;
      stopReason?: string;
      partial?: {
        lastAssistantText?: string;
        toolUsesObserved?: number;
        events?: number;
      };
    };

    expect(out.ok).toBe(false);
    expect(out.stopReason).toBe('host_timeout');
    // The reader should have recovered the valid lines. We don't lock
    // in exact counts because the JSONL format may evolve — the
    // contract is "we got SOMETHING back, partial.events > 0".
    expect(out.partial).toBeDefined();
    expect(out.partial?.events).toBeGreaterThan(0);
    // The valid llm_response line carries text → reader should expose it.
    expect(out.partial?.lastAssistantText).toMatch(/check the file/);
    // tool_use should be counted (1).
    expect(out.partial?.toolUsesObserved).toBeGreaterThanOrEqual(1);

    await director.shutdown();
    await fs.rm(tmpRoot, { recursive: true, force: true });
  });
});
