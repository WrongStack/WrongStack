import { type ExecResult, execCommand } from '../exec-command.js';

/** Injectable command runner (defaults to execCommand) for testability. */
export type Exec = (opts: {
  command: string;
  args: string[];
  cwd: string;
  timeoutMs: number;
  shell?: boolean | undefined;
}) => Promise<ExecResult>;

/**
 * Extract the model's patch from a finished SWE-bench workdir.
 *
 * The workdir is a git checkout at the instance's base commit; the agent's
 * edits are uncommitted. `git add -A` stages new/modified/deleted files, then
 * `git diff --cached` produces a unified diff in the exact form the official
 * SWE-bench harness expects as `model_patch`.
 *
 * Changes to files touched by the held-out `test_patch` are stripped: the
 * harness applies the model patch and then the test patch, and the agent is
 * told not to edit tests — dropping those sections keeps the model patch from
 * conflicting with (or sneaking changes into) the graded tests.
 */
export async function extractModelPatch(opts: {
  workdir: string;
  /** The instance's held-out test patch, used to exclude test-file edits. */
  testPatch?: string | undefined;
  timeoutMs: number;
  exec?: Exec | undefined;
}): Promise<string> {
  const exec = opts.exec ?? execCommand;
  // git is a real executable — no shell needed, so nothing in the (controlled)
  // args is ever interpreted.
  const staged = await exec({
    command: 'git',
    args: ['add', '-A'],
    cwd: opts.workdir,
    timeoutMs: opts.timeoutMs,
    shell: false,
  });
  assertGitSuccess(staged, 'add');
  // Pin the output format: the user's git config otherwise chooses it —
  // diff.mnemonicPrefix / diff.noprefix change the `a/` `b/` headers the
  // test-file filter below parses (held-out test edits then LEAKED into the
  // prediction), an external diff driver or a .gitattributes textconv replaces
  // the patch text with something `git apply` cannot use.
  const diff = await exec({
    command: 'git',
    args: [
      'diff',
      '--cached',
      '--no-color',
      '--no-ext-diff',
      '--no-textconv',
      '--src-prefix=a/',
      '--dst-prefix=b/',
    ],
    cwd: opts.workdir,
    timeoutMs: opts.timeoutMs,
    shell: false,
  });
  assertGitSuccess(diff, 'diff');
  const raw = diff.stdout;
  const testPaths = opts.testPatch ? extractPatchPaths(opts.testPatch) : new Set<string>();
  // Always drop two kinds of sections: (1) edits to the held-out test files,
  // and (2) harness bookkeeping the wstack subprocess writes into the checkout
  // (the `.gitignore` `.wrongstack/` line and any `.wrongstack/` dir) — neither
  // is part of the model's fix, and both would corrupt a SWE-bench prediction.
  return filterPatchSections(
    raw,
    (a, b) => testPaths.has(a) || testPaths.has(b) || isHarnessArtifact(a) || isHarnessArtifact(b),
  );
}

function assertGitSuccess(result: ExecResult, step: string): void {
  if (result.exitCode !== 0 || result.timedOut || result.truncated) {
    throw new Error(
      `Cannot extract model patch: git ${step} failed (exit=${String(result.exitCode)}, timeout=${result.timedOut}, truncated=${result.truncated ?? false}): ${result.stderr}`,
    );
  }
}

/** True for paths the wstack harness itself creates/edits in the checkout. */
function isHarnessArtifact(p: string): boolean {
  return p === '.gitignore' || p.split('/')[0] === '.wrongstack';
}

/**
 * Collect the file paths a unified diff touches. Reads both the
 * `diff --git a/<p> b/<p>` header and the `+++ b/<p>` / `--- a/<p>` lines so it
 * works on patches produced by git or by `diff -u`.
 */
export function extractPatchPaths(patch: string): Set<string> {
  const paths = new Set<string>();
  for (const rawLine of patch.split('\n')) {
    const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
    const git = gitHeaderPaths(line);
    if (git) {
      paths.add(git[0]);
      paths.add(git[1]);
      continue;
    }
    const minus = /^--- (?:a\/)?(.+)$/.exec(line);
    if (minus) {
      const p = headerPath(minus[1] as string);
      if (p !== '/dev/null') paths.add(p);
    }
    const plus = /^\+\+\+ (?:b\/)?(.+)$/.exec(line);
    if (plus) {
      const p = headerPath(plus[1] as string);
      if (p !== '/dev/null') paths.add(p);
    }
  }
  return paths;
}

/**
 * Drop every per-file section of `patch` whose target path is in `exclude`.
 * Sections are delimited by `diff --git` headers (git's format).
 */
