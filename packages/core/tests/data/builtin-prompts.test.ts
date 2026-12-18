import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BUILTIN_PROMPT_CATEGORIES } from '@wrongstack/contracts/types/prompt';
import type { JSONSchema } from '@wrongstack/contracts/types/tool';
import { describe, expect, it } from 'vitest';
import { DefaultPromptLoader } from '../../src/execution/prompt-loader.js';
import { PERF_MODES, PERF_PROMPT_SLUGS } from '../../src/performance/perf-modes.js';
import { extractSkillMentions } from '../../src/skills/mentions.js';
import { parseRequiredSkillsMarker } from '../../src/skills/required-skill-gate.js';
import { promptChecksum } from '../../src/storage/prompt-store.js';
import { validateAgainstSchema } from '../../src/utils/json-schema-validate.js';
import { resolveWstackPaths } from '../../src/utils/wstack-paths.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.join(here, '..', '..', 'data', 'prompts');
const promptsDir = path.join(dataDir, 'prompts');

interface BuiltinIndex {
  datasetVersion: number;
  count: number;
  categories: { id: string; count: number }[];
  prompts: { id: string; slug: string; category: string; checksum: string; file: string }[];
}

function readIndex(): BuiltinIndex {
  return JSON.parse(fs.readFileSync(path.join(dataDir, 'index.json'), 'utf8'));
}

function allPromptFiles(): string[] {
  const out: string[] = [];
  for (const cat of fs.readdirSync(promptsDir)) {
    const catDir = path.join(promptsDir, cat);
    if (!fs.statSync(catDir).isDirectory()) continue;
    for (const f of fs.readdirSync(catDir)) {
      if (f.endsWith('.json')) out.push(path.join(catDir, f));
    }
  }
  return out;
}

