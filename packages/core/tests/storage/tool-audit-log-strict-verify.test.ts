import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ToolAuditLog } from '../../src/storage/tool-audit-log.js';

/**
 * verify() must not report a damaged log as intact. A line that does not parse
 * used to be skipped silently, so a mangled tail verified as "ok" with one
 * entry fewer, and a file the verifier could not read verified as "ok, 0".
 */
let dir: string;
let file: string;
let lines: string[];

async function record(log: ToolAuditLog, n: number): Promise<void> {
  for (let i = 0; i < n; i++) {
    await log.record({
      sessionId: 's1',
      toolName: 'bash',
      toolUseId: `t${i}`,
      input: { cmd: `echo ${i}` },
      output: `out ${i}`,
      isError: false,
    });
  }
}

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'audit-strict-'));
  file = path.join(dir, 's1.audit.jsonl');
  await record(new ToolAuditLog({ dir }), 4);
  lines = (await fs.readFile(file, 'utf8')).trimEnd().split('\n');
});

afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

const verify = () => new ToolAuditLog({ dir }).verify('s1');

describe('ToolAuditLog.verify on damaged logs', () => {
  it('still verifies an intact log', async () => {
    expect(await verify()).toEqual({ ok: true, entries: 4 });
  });

  it('flags a mangled final line as an incomplete tail, not as intact', async () => {
    await fs.writeFile(
      file,
      `${lines.slice(0, 3).join('\n')}\n${(lines[3] as string).slice(0, 40)}`,
    );
    const verdict = await verify();
    expect(verdict).toMatchObject({ ok: false, brokenAt: 3 });
    expect((verdict as { reason: string }).reason).toContain('incomplete final line');
  });

  it('catches a mangled middle entry through the chain, not by skipping it', async () => {
    await fs.writeFile(file, `${[lines[0], '{not json', lines[2], lines[3]].join('\n')}\n`);
    const verdict = await verify();
    expect(verdict).toMatchObject({ ok: false, brokenAt: 1 });
    expect((verdict as { reason: string }).reason).toContain('prevHash mismatch');
  });

  it('tolerates an interrupted-write fragment that later entries chain across', async () => {
    // The writer starts the next entry on a fresh line and chains it from the
    // last valid entry, so the fragment is dead weight, not damage.
    await fs.writeFile(file, `${[lines[0], lines[1], '{"index":2,"toolNa'].join('\n')}\n`);
    await record(new ToolAuditLog({ dir }), 1);
    expect(await verify()).toMatchObject({ ok: true, entries: 3 });
  });

  it('flags a file whose only line is unparseable', async () => {
    await fs.writeFile(file, '{garbage\n');
    expect(await verify()).toMatchObject({ ok: false, brokenAt: 0 });
  });

  it('reports a log it cannot read as a failure, never as ok with 0 entries', async () => {
    await fs.rm(file);
    await fs.mkdir(file); // a directory where the file should be: readFile → EISDIR
    const verdict = await verify();
    expect(verdict).toMatchObject({ ok: false, brokenAt: 0 });
    expect((verdict as { reason: string }).reason).toContain('could not be read');
  });

  it('keeps treating a missing log as empty', async () => {
    await fs.rm(file);
    expect(await verify()).toEqual({ ok: true, entries: 0 });
  });

  it('load() stays lenient so a damaged log can still be displayed', async () => {
    await fs.writeFile(file, `${lines.slice(0, 3).join('\n')}\n{mangled`);
    expect(await new ToolAuditLog({ dir }).load('s1')).toHaveLength(3);
  });
});
