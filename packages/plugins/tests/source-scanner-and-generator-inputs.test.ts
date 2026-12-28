/** Source, document and trace forms the scanners and generators have to read correctly. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import autoDoc from '../src/auto-doc/index.js';
import { validateJson } from '../src/config-validator/index.js';
import docSync from '../src/doc-sync-guard/index.js';
import { findDuplicates } from '../src/duplicate-code-detector/duplicate-code-analysis.js';
import { extractErrorLine, extractFrames } from '../src/error-lens/index.js';
import { blankComments } from '../src/runtime/source-comments.js';
import hotspots from '../src/security-hotspot-scanner/index.js';
import specLinker from '../src/spec-linker/index.js';
import testGenerator from '../src/test-generator/index.js';
import { loadPlugin, type TempProject, tempProject } from './helpers/plugin-host.js';

let project: TempProject;
beforeEach(() => {
  project = tempProject();
  vi.spyOn(process, 'cwd').mockReturnValue(project.root);
});
afterEach(() => {
  vi.restoreAllMocks();
  project.remove();
});
const at = (file: string) => `${project.root}/${file}`;

describe('error-lens', () => {
  it('reads the path of an async frame (F3757)', () => {
    expect(extractFrames('    at async /app/src/x.ts:12:5', 5)).toEqual(['/app/src/x.ts:12']);
    expect(extractFrames('    at async run (/app/src/x.ts:12:5)', 5)).toEqual(['/app/src/x.ts:12']);
    expect(extractFrames('    at /app/async/x.ts:3:1', 5)).toEqual(['/app/async/x.ts:3']);
  });

  it('reads a module-qualified exception (F3758)', () => {
    const line = 'requests.exceptions.ConnectionError: refused';
    expect(extractErrorLine(`Traceback:\n  File "a.py", line 1\n${line}`)).toBe(line);
    expect(extractErrorLine('java.lang.IllegalStateException: no')).toBe(
      'java.lang.IllegalStateException: no',
    );
    expect(extractErrorLine('see docs.python.org for help')).toBeNull();
  });
});

describe('security-hotspot-scanner', () => {
  const scan = async (text: string) => {
    project.put('h.js', text);
    const { tools } = await loadPlugin(hotspots, 'security-hotspot-scanner');
    const result = await tools['security_hotspot_scan']?.execute({ path: 'h.js' });
    return result.findings.map((f: { type: string }) => f.type);
  };

  it('tells the Function constructor from the function keyword (F3761)', async () => {
    expect(await scan('const f = function (x) { return x; };')).toEqual([]);
    expect(await scan('Function("return 1")();')).toEqual(['function_constructor']);
  });

  it('tells a shell exec from RegExp.exec (F3762)', async () => {
    expect(await scan('const m = pattern.exec(line);')).toEqual([]);
    expect(await scan('exec(cmd);')).toEqual(['exec_variable_command']);
    expect(await scan('child_process.exec(cmd);')).toEqual(['exec_variable_command']);
    expect(await scan("require('child_process').exec(cmd);")).toEqual(['exec_variable_command']);
  });
});

it('accepts a package.json that is not published without a name (F3763)', () => {
  const check = (pkg: object) => validateJson(JSON.stringify(pkg), false, 'package.json');
  expect(check({ private: true, version: '1.0.0' })).toEqual([]);
  expect(check({ type: 'commonjs' })).toEqual([]);
  expect(check({ version: '1.0.0' })).toHaveLength(1);
  expect(check({ private: true, name: 1 })).toHaveLength(1);
});

describe('duplicate-code-detector', () => {
  const nine = (line: (i: number) => string) =>
    Array.from({ length: 9 }, (_, i) => line(i)).join('\n');
  const count = (a: string, b: string) =>
    findDuplicates(
      new Map([
        ['a.ts', a],
        ['b.ts', b],
      ]),
      8,
      5,
    ).length;

  it('does not count a shared block comment as code (F3764)', () => {
    const licence = `/*\n${nine((i) => `licence text ${i}`)}\n*/`;
    expect(count(`${licence}\na();`, `${licence}\nb();`)).toBe(0);
    const glob = nine((i) => `call${i}('src/**/*.ts');`);
    expect(count(glob, glob)).toBe(1);
  });

  it('compares what follows `//` inside a string (F3765)', () => {
    const urls = (host: string) => nine((i) => `get${i}('http://${host}.test');`);
    expect(count(urls('a'), urls('b'))).toBe(0);
    expect(
      count(
        nine((i) => `f${i}(); // a`),
        nine((i) => `f${i}(); // b`),
      ),
    ).toBe(1);
  });
});

