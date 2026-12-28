/** Export and schema forms the change gates have to recognise. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import apiGate from '../src/api-compatibility-gate/index.js';
import schemaGuard from '../src/schema-evolution-guard/index.js';
import { loadPlugin, type TempProject, tempProject } from './helpers/plugin-host.js';

// Each test starts several git processes.
vi.setConfig({ testTimeout: 30_000 });

describe('api-compatibility-gate', () => {
  let project: TempProject;
  beforeEach(() => {
    project = tempProject();
    vi.spyOn(process, 'cwd').mockReturnValue(project.root);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    project.remove();
  });

  const breaks = async (before: string, after: string, file = 'index.js') => {
    project.put(file, before);
    project.commitAll();
    project.put(file, after);
    const { hooks } = await loadPlugin(apiGate, 'api-compatibility-gate');
    const result = await hooks[0]?.run({ toolName: 'write', toolInput: { path: file } });
    return (result?.additionalContext as string | undefined) ?? '';
  };
  const keep = 'export const z = 1;';

  it.each([
    ['an abstract class', 'export abstract class Gone {}'],
    ['a const enum', 'export const enum Gone { A }'],
    ['a generator', 'export function* Gone() {}'],
    ['a namespace', 'export namespace Gone {}'],
    ['a declaration', 'export declare function Gone(): void;'],
  ])('reports the removal of %s (F3748)', async (_name, line) => {
    expect(
      await breaks(
        `${line}\nexport const enum Kept {}\n${keep}`,
        `export const enum Kept {}\n${keep}`,
      ),
    ).toContain('Gone');
  });

  it('reports a removed namespace or type re-export (F3749)', async () => {
    const source = `export * as ns from './a';\nexport type * from './types';\n${keep}`;
    const report = await breaks(source, keep);
    expect(report).toContain('ns');
    expect(report).toContain('./types');
  });

  it('counts a commented-out export as removed (F3750)', async () => {
    expect(
      await breaks(`export const a = 1;\n${keep}`, `// export const a = 1;\n${keep}`),
    ).toContain('a');
    expect(
      await breaks(
        `export const url = 'http://x';\n${keep}`,
        `export const url = 'http://y';\n${keep}`,
      ),
    ).toBe('');
    expect(
      await breaks(
        `export {\n  // old note\n  a,\n};\n${keep}`,
        `export {\n  // new note\n  a,\n};\n${keep}`,
      ),
    ).toBe('');
  });

  it('reads `exports.name =` (F3751)', async () => {
    expect(await breaks('exports.gone = 1;\nexports.z = 1;', 'exports.z = 1;')).toContain('gone');
    expect(await breaks('myexports.gone = 1;\nexports.z = 1;', 'exports.z = 1;')).toBe('');
  });

  it('guards the source file behind a compiled entry (F3752)', async () => {
    project.put('package.json', '{"name":"x","main":"./dist/main.js"}');
    expect(await breaks(`export const gone = 1;\n${keep}`, keep, 'src/main.ts')).toContain('gone');
    expect(await breaks(`export const gone = 1;\n${keep}`, keep, 'src/other/main.ts')).toBe('');
    expect(await breaks(`export const gone = 1;\n${keep}`, keep, 'src/helper.ts')).toBe('');
  });
});

describe('schema-evolution-guard', () => {
  const findings = async (path: string, content: string) => {
    const { hooks } = await loadPlugin(schemaGuard, 'schema-evolution-guard', { maxFindings: 50 });
    const result = hooks[0]?.run({ toolName: 'write', toolInput: { path, content } });
    return ((result?.additionalContext as string | undefined) ?? '')
      .split('\n')
      .filter((line) => line.startsWith('  - '))
      .map((line) => line.slice(4));
  };

  it('ignores SQL comments, not SQL (F3753)', async () => {
    const sql =
      '-- never DROP TABLE a\n/* DROP TABLE b;\n   DROP COLUMN c */\nDROP TABLE d; -- gone';
    expect(await findings('1_migration.sql', sql)).toEqual(['DROP TABLE at line 4']);
    expect(await findings('1_migration.sql', "SELECT '--'; DROP TABLE a;")).toHaveLength(1);
  });

  it('reads a required list spread over JSON lines (F3754)', async () => {
    const spec = JSON.stringify({ required: ['id', 'name'], type: 'object' }, null, 2);
    expect(await findings('openapi.json', spec)).toEqual([
      'required field added to OpenAPI schema at line 3: id',
      'required field added to OpenAPI schema at line 4: name',
    ]);
    expect(await findings('openapi.yaml', 'required: [id,\n  name]\ntype: object')).toHaveLength(2);
    expect(await findings('openapi.json', '{\n"required": [\n],\n"type": "object"\n}')).toEqual([]);
  });

  it('accepts optional and defaulted schema fields (F3755)', async () => {
    const zod = (chain: string) =>
      findings('user-schema.ts', `z.object({\n  a: z.string()${chain},\n})`);
    expect(await zod('.optional()')).toEqual([]);
    expect(await zod(".default('x')")).toEqual([]);
    expect(await zod('.nullish()')).toEqual([]);
    expect(await findings('user-schema.ts', '  a: string | undefined;')).toEqual([]);
    expect(await zod('')).toHaveLength(1);
    expect(await zod('.min(1)')).toHaveLength(1);
  });

  it('reads a Prisma field with a trailing comment (F3756)', async () => {
    expect(await findings('schema.prisma', 'model A {\n  name String // shown\n}')).toHaveLength(1);
    expect(
      await findings('schema.prisma', 'model A {\n  name String @default("//") // x\n}'),
    ).toEqual([]);
  });
});
