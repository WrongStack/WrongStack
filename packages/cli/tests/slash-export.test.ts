import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DefaultSessionStore } from '../../core/src/storage/session-store.js';
import { buildExportCommand } from '../src/slash-commands/session.js';

describe('/export slash command', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ws-slash-export-'));
  });

  afterEach(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });

  it('exports the active session to a default self-contained HTML file and supports explicit markdown/flags', async () => {
    const store = new DefaultSessionStore({ dir: path.join(dir, 'sessions') });
    const writer = await store.create({
      id: 'sess-slash-001',
      model: 'claude-sonnet-4-6',
      provider: 'anthropic',
      checkout: dir,
    });
    await writer.append({
      type: 'user_input',
      ts: '2026-12-07T12:00:00Z',
      content: 'Audit the checkout flow',
    });
    await writer.append({
      type: 'tool_use',
      ts: '2026-12-07T12:00:01Z',
      id: 't1',
      name: 'grep',
      input: { pattern: 'checkout' },
    });

    const cmd = buildExportCommand({
      cwd: dir,
      sessionStore: store,
    } as never);

    const resHtml = await cmd.run('', { session: writer } as never);
    expect(resHtml?.message).toContain('session-sess-slash-0.html');
    const htmlContent = await fs.readFile(path.join(dir, 'session-sess-slash-0.html'), 'utf8');
    expect(htmlContent).toContain('<!doctype html>');
    expect(htmlContent).toContain('Audit the checkout flow');
    expect(htmlContent).toContain('grep');

    const resMd = await cmd.run('report.md --no-tools', { session: writer } as never);
    expect(resMd?.message).toContain('report.md');
    const mdContent = await fs.readFile(path.join(dir, 'report.md'), 'utf8');
    expect(mdContent).toContain('# Session sess-slash-001');
    expect(mdContent).toContain('Audit the checkout flow');
    expect(mdContent).not.toContain('Tool call');

    await writer.close();
  });

  it('reports an error when no active session exists or format is invalid', async () => {
    const cmd = buildExportCommand({ cwd: dir } as never);
    const noSess = await cmd.run('', {} as never);
    expect(noSess?.message).toContain('No active session');

    const badFmt = await cmd.run('--format yaml', {
      session: { id: 's1', flush: async () => {} },
    } as never);
    expect(badFmt?.message).toContain('No session store');
  });
});