export function filterPatchExcludingPaths(patch: string, exclude: Set<string>): string {
  if (exclude.size === 0) return patch;
  return filterPatchSections(patch, (a, b) => exclude.has(a) || exclude.has(b));
}

/**
 * Drop each per-file section for which `shouldDrop(aPath, bPath)` is true.
 *
 * Sections are delimited by `diff --git` headers (git's format) or, when the
 * patch has none, by `---`/`+++` unified-diff headers (`diff -u`'s format) —
 * matching the dual-format support in {@link extractPatchPaths}. A path cannot
 * begin with a literal `--- `/`+++ ` content line, so those are unambiguous
 * section starts in the absence of `diff --git` headers.
 */
export function filterPatchSections(
  patch: string,
  shouldDrop: (aPath: string, bPath: string) => boolean,
): string {
  // The final newline is split off and re-added: left in, it became an empty
  // last "line" of the LAST section, so dropping that section (a held-out test
  // file usually sorts last) cut the kept patch mid-line — `git apply` and
  // `patch` both reject that, failing the whole prediction.
  const trailingNewline = patch.endsWith('\n');
  const lines = (trailingNewline ? patch.slice(0, -1) : patch).split('\n');
  const out: string[] = [];
  let skipping = false;
  let gitFormat = false;
  // In diff -u mode a section's `--- old`/`+++ new` headers pair up; the drop
  // decision depends on BOTH paths, so buffer the header lines and flush them
  // only once the whole section's skip state is known (at the first content
  // line, the next section start, or EOF). This keeps a dropped section from
  // leaking a lone `---`/`+++` header.
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] as string;
    const header = gitHeaderPaths(line);
    if (header) {
      gitFormat = true;
      skipping = shouldDrop(...header);
    } else if (!gitFormat) {
      const minus = /^--- (?:a\/)?(.+)$/.exec(line);
      const nextLine = i + 1 < lines.length ? (lines[i + 1] as string) : undefined;
      const plus = nextLine !== undefined ? /^\+\+\+ (?:b\/)?(.+)$/.exec(nextLine) : null;
      if (minus && plus) {
        const rawA = headerPath(minus[1] as string);
        const rawB = headerPath(plus[1] as string);
        const aPath = rawA === '/dev/null' ? '' : rawA;
        const bPath = rawB === '/dev/null' ? '' : rawB;
        skipping = shouldDrop(aPath, bPath);
        if (!skipping) {
          out.push(line, nextLine as string);
        }
        i++;
        continue;
      }
    }
    if (!skipping) out.push(line);
  }
  if (out.length === 0) return '';
  return trailingNewline ? `${out.join('\n')}\n` : out.join('\n');
}

/**
 * Both paths of a `diff --git` header. git C-quotes a side whose name holds
 * non-ASCII or special bytes (`"b/\303\251.py"`); an unrecognized header made
 * its section inherit the fate of the one before it.
 */
function gitHeaderPaths(line: string): [string, string] | undefined {
  const match =
    /^diff --git (?:a\/(.+?)|("(?:[^"\\]|\\.)*")) (?:b\/(.+)|("(?:[^"\\]|\\.)*"))$/.exec(line);
  if (!match) return undefined;
  return [match[1] ?? unquotePath(match[2] ?? ''), match[3] ?? unquotePath(match[4] ?? '')];
}

/** The path of a `---`/`+++` line, without its timestamp and git quoting. */
function headerPath(raw: string): string {
  const value = stripTimestamp(raw);
  return /^".*"$/.test(value) ? unquotePath(value) : value;
}

const C_ESCAPES: Readonly<Record<string, number>> = {
  a: 7,
  b: 8,
  t: 9,
  n: 10,
  v: 11,
  f: 12,
  r: 13,
};

/** Undo git's C quoting (`\NNN` are UTF-8 bytes) and drop the `a/` or `b/` prefix. */
function unquotePath(quoted: string): string {
  const bytes: Buffer[] = [];
  for (const [part, octal, escaped] of quoted.slice(1, -1).matchAll(/\\([0-7]{3})|\\(.)|[^\\]+/g)) {
    if (octal) bytes.push(Buffer.of(Number.parseInt(octal, 8)));
    else if (escaped) bytes.push(Buffer.of(C_ESCAPES[escaped] ?? escaped.charCodeAt(0)));
    else bytes.push(Buffer.from(part));
  }
  return Buffer.concat(bytes)
    .toString('utf8')
    .replace(/^[ab]\//, '');
}

/** Strip a trailing tab+timestamp some diff tools append to `+++`/`---` paths. */
function stripTimestamp(p: string): string {
  const tab = p.indexOf('\t');
  return tab === -1 ? p : p.slice(0, tab);
}