describe('spec-linker', () => {
  it('honours a glob with a directory (F3766)', async () => {
    project.put('docs/guide/a.md', 'Use secret-scanner here.');
    project.put('notes/a.md', 'Use secret-scanner here.');
    const reports = async (glob: string, file: string) => {
      const { hooks } = await loadPlugin(specLinker, 'spec-linker', { fileGlobs: [glob] });
      return Boolean(await hooks[0]?.run({ toolName: 'write', toolInput: { path: at(file) } }));
    };
    expect(await reports('docs/**/*.md', 'docs/guide/a.md')).toBe(true);
    expect(await reports('docs/guide/*.md', 'docs/guide/a.md')).toBe(true);
    expect(await reports('docs/*.md', 'docs/guide/a.md')).toBe(false);
    expect(await reports('docs/**/*.md', 'notes/a.md')).toBe(false);
  });

  it('never rewrites a URL (F3767)', async () => {
    const { hooks } = await loadPlugin(specLinker, 'spec-linker', { autoFix: true });
    const fix = async (content: string) =>
      (
        await hooks
          .find((hook) => hook.event === 'PreToolUse')
          ?.run({ toolName: 'write', toolInput: { path: 'x.md', content } })
      )?.modifiedInput?.content ?? content;
    const url = 'See https://x.test/p/secret-scanner/readme for it.';
    expect(await fix(url)).toBe(url);
    expect(await fix('https://x.test secret-scanner')).toMatch(
      /^https:\/\/x\.test \[secret-scanner\]\(/,
    );
  });
});

describe('test-generator', () => {
  const imports = async (text: string) => {
    project.put('m.ts', text);
    const { tools } = await loadPlugin(testGenerator, 'test-generator');
    const result = await tools['generate_unit_tests']?.execute({ path: 'm.ts', files: ['m.ts'] });
    return /import [^\n]*'\.\/m'/.exec(JSON.stringify(result).replace(/\\n/g, '\n'))?.[0];
  };

  it('imports a default export as the default (F3768)', async () => {
    expect(await imports('export default function a() {}')).toBe("import a from './m'");
    expect(await imports('export default class A {}\nexport const b = 1;')).toBe(
      "import A, { b } from './m'",
    );
  });

  it('never imports the word `default` as a name (F3769)', async () => {
    expect(await imports("export const b = 1;\nexport { default } from './x';")).toBe(
      "import _default, { b } from './m'",
    );
    expect(await imports('const a = 1;\nexport { a as default };')).toBe(
      "import _default from './m'",
    );
  });

  it('reads the name of a const enum (F3770)', async () => {
    expect(await imports('export const enum A { X }')).toBe("import { A } from './m'");
  });

  it('skips a commented-out export (F3771)', async () => {
    expect(await imports('// export const old = 1;\nexport const a = 1;')).toBe(
      "import { a } from './m'",
    );
    expect(await imports('/* export const old = 1; */\nexport const u = "//x";')).toBe(
      "import { u } from './m'",
    );
  });
});

it('needs the file name as a word before a document counts as naming it (F3772)', async () => {
  const warns = async (content: string) => {
    const { hooks } = await loadPlugin(docSync, 'doc-sync-guard');
    hooks[0]?.run({ toolName: 'write', toolInput: { path: 'src/log.ts' } });
    return Boolean(hooks[0]?.run({ toolName: 'write', toolInput: { path: 'README.md', content } }));
  };
  expect(await warns('see the changelog')).toBe(true);
  expect(await warns('see `src/log.ts`')).toBe(false);
  expect(await warns('The LOG module')).toBe(false);
});

describe('auto-doc', () => {
  const document = async (text: string) => {
    project.put('d.ts', text);
    const { tools } = await loadPlugin(autoDoc, 'auto-doc');
    await tools['auto_doc']?.execute({ files: ['d.ts'] });
    return project.read('d.ts');
  };
  const params = async (list: string) =>
    [...(await document(`export function f(${list}): void {\n}\n`)).matchAll(/@param (\S+)/g)].map(
      (m) => m[1],
    );

  it('writes one @param per parameter (F3773)', async () => {
    expect(
      await params('m: Map<string, number>, o?: { x: string; y: number }, ...rest: string[]'),
    ).toEqual(['m', 'o', 'rest']);
    expect(await params('a = 1, b: [x: number, y: number] = [1, 2]')).toEqual(['a', 'b']);
    expect(await params("s = 'a,b', t: string")).toEqual(['s', 't']);
    expect(await params('')).toEqual([]);
  });

  it('sees the doc comment above a decorator (F3774)', async () => {
    const source = '/** Doc. */\n@Injectable()\nexport class A {\n}\n';
    expect(await document(source)).toBe(source);
    expect(await document('@Injectable()\nexport class A {\n}\n')).toContain('/**');
  });
});

describe('blankComments', () => {
  it('keeps offsets and leaves literals alone', () => {
    const source = "a('//x'); // c1\nb(/[/*]\\/\"/); /* c\n2 */ d(`${e('`/*')}//y`) / 2 / 3; // c3";
    const blanked = blankComments(source);
    expect(blanked).toHaveLength(source.length);
    expect(blanked.replace(/ +/g, ' ').trim()).toBe(
      "a('//x'); \nb(/[/*]\\/\"/); \n d(`${e('`/*')}//y`) / 2 / 3;",
    );
    expect(blankComments("<p>Don't</p> // note")).toBe(`<p>Don't</p> // note`);
    expect(blankComments('a /* open')).toBe('a /* open');
  });

  it('stays linear on comment openers that never close', () => {
    const started = performance.now();
    blankComments('/* '.repeat(400_000));
    expect(performance.now() - started).toBeLessThan(2000);
  });
});
