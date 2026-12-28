/** Install and commit commands in the spellings shells and models really use. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { extractHeredocs } from '../src/commit-validator/heredoc-message.js';
import commitValidator from '../src/commit-validator/index.js';
import { parseInstallCommands } from '../src/dep-guard/install-commands.js';
import {
  AUDITED_TOOLS_MATCHER,
  isInstallCommand,
  resolveAuditTargets,
} from '../src/dependency-vulnerability-gate/audit-target.js';
import licenseGate from '../src/license-audit-gate/index.js';
import { loadPlugin, type TempProject, tempProject } from './helpers/plugin-host.js';

const names = (command: string) =>
  parseInstallCommands(command).flatMap((entry) => entry.packages.map((pkg) => pkg.name));

describe('install arguments that name no registry package', () => {
  it.each([
    ['a redirection (F3739)', 'npm install express > /dev/null 2>&1', ['express']],
    ['a glued redirection (F3739)', 'npm install express 2>err.log >>out.log', ['express']],
    ['a pip range is not a redirection (F3739)', 'pip install "a>=1" b>=2', ['a', 'b']],
    ['a wheel or source archive (F3740)', 'pip install d/a.whl b.tar.gz c.zip flask', ['flask']],
    ['an npm tarball (F3740)', 'npm i p.tar.gz q.tgz zod', ['zod']],
    ['a quoted URL (F3741)', 'pip install "git+https://x.test/a.git" flask', ['flask']],
    ['a quoted local path (F3741)', 'pip install ".[dev]" flask', ['flask']],
    ['an option value (F3742)', 'npm i --loglevel error zod', ['zod']],
    ['a pnpm option value (F3742)', 'pnpm add --reporter silent zod', ['zod']],
    ['a GitHub shorthand (F3744)', 'npm i owner/repo#v1 github:a/b zod', ['zod']],
    ['a scoped name is no shorthand (F3744)', 'npm i @scope/pkg@1 zod', ['@scope/pkg', 'zod']],
  ])('%s', (_name, command, expected) => {
    expect(names(command)).toEqual(expected);
  });

  it.each([
    'pip --quiet install evil',
    'pip3.11 install evil',
    'pip --proxy http://p.test install evil',
    'uv --quiet pip install evil',
    'uv --project app add evil',
  ])('sees the install behind global options: %s (F3743)', (command) => {
    expect(names(command)).toEqual(['evil']);
  });

  it('does not read another pip command as an install (F3743)', () => {
    expect(names('pip --quiet uninstall evil')).toEqual([]);
    expect(names('pip download install-helper')).toEqual([]);
  });
});

describe('dependency gates', () => {
  let project: TempProject;
  beforeEach(() => {
    project = tempProject();
    project.put('node_modules/ok/package.json', '{"name":"ok","license":"MIT"}');
    project.put('node_modules/bad/package.json', '{"name":"bad","license":"GPL-3.0"}');
  });
  afterEach(() => project.remove());

  it('audits a project whose lockfile is npm-shrinkwrap.json as npm (F3745)', async () => {
    project.put('pnpm-lock.yaml', '');
    project.put('two/npm-shrinkwrap.json', '');
    const targets = await resolveAuditTargets({
      toolName: 'bash',
      toolInput: { command: 'cd two && npm i x' },
      cwd: project.root,
    });
    expect(targets.map((t) => t.manager)).toEqual(['npm']);
  });

  it('covers installs run through pwsh (F3746)', async () => {
    expect(AUDITED_TOOLS_MATCHER.split('|')).toContain('pwsh');
    const call = (command: string) =>
      isInstallCommand({ toolName: 'pwsh', toolInput: { command } });
    expect([call('npm i bad'), call('npm test')]).toEqual([true, false]);
    const { hooks } = await loadPlugin(licenseGate, 'license-audit-gate');
    expect(hooks[0]?.matcher.split('|')).toContain('pwsh');
  });

  it('skips an install that writes nothing into node_modules (F3747)', async () => {
    const { hooks } = await loadPlugin(licenseGate, 'license-audit-gate', {
      allowedLicenses: ['MIT'],
    });
    const run = (command: string) =>
      hooks[0]?.run({ toolName: 'bash', toolInput: { command, cwd: project.root } })?.decision;
    for (const command of [
      'npm i -g typescript',
      'npm install --global typescript',
      'pnpm add -g typescript',
      'yarn global add typescript',
      'npm i --dry-run typescript',
      'npm i ok',
    ]) {
      expect(run(command), command).toBeUndefined();
    }
    for (const command of [
      'npm i bad',
      'npm i -g typescript && npm i bad',
      'npm i --global-style bad',
      'npm i --no-global bad',
      'npm i --global=false bad',
      'npm i bad & echo -g',
      'npm i bad # -g',
      // Written to the manifest and lockfile: a later `npm ci` names no package.
      'npm i --package-lock-only bad-unread',
      'pnpm add --lockfile-only bad-unread',
    ]) {
      expect(run(command), command).toBe('block');
    }
  });
});

describe('commit messages', () => {
  const decide = async (command: string) => {
    const { hooks } = await loadPlugin(commitValidator, 'commit-validator');
    return (await hooks[0]?.run({ toolName: 'bash', toolInput: { command } }))?.decision ?? 'pass';
  };
  const heredoc = (subject: string, tag = "'EOF'") =>
    `git commit -m "$(cat <<${tag}\n${subject}\n\nIt's "quoted"; and more.\nEOF\n)"`;

  it('validates the subject inside a heredoc (F3759)', async () => {
    expect(await decide(heredoc('feat: add x'))).toBe('pass');
    expect(await decide(heredoc('feat: add x', 'EOF'))).toBe('pass');
    expect(await decide(heredoc('feat: add x', '-"EOF"'))).toBe('pass');
    expect(await decide(heredoc('oops'))).toBe('block');
    expect(await decide(`${heredoc('feat: add x')} && git commit -m "oops"`)).toBe('block');
    expect(await decide('git commit -m "$(cat msg.txt)"')).toBe('block');
  });

  it('stays linear on heredocs that never close (F3759)', () => {
    const started = performance.now();
    extractHeredocs("$(cat <<'EOF'\n".repeat(40_000));
    expect(performance.now() - started).toBeLessThan(2000);
  });

  it('reads a message through its escaped quotes (F3760)', async () => {
    expect(await decide(`git commit -m "feat: \\"q\\" ${'a'.repeat(90)}"`)).toBe('block');
    expect(await decide('git commit -m "feat: \\"q\\" short"')).toBe('pass');
  });
});
