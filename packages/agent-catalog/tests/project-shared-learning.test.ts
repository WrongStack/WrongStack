import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  captureLearnedFromAgentOutputDetailed,
  captureSharedLearnedFromOutput,
  createProjectAgent,
  createProjectAgentRoster,
  extractLearnedBlocks,
  LEARNED_PROJECT_TAG,
  listProjectAgentRoles,
  loadSharedLearned,
  optimizeProjectAgentLearning,
  recordDirectiveOutcomes,
  SHARED_LEARNED_ROLE,
  updateProjectAgentLearningPolicy,
  buildProjectContextualizedPrompt,
} from '../src/index.js';
import { resetCaptureWindows } from '../src/project-agent-capture-window.js';

const MANUAL = { isManual: true } as const;
const roots: string[] = [];

function newRoot(): string {
  const root = mkdtempSync(path.join(tmpdir(), 'ws-shared-learning-'));
  roots.push(root);
  return root;
}

afterEach(() => {
  resetCaptureWindows();
  while (roots.length > 0) {
    const root = roots.pop();
    if (root) rmSync(root, { recursive: true, force: true });
  }
});

const mixedOutput = [
  '## LEARNED',
  'Always run bun instead of npm for workspace scripts in this repository.',
  '',
  '## LEARNED [project]',
  'Always quote PowerShell file paths containing spaces in project scripts.',
].join('\n');

