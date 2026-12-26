import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { _filePermOps } from '@wrongstack/persistence';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderDomainTermsMarkdown } from '../src/domain-term-candidates.js';

/**
 * F98 (WS-045 no-mode class): renderDomainTermsMarkdown writes the project
 * domain glossary (learned project jargon) via fs.writeFile with NO mode and
 * no hardening. On Windows it stayed readable by other local accounts where
 * inheritance was not owner-only. The glossary is hardened (best-effort) and
 * the write requests 0o600 for POSIX.
 */
const icaclsCalls: Array<{ file: string; args: readonly string[] }> = [];
let dir: string;

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ws-f98-'));
  icaclsCalls.length = 0;
  _filePermOps.platform = 'win32';
  _filePermOps.userInfo = (() => ({
    username: 'tester',
    uid: -1,
    gid: -1,
    homedir: 'C:\\Users\\tester',
    shell: null,
  })) as typeof _filePermOps.userInfo;
  _filePermOps.execFileAsync = async (file, args) => {
    icaclsCalls.push({ file, args });
    return { stdout: '', stderr: '' };
  };
});

afterEach(async () => {
  _filePermOps.platform = process.platform;
  _filePermOps.userInfo = undefined;
  _filePermOps.execFileAsync = undefined;
  await fs.rm(dir, { recursive: true, force: true });
});

describe('domain glossary owner-only hardening (F98)', () => {
  it('hardens the glossary mirror', async () => {
    await renderDomainTermsMarkdown(dir, [
      { term: 'MailboxBridge', definition: 'the bridge', confidence: 0.9 },
    ] as never);
    const targets = icaclsCalls.filter((c) => c.file === 'icacls').map((c) => c.args[0]);
    expect(targets, 'glossary is hardened').toContain(
      path.join(dir, '.wrongstack', 'domain-terms.md'),
    );
  });

  it('leaves an unchanged glossary alone and hardens each file once', async () => {
    const render = (term: string) =>
      renderDomainTermsMarkdown(dir, [{ term, definition: 'd', confidence: 0.9 }] as never);
    const file = await render('One');
    const old = (await fs.readFile(file, 'utf8')).replace(/regenerated: .*/, 'regenerated: before');
    await fs.writeFile(file, old);
    await render('One');
    expect(await fs.readFile(file, 'utf8')).toBe(old);
    await render('Two');
    expect(await fs.readFile(file, 'utf8')).toContain('`Two`');
    expect(icaclsCalls).toHaveLength(1);

    // Another program replaced the file: same path, new ACL.
    await fs.writeFile(`${file}.new`, 'x');
    await fs.rename(`${file}.new`, file);
    await render('Two');
    expect(icaclsCalls).toHaveLength(2);
  });

  it('tries again when the file could not be restricted', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const works = _filePermOps.execFileAsync;
    _filePermOps.execFileAsync = async () => {
      throw new Error('icacls: access denied');
    };
    const terms = [{ term: 'One', definition: 'd', confidence: 0.9 }] as never;
    await renderDomainTermsMarkdown(dir, terms);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('access denied'));
    warn.mockRestore();
    _filePermOps.execFileAsync = works;
    await renderDomainTermsMarkdown(dir, terms);
    expect(icaclsCalls).toHaveLength(1);
  });
});
