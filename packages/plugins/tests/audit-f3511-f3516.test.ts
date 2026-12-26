import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import autoDocPlugin from '../src/auto-doc/index.js';
import changelogWriterPlugin from '../src/changelog-writer/index.js';
import gitignoreGuardPlugin from '../src/gitignore-guard/index.js';
import templateEnginePlugin from '../src/template-engine/index.js';

describe('Round 10 plugins audit regressions (F3511-F3516)', () => {
  it('blocks dangling symlink write and symlink read escapes in template-engine (F3511, F3512)', async () => {
    const outside = mkdtempSync(join(tmpdir(), 'ws-f3511-t-out-'));
    const project = mkdtempSync(join(tmpdir(), 'ws-f3511-t-proj-'));
    const prevCwd = process.cwd();
    try {
      process.chdir(project);
      const escaped = join(outside, 'escaped.txt');
      const secret = join(outside, 'secret.txt');
      writeFileSync(secret, 'SECRET_VALUE', 'utf8');
      symlinkSync(escaped, join(project, 'out.txt'), 'file');
      symlinkSync(secret, join(project, 'tpl.txt'), 'file');

      const tools = new Map<string, { execute: (input: unknown) => Promise<unknown> }>();
      templateEnginePlugin.setup({
        config: {},
        tools: {
          register: (t: { name: string; execute: (input: unknown) => Promise<unknown> }) => {
            tools.set(t.name, t);
          },
        },
        registerSystemPromptContributor: () => () => {},
        log: { info() {}, warn() {}, error() {}, debug() {} },
      } as never);

      await tools
        .get('template_expand')!
        .execute({
          template: 'hello {{name}}',
          variables: { name: 'world' },
          output_path: 'out.txt',
        })
        .catch(() => undefined);

      const readRes = await tools
        .get('template_render')!
        .execute({ template_path: 'tpl.txt', variables: {} })
        .catch(() => ({ ok: false }));

      expect(() => readFileSync(escaped, 'utf8')).toThrow();
      expect(JSON.stringify(readRes)).not.toContain('SECRET_VALUE');
    } finally {
      process.chdir(prevCwd);
      rmSync(outside, { recursive: true, force: true });
      rmSync(project, { recursive: true, force: true });
    }
  });

  it('blocks symlink write escape in auto-doc (F3513)', async () => {
    const outside = mkdtempSync(join(tmpdir(), 'ws-f3513-t-out-'));
    const project = mkdtempSync(join(tmpdir(), 'ws-f3513-t-proj-'));
    const prevCwd = process.cwd();
    try {
      process.chdir(project);
      const target = join(outside, 'target.ts');
      const orig = 'export function foo() { return 1; }\n';
      writeFileSync(target, orig, 'utf8');
      symlinkSync(target, join(project, 'link.ts'), 'file');

      const tools = new Map<string, { execute: (input: unknown) => Promise<unknown> }>();
      autoDocPlugin.setup({
        config: {},
        tools: {
          register: (t: { name: string; execute: (input: unknown) => Promise<unknown> }) => {
            tools.set(t.name, t);
          },
        },
        log: { info() {}, warn() {}, error() {}, debug() {} },
      } as never);

      await tools
        .get('auto_doc')!
        .execute({ files: ['link.ts'] })
        .catch(() => undefined);
      expect(readFileSync(target, 'utf8')).toBe(orig);
    } finally {
      process.chdir(prevCwd);
      rmSync(outside, { recursive: true, force: true });
      rmSync(project, { recursive: true, force: true });
    }
  });

  it('blocks symlink write escape in changelog-writer (F3514)', async () => {
    const outside = mkdtempSync(join(tmpdir(), 'ws-f3514-t-out-'));
    const project = mkdtempSync(join(tmpdir(), 'ws-f3514-t-proj-'));
    const prevCwd = process.cwd();
    try {
      process.chdir(project);
      const target = join(outside, 'target.md');
      writeFileSync(target, '# Orig\n', 'utf8');
      symlinkSync(target, join(project, 'CHANGELOG.md'), 'file');

      const tools = new Map<string, { execute: (input: unknown) => Promise<unknown> }>();
      changelogWriterPlugin.setup({
        config: {},
        tools: {
          register: (t: { name: string; execute: (input: unknown) => Promise<unknown> }) => {
            tools.set(t.name, t);
          },
        },
        onPattern: () => () => {},
        metrics: { counter() {} },
        log: { info() {}, warn() {}, error() {}, debug() {} },
      } as never);

      await tools.get('changelog_add')!.execute({ type: 'feat', message: 'test' });
      await tools
        .get('changelog_write')!
        .execute({})
        .catch(() => undefined);
      expect(readFileSync(target, 'utf8')).toBe('# Orig\n');
    } finally {
      process.chdir(prevCwd);
      rmSync(outside, { recursive: true, force: true });
      rmSync(project, { recursive: true, force: true });
    }
  });

  it('blocks symlink escape and CR/LF pattern injection in gitignore-guard (F3515, F3516)', async () => {
    const outside = mkdtempSync(join(tmpdir(), 'ws-f3515-t-out-'));
    const project = mkdtempSync(join(tmpdir(), 'ws-f3515-t-proj-'));
    const prevCwd = process.cwd();
    try {
      process.chdir(project);
      const victim = join(outside, 'victim.txt');
      writeFileSync(victim, 'original\n', 'utf8');
      symlinkSync(victim, join(project, '.gitignore'), 'file');

      const tools = new Map<string, { execute: (input: unknown) => Promise<unknown> }>();
      gitignoreGuardPlugin.setup({
        config: { extensions: { 'gitignore-guard': { maxAppendPerCall: 1 } } },
        tools: {
          register: (t: { name: string; execute: (input: unknown) => Promise<unknown> }) => {
            tools.set(t.name, t);
          },
        },
        hooks: { on() {} },
        registerHook() {},
        log: { info() {}, warn() {}, error() {}, debug() {} },
      } as never);

      await tools
        .get('gitignore_guard_append')!
        .execute({ path: 'dist/app.js' })
        .catch(() => undefined);
      expect(readFileSync(victim, 'utf8')).toBe('original\n');

      await expect(
        tools
          .get('gitignore_guard_append')!
          .execute({ path: 'dist/app.js', pattern: 'dist/\n!*.env\n*.secret' }),
      ).rejects.toThrow(/CR\/LF/i);
    } finally {
      process.chdir(prevCwd);
      rmSync(outside, { recursive: true, force: true });
      rmSync(project, { recursive: true, force: true });
    }
  });
});