describe('project-shared learning (cross-role transfer)', () => {
  it('routes [project] blocks to the shared buffer and keeps role blocks per-role', () => {
    const root = newRoot();
    const role = captureLearnedFromAgentOutputDetailed(mixedOutput, 'executor', root, true);
    expect(role.captured).toBe(1);

    const executorLearned = readFileSync(
      path.join(root, '.wrongstack', 'agents', 'executor', 'learned.md'),
      'utf8',
    );
    expect(executorLearned).toContain('bun instead of npm');
    expect(executorLearned).not.toContain('PowerShell');

    expect(loadSharedLearned(root)).toBe('');
    expect(captureSharedLearnedFromOutput(mixedOutput, root, MANUAL)).toBe(1);
    const shared = loadSharedLearned(root);
    expect(shared).toContain('PowerShell');
    expect(shared).not.toContain('bun instead of npm');
  });

  it('injects the shared buffer into every roster prompt, fenced as project material', () => {
    const root = newRoot();
    captureSharedLearnedFromOutput(mixedOutput, root, MANUAL);

    for (const role of ['executor', 'backend']) {
      const prompt = buildProjectContextualizedPrompt(`# ${role} base`, role, root);
      expect(prompt).toContain('Project-wide conventions (all roles)');
      expect(prompt).toContain('PowerShell');
      expect(prompt).toContain('wrongstack:project-agent-context:start');
      expect(prompt).toContain(`.wrongstack/agents/${SHARED_LEARNED_ROLE}/learned.md`);
    }
  });

  it('keeps role-specific lessons out of other roles while shared content spreads', () => {
    const root = newRoot();
    captureLearnedFromAgentOutputDetailed(mixedOutput, 'executor', root, true);
    captureSharedLearnedFromOutput(mixedOutput, root, MANUAL);

    const backend = buildProjectContextualizedPrompt('# Backend base', 'backend', root);
    expect(backend).toContain('PowerShell');
    expect(backend).not.toContain('bun instead of npm');
  });

  it('scores project-wide directives against every role task and retires failing ones', () => {
    const root = newRoot();
    captureSharedLearnedFromOutput(mixedOutput, root, MANUAL);
    const report = 'quoted PowerShell file paths containing spaces and project scripts';

    // Directives live through the same outcome loop as role buffers: eight
    // graded applications that all fail retire the directive.
    for (let attempt = 1; attempt <= 8; attempt++) {
      const outcome = recordDirectiveOutcomes(SHARED_LEARNED_ROLE, report, false, root);
      if (attempt < 8) {
        expect(outcome.quarantined).toEqual([]);
        expect(outcome.attributed).toBe(1);
      } else {
        expect(outcome.quarantined).toHaveLength(1);
      }
    }
    expect(loadSharedLearned(root)).not.toContain('PowerShell');
  });

  it('keeps the shared pseudo-role out of the roster and refuses to recreate it', () => {
    const root = newRoot();
    captureSharedLearnedFromOutput(mixedOutput, root, MANUAL);

    expect(listProjectAgentRoles(root)).not.toContain(SHARED_LEARNED_ROLE);
    expect(createProjectAgentRoster({}, root)[SHARED_LEARNED_ROLE]).toBeUndefined();

    expect(() =>
      createProjectAgent(
        {
          name: 'Project Shared',
          purpose: 'Attempts to recreate the reserved shared learning buffer as a role.',
          taskTypes: ['shared learning'],
        },
        root,
      ),
    ).toThrow(/reserved/);
    expect(existsSync(path.join(root, '.wrongstack', 'agents', 'project-shared', 'profile.json'))).toBe(
      false,
    );
  });

  it('reads an absent shared buffer as empty instead of throwing', () => {
    expect(loadSharedLearned(newRoot())).toBe('');
  });

  it('reports no_blocks when an output carries only project-wide blocks', () => {
    const root = newRoot();
    const only = '## LEARNED [project]\nAlways quote PowerShell file paths containing spaces.';
    const res = captureLearnedFromAgentOutputDetailed(only, 'executor', root, true);
    expect(res.captured).toBe(0);
    expect(res.status).toBe('no_blocks');
    expect(existsSync(path.join(root, '.wrongstack', 'agents', 'executor', 'learned.md'))).toBe(
      false,
    );
  });

  it('scans no-space and adjacent headings identically for both capture routes', () => {
    const root = newRoot();
    const output = [
      '##LEARNED[project]',
      'Always quote PowerShell file paths containing spaces in project scripts.',
      '',
      '## LEARNED',
      'Always run bun instead of npm for workspace scripts in this repository.',
    ].join('\n');

    const blocks = extractLearnedBlocks(output);
    expect(blocks).toHaveLength(2);
    expect(LEARNED_PROJECT_TAG.test(blocks[0]?.heading ?? '')).toBe(true);
    expect(LEARNED_PROJECT_TAG.test(blocks[1]?.heading ?? '')).toBe(false);

    // Both routes split the same output the same way — the exact drift the
    // shared extraction exists to prevent.
    expect(captureSharedLearnedFromOutput(output, root, MANUAL)).toBe(1);
    expect(captureLearnedFromAgentOutputDetailed(output, 'executor', root, true).captured).toBe(1);
  });

  it('honours a role learning opt-out: disabled roles receive no shared content', () => {
    const root = newRoot();
    captureSharedLearnedFromOutput(mixedOutput, root, MANUAL);
    updateProjectAgentLearningPolicy('backend', { enabled: false }, root);

    const backend = buildProjectContextualizedPrompt('# Backend base', 'backend', root);
    expect(backend).not.toContain('Project-wide conventions');
    expect(backend).not.toContain('PowerShell');

    // An enabled role still receives the shared buffer.
    const executor = buildProjectContextualizedPrompt('# Executor base', 'executor', root);
    expect(executor).toContain('PowerShell');
  });

  it('consolidates the shared buffer and injects the consolidated document across roles', async () => {
    const root = newRoot();
    captureSharedLearnedFromOutput(mixedOutput, root, MANUAL);
    const llm = {
      model: 'stub-model',
      provider: {
        complete: async () => ({
          content: [
            {
              type: 'text',
              text: '# Shared project rules\n\n- Always quote PowerShell file paths containing spaces.',
            },
          ],
        }),
      },
    } as never;

    const res = await optimizeProjectAgentLearning(SHARED_LEARNED_ROLE, root, { llm });
    expect(res.status).toBe('optimized');

    // Every role injects the consolidated document, and the provenance label
    // names the file the content actually came from.
    const backend = buildProjectContextualizedPrompt('# Backend base', 'backend', root);
    expect(backend).toContain('# Shared project rules');
    expect(backend).toContain(`${SHARED_LEARNED_ROLE}/consolidated.md`);

    // A capture that lands after the pass rides along as a fresh delta.
    captureSharedLearnedFromOutput(
      '## LEARNED [project]\nAlways run bun instead of npm for workspace scripts in this repository.',
      root,
      MANUAL,
    );
    const after = buildProjectContextualizedPrompt('# Backend base', 'backend', root);
    expect(after).toContain('# Shared project rules');
    expect(after).toContain('Recently captured');
    expect(after).toContain('bun instead of npm');
  });

  describe('automatic capture gates', () => {
    const projectOnly =
      '## LEARNED [project]\nAlways quote PowerShell file paths containing spaces in project scripts.';
    const second =
      '## LEARNED [project]\nAlways run bun instead of npm for workspace scripts in this repository.';

    it('refuses project-wide directives from a role whose learning is disabled', () => {
      const root = newRoot();
      updateProjectAgentLearningPolicy('backend', { enabled: false }, root);
      expect(captureSharedLearnedFromOutput(projectOnly, root, { sourceRole: 'backend' })).toBe(0);
      expect(loadSharedLearned(root)).toBe('');
      // An enabled producing role still writes.
      expect(captureSharedLearnedFromOutput(projectOnly, root, { sourceRole: 'executor' })).toBe(1);
    });

    it('honours the shared pseudo-role learning policy on the automatic path only', () => {
      const root = newRoot();
      updateProjectAgentLearningPolicy(SHARED_LEARNED_ROLE, { enabled: false }, root);
      expect(captureSharedLearnedFromOutput(projectOnly, root, { sourceRole: 'executor' })).toBe(0);
      expect(captureSharedLearnedFromOutput(projectOnly, root, MANUAL)).toBe(1);
    });

    it('applies the capture cooldown to automatic writes but not to manual ones', () => {
      const root = newRoot();
      expect(captureSharedLearnedFromOutput(projectOnly, root, { sourceRole: 'executor' })).toBe(1);
      expect(captureSharedLearnedFromOutput(second, root, { sourceRole: 'backend' })).toBe(0);
      expect(loadSharedLearned(root)).not.toContain('bun instead of npm');
      expect(captureSharedLearnedFromOutput(second, root, MANUAL)).toBe(1);
    });

    it('defaults to automatic semantics when no options are given', () => {
      const root = newRoot();
      updateProjectAgentLearningPolicy(SHARED_LEARNED_ROLE, { enabled: false }, root);
      expect(captureSharedLearnedFromOutput(projectOnly, root)).toBe(0);
    });
  });
});