describe('builtin prompt dataset', () => {
  const schema = JSON.parse(
    fs.readFileSync(path.join(dataDir, 'schema.json'), 'utf8'),
  ) as JSONSchema;
  const files = allPromptFiles();
  const index = readIndex();

  it('ships at least 100 prompts', () => {
    expect(files.length).toBeGreaterThanOrEqual(100);
    expect(index.count).toBe(files.length);
  });

  it('every prompt file validates against schema.json', () => {
    const failures: string[] = [];
    for (const file of files) {
      const entry = JSON.parse(fs.readFileSync(file, 'utf8'));
      const result = validateAgainstSchema(entry, schema);
      if (!result.ok) {
        failures.push(
          `${path.basename(file)}: ${result.errors.map((e) => `${e.path} ${e.message}`).join('; ')}`,
        );
      }
    }
    expect(failures).toEqual([]);
  });

  it('has unique slugs and ids', () => {
    const slugs = new Set<string>();
    const ids = new Set<string>();
    for (const file of files) {
      const entry = JSON.parse(fs.readFileSync(file, 'utf8'));
      expect(slugs.has(entry.slug), `dup slug ${entry.slug}`).toBe(false);
      expect(ids.has(entry.id), `dup id ${entry.id}`).toBe(false);
      slugs.add(entry.slug);
      ids.add(entry.id);
    }
  });

  it('every checksum matches its content', () => {
    for (const file of files) {
      const entry = JSON.parse(fs.readFileSync(file, 'utf8'));
      expect(entry.checksum, path.basename(file)).toBe(promptChecksum(entry.content));
    }
  });

  it('every category is in the known taxonomy (and not the uncategorized sentinel)', () => {
    const known = new Set(BUILTIN_PROMPT_CATEGORIES.filter((c) => c !== 'uncategorized'));
    for (const file of files) {
      const entry = JSON.parse(fs.readFileSync(file, 'utf8'));
      expect(known.has(entry.category), `${entry.slug} has category ${entry.category}`).toBe(true);
    }
  });

  it('index.json count and category counts match the files on disk', () => {
    const perCat = new Map<string, number>();
    for (const file of files) {
      const entry = JSON.parse(fs.readFileSync(file, 'utf8'));
      perCat.set(entry.category, (perCat.get(entry.category) ?? 0) + 1);
    }
    for (const c of index.categories) {
      expect(c.count, `index count for ${c.id}`).toBe(perCat.get(c.id));
    }
  });

  it('every index ref resolves to an existing file', () => {
    for (const ref of index.prompts) {
      expect(fs.existsSync(path.join(dataDir, ref.file)), ref.file).toBe(true);
    }
  });

  it('declared variables appear as {{placeholders}} in content', () => {
    for (const file of files) {
      const entry = JSON.parse(fs.readFileSync(file, 'utf8'));
      for (const v of entry.variables ?? []) {
        expect(
          entry.content.includes(`{{${v.name}}}`),
          `${entry.slug}: variable "${v.name}" not referenced in content`,
        ).toBe(true);
      }
    }
  });

  it('every content hole the renderer can match is declared in variables', () => {
    // The mirror of the check above, and the one that let `{{double-brace}}` ship
    // inside write-reusable-prompt-template: the variable form is built from
    // `variables`, so a hole that renderPrompt's regex matches but no variable
    // declares can NEVER be filled. renderPrompt returns it verbatim and reports
    // no `missing`, so the raw token reaches the model silently.
    // The pattern is copied from renderPrompt
    // (packages/core/src/execution/prompt-loader.ts) on purpose: if that regex
    // ever widens, this guard has to widen with it.
    const RENDERABLE_HOLE = /\{\{\s*([\w.-]+)\s*\}\}/g;
    const failures: string[] = [];
    for (const file of files) {
      const entry = JSON.parse(fs.readFileSync(file, 'utf8'));
      const declared = new Set<string>(
        ((entry.variables ?? []) as { name: string }[]).map((v) => v.name),
      );
      for (const hole of entry.content.matchAll(RENDERABLE_HOLE)) {
        if (!declared.has(hole[1])) {
          failures.push(`${entry.slug}: content hole {{${hole[1]}}} is not declared in variables`);
        }
      }
    }
    expect(failures).toEqual([]);
  });

  it('ships the Proof-Driven Bug Hunter round and cleanup contract', () => {
    const entry = JSON.parse(
      fs.readFileSync(path.join(promptsDir, 'debugging', 'proof-driven-bug-hunter.json'), 'utf8'),
    ) as { slug: string; content: string; variables?: unknown[] };
    expect(entry.slug).toBe('proof-driven-bug-hunter');
    expect(entry.variables).toBeUndefined();
    expect(entry.content).toContain('exactly one concrete bug');
    expect(entry.content).toContain('exit non-zero and print an explicit `FAIL`');
    expect(entry.content).toContain('.temp_files/proof-driven-bug-hunter/<round-id>/');
    expect(entry.content).toContain('Never delete `.temp_files/` wholesale');
    expect(entry.content).toContain('Do not hunt or fix a second issue');
    const seed = fs
      .readFileSync(path.join(dataDir, '_seed', 'debugging.jsonl'), 'utf8')
      .split('\n')
      .filter((line) => line.trim() && !line.trim().startsWith('//'))
      .map((line) => JSON.parse(line) as { slug: string; content: string })
      .find((prompt) => prompt.slug === entry.slug);
    expect(seed?.content).toBe(entry.content);
    expect(entry.content).toContain('same assertions and fixtures');
    expect(entry.content).toContain('not proof');
    expect(entry.content).toContain('Do not rediscover or count the same root cause');
    expect(entry.content).toContain('fixed-verification-incomplete');
    expect(entry.content).toContain('next-round continuation is already authorized');
    expect(entry.content).toContain('Pre-flight toolchain & version verification');
    expect(entry.content).toContain(
      'packages/core/skills/tech-stack/references/current-versions.md',
    );
  });

  it('makes the Proof-Driven Bug Hunter load its playbook skills before discovery', () => {
    // Both /bughunt and the WebUI card send this content verbatim. The
    // skill-mention middleware turns `$name` into a load instruction, and the
    // required-skills marker makes the host refuse edits until they load. A
    // backticked or misspelled name is silently not a mention, and a renamed
    // skill would be reported as unavailable, so pin both.
    const { content } = JSON.parse(
      fs.readFileSync(path.join(promptsDir, 'debugging', 'proof-driven-bug-hunter.json'), 'utf8'),
    ) as { content: string };
    const required = ['bug-hunter', 'debugging', 'testing', 'verify-before-done'];
    expect(extractSkillMentions(content)).toEqual(required);
    // The marker is what the host enforces; the mentions are what the model is
    // told. They must name the same skills.
    expect(parseRequiredSkillsMarker(content)).toEqual(required);
    const bundledSkillsDir = path.join(here, '..', '..', 'skills');
    for (const name of required) {
      expect(fs.existsSync(path.join(bundledSkillsDir, name, 'SKILL.md')), name).toBe(true);
    }
    const gate = content.indexOf('## Required skills');
    expect(gate).toBeGreaterThan(-1);
    expect(gate).toBeLessThan(content.indexOf('### 1. Discover and isolate'));
    expect(content).toContain('Required skills loaded, and any that were unavailable.');
  });

  it('ships all 6 extended Proof-Driven Hunt prompts with required-skills markers, mentions, and isolated temp dirs', () => {
    const bundledSkillsDir = path.join(here, '..', '..', 'skills');
    const specs: Array<{
      category: string;
      slug: string;
      required: string[];
    }> = [
      {
        category: 'code-review',
        slug: 'proof-driven-security-hardener',
        required: ['security-scanner', 'evidence-audit', 'testing', 'verify-before-done'],
      },
      {
        category: 'debugging',
        slug: 'proof-driven-race-leak-hunter',
        required: ['evidence-audit', 'debugging', 'testing', 'verify-before-done'],
      },
      {
        category: 'accessibility',
        slug: 'proof-driven-ui-a11y-ratchet',
        required: ['accessibility', 'design-critique', 'visual-regression', 'verify-before-done'],
      },
      {
        category: 'coding',
        slug: 'proof-driven-type-boundary-guard',
        required: ['typescript-strict', 'api-design', 'testing', 'verify-before-done'],
      },
      {
        category: 'testing',
        slug: 'proof-driven-blind-spot-tester',
        required: ['testing', 'codebase-navigation', 'debugging', 'verify-before-done'],
      },
    ];

    for (const spec of specs) {
      const entry = JSON.parse(
        fs.readFileSync(path.join(promptsDir, spec.category, `${spec.slug}.json`), 'utf8'),
      ) as { slug: string; category: string; content: string; variables?: unknown[] };
      expect(entry.slug).toBe(spec.slug);
      expect(entry.category).toBe(spec.category);
      expect(entry.variables).toBeUndefined();
      expect(extractSkillMentions(entry.content), spec.slug).toEqual(spec.required);
      expect(parseRequiredSkillsMarker(entry.content), spec.slug).toEqual(spec.required);
      for (const name of spec.required) {
        expect(
          fs.existsSync(path.join(bundledSkillsDir, name, 'SKILL.md')),
          `${spec.slug} -> ${name}`,
        ).toBe(true);
      }
      expect(entry.content).toContain(`.temp_files/${spec.slug}/<round-id>/`);
      expect(entry.content).toContain('Never delete `.temp_files/` wholesale');
      expect(entry.content).toContain('Pre-flight toolchain & version verification');
      expect(entry.content).toContain(
        'packages/core/skills/tech-stack/references/current-versions.md',
      );
      expect(entry.content).toContain('not proof');
      expect(entry.content).toContain('fixed-verification-incomplete');
      expect(entry.content).toContain('next-round continuation is already authorized');
    }
  });

  it('ships a prompt for every performance mode', () => {
    // The `/perf` command and the WebUI card both resolve a mode to a slug and
    // then ask the prompt library for it. A mode whose slug is not in the
    // dataset fails at click time with an unhelpful "prompt not found", so the
    // mapping is checked against the files on disk instead.
    const slugs = new Set(
      files.map((file) => (JSON.parse(fs.readFileSync(file, 'utf8')) as { slug: string }).slug),
    );
    const missing = PERF_PROMPT_SLUGS.filter((slug) => !slugs.has(slug));
    expect(missing).toEqual([]);
  });

  it('every performance prompt lives in the performance category', () => {
    expect(Object.keys(PERF_MODES).length).toBeGreaterThan(0);
    for (const mode of Object.values(PERF_MODES)) {
      const file = path.join(promptsDir, 'performance', `${mode.slug}.json`);
      expect(fs.existsSync(file), `${mode.id} -> ${mode.slug}`).toBe(true);
      const entry = JSON.parse(fs.readFileSync(file, 'utf8')) as { category: string };
      expect(entry.category).toBe('performance');
    }
  });

  it('ships the ratchet measure-change-measure contract', () => {
    const entry = JSON.parse(
      fs.readFileSync(
        path.join(promptsDir, 'performance', 'elite-performance-ratchet.json'),
        'utf8',
      ),
    ) as { slug: string; content: string; variables?: unknown[] };
    expect(entry.slug).toBe('elite-performance-ratchet');
    // Like the bug hunter, the ratchet is launched with one click and must not
    // stall on an unfilled placeholder.
    expect(entry.variables).toBeUndefined();
    expect(entry.content).toContain('nothing counts unless it was measured');
    expect(entry.content).toContain('anything not measurably better gets reverted');
    expect(entry.content).toContain('One variable at a time');
    expect(entry.content).toContain('PERF_LOG.md');
    expect(entry.content).toContain('.temp_files/perf-ratchet/<round-id>/');
    expect(entry.content).toContain('Never delete `.temp_files/` wholesale');
  });

  it('the DefaultPromptLoader loads the bundled dataset from disk', async () => {
    const paths = resolveWstackPaths({
      projectRoot: path.join(here, 'fixture-empty'),
      globalRoot: path.join(here, 'fixture-empty-global'),
    });
    const loader = new DefaultPromptLoader({ paths, bundledDir: dataDir });
    const all = await loader.list();
    expect(all.length).toBe(files.length);
    expect(all.every((e) => e.source === 'builtin')).toBe(true);
    const cats = await loader.categories();
    expect(cats.reduce((n, c) => n + c.count, 0)).toBe(files.length);
  });
});
