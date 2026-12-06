import { createHash } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { FUNCTIONS } from '../src/expr/functions.js';
import { parseExpression, referencedFunctions } from '../src/expr/parser.js';
import { templateExpressions } from '../src/expr/template.js';
import { BUNDLED_LIBRARY } from '../src/library/bundled.js';
import type { NodeDef } from '../src/types.js';
import { sandbox } from './helpers.js';

/**
 * The whole bundled library: every pipeline validates with no error or
 * warning, every profile, prompt and child pipeline it names resolves, every
 * template parses and calls only known functions, and nothing is orphaned.
 */

const box = sandbox();
afterAll(() => box.cleanup());

const ids = (dir: string, ext: string) =>
  Object.keys(BUNDLED_LIBRARY)
    .filter((k) => k.startsWith(`${dir}/`))
    .map((k) => k.slice(dir.length + 1, -ext.length));

const PIPELINES = ids('pipelines', '.loom.yaml');
const PROFILES = ids('profiles', '.profile.yaml');
const PROMPTS = ids('prompts', '.md');

const MUTATING_TOOLS = new Set([
  'write',
  'edit',
  'replace',
  'patch',
  'bash',
  'exec',
  'git',
  'codebase-ast-replace',
]);

/** A literal library reference (not a template), without its tier. */
function literal(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.includes('{{')) return undefined;
  return value.replace(/^bundled:/, '');
}

function expressionsIn(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') out.push(...templateExpressions(value));
  else if (Array.isArray(value)) for (const v of value) expressionsIn(v, out);
  else if (value && typeof value === 'object') {
    for (const v of Object.values(value)) expressionsIn(v, out);
  }
  return out;
}

function checkExpressions(label: string, exprs: string[]): void {
  for (const source of exprs) {
    const parsed = (() => {
      try {
        return parseExpression(source);
      } catch (err) {
        throw new Error(`${label}: {{ ${source} }} does not parse: ${(err as Error).message}`);
      }
    })();
    for (const fn of referencedFunctions(parsed)) {
      expect(FUNCTIONS, `${label}: unknown function ${fn}`).toHaveProperty(fn);
    }
  }
}

describe('bundled Loom library', () => {
  it('ships the planned set', () => {
    expect(PIPELINES.length).toBeGreaterThanOrEqual(17);
    for (const id of [
      'implement-review',
      'bug-hunt-round',
      'issue-to-pr',
      'review-gate',
      'docs-refresh',
      'release-notes',
      'triage-inbox',
    ]) {
      expect(PIPELINES).toContain(id);
    }
    for (const id of ['implementer', 'reviewer', 'test-writer', 'doc-writer', 'classifier']) {
      expect(PROFILES).toContain(id);
    }
  });

  it('keeps implement-review byte for byte, so trust and arm approvals stay valid', () => {
    const text = BUNDLED_LIBRARY['pipelines/implement-review.loom.yaml'] as string;
    expect(createHash('sha256').update(text).digest('hex').slice(0, 16)).toBe('fe97e18f9f2aa02c');
  });

  const used = {
    profiles: new Set<string>(),
    prompts: new Set<string>(),
    pipelines: new Set<string>(),
  };

  it.each(PIPELINES)('%s validates cleanly and its references resolve', async (id) => {
    const { pipeline, issues } = await box.library.loadPipeline(`bundled:${id}`);
    expect(issues, JSON.stringify(issues)).toEqual([]);
    expect(pipeline.title, `${id} has a title`).toBeTruthy();
    expect(pipeline.description, `${id} has a description`).toBeTruthy();
    expect(pipeline.tags.length).toBeGreaterThan(0);
    checkExpressions(id, [
      ...expressionsIn(pipeline.nodes),
      ...expressionsIn(pipeline.edges),
      ...expressionsIn(pipeline.output ?? {}),
    ]);

    const profileRefs: string[] = [];
    for (const input of Object.values(pipeline.inputs)) {
      if (input.type === 'profile' && literal(input.default))
        profileRefs.push(literal(input.default) as string);
    }
    if (Array.isArray(pipeline.inputs['reviewers']?.default)) {
      for (const r of pipeline.inputs['reviewers'].default as { profile: string }[]) {
        profileRefs.push(literal(r.profile) as string);
      }
    }
    for (const node of Object.values(pipeline.nodes) as (NodeDef & Record<string, unknown>)[]) {
      const profile = literal(node['profile']);
      if (profile) profileRefs.push(profile);
      const prompt = literal(node['prompt']);
      if (prompt?.startsWith('prompts/')) {
        const text = await box.library.resolvePrompt(prompt, 'bundled');
        checkExpressions(`${id}/${prompt}`, templateExpressions(text));
        used.prompts.add(prompt.slice('prompts/'.length));
      }
      for (const key of ['ref', 'pipeline'] as const) {
        const child = literal(node[key]);
        if (child && (node.type === 'pipeline' || node.type === 'map')) {
          await box.library.loadPipeline(`bundled:${child}`);
          used.pipelines.add(child);
        }
      }
    }
    // A step that skips the write lock must not be able to write: its profile
    // lists its tools (unset would mean all of the user's), none of them mutating.
    const readOnly: string[] = [];
    for (const node of Object.values(pipeline.nodes) as (NodeDef & Record<string, unknown>)[]) {
      if (node.type !== 'agent' || node['writes'] !== false) continue;
      const raw = node['profile'] as string;
      const fromInput = /^\{\{\s*inputs\.(\w+)\s*\}\}$/.exec(raw)?.[1];
      const ref = fromInput ? literal(pipeline.inputs[fromInput]?.default) : literal(raw);
      expect(ref, `${id}: read-only step profile ${raw} resolves`).toBeTruthy();
      readOnly.push(ref as string);
    }
    // review-gate feeds each reviewer's profile into review-one's read-only step.
    if (Array.isArray(pipeline.inputs['reviewers']?.default)) {
      for (const r of pipeline.inputs['reviewers'].default as { profile: string }[]) {
        readOnly.push(literal(r.profile) as string);
      }
    }
    for (const ref of readOnly) {
      const { profile } = await box.library.loadProfile(`bundled:${ref}`, 'bundled');
      expect(profile.tools, `${id}: ${ref} lists its tools`).toBeDefined();
      expect(
        (profile.tools ?? []).filter((t) => MUTATING_TOOLS.has(t)),
        `${id}: read-only step uses ${ref}`,
      ).toEqual([]);
    }

    for (const ref of profileRefs) {
      const { profile } = await box.library.loadProfile(`bundled:${ref}`, 'bundled');
      used.profiles.add(ref);
      if (profile.system?.startsWith('prompts/')) {
        await box.library.resolvePrompt(profile.system, 'bundled');
        used.prompts.add(profile.system.slice('prompts/'.length));
      }
    }
  });

  it('has no orphaned profiles or prompts, and building blocks are used', () => {
    expect(PROFILES.filter((p) => !used.profiles.has(p))).toEqual([]);
    expect(PROMPTS.filter((p) => !used.prompts.has(p))).toEqual([]);
    for (const block of ['review-one', 'kanban-card', 'repeat-check']) {
      expect(used.pipelines.has(block)).toBe(true);
    }
  });
});
