import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import type { SessionEvent, SessionMetadata } from '@wrongstack/contracts/types';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DefaultSessionStore } from '../../core/src/storage/session-store.js';
import { exportCmd } from '../src/subcommands/handlers/export.js';
import { renderSessionHtml } from '../src/subcommands/handlers/export-html.js';

describe('renderSessionHtml', () => {
  const meta: SessionMetadata = {
    id: 'sess-html-1',
    provider: 'anthropic',
    model: 'claude-sonnet-4-6',
    startedAt: '2026-12-07T10:00:00Z',
    endedAt: '2026-12-07T10:05:00Z',
  } as SessionMetadata;

  it('renders self-contained offline HTML with metadata, fences, thinking, tools, and diagnostics', () => {
    const events: SessionEvent[] = [
      {
        type: 'user_input',
        ts: '2026-12-07T10:00:01Z',
        content: 'Check `status` please.\n\n```ts\nconst x = 1 < 2;\n```',
      },
      {
        type: 'llm_response',
        ts: '2026-12-07T10:00:02Z',
        content: [
          { type: 'thinking', thinking: 'Let me inspect the repository.' },
          { type: 'text', text: 'Running git status now.' },
        ],
        stopReason: 'tool_use',
      },
      {
        type: 'tool_use',
        ts: '2026-12-07T10:00:03Z',
        id: 't1',
        name: 'git_status',
        input: { porcelain: true },
      },
      {
        type: 'tool_result',
        ts: '2026-12-07T10:00:04Z',
        toolUseId: 't1',
        content: 'M src/index.ts',
        isError: false,
      },
      {
        type: 'compaction',
        ts: '2026-12-07T10:02:00Z',
        before: 12000,
        after: 3200,
      },
      {
        type: 'error',
        ts: '2026-12-07T10:03:00Z',
        phase: 'tool',
        message: 'Transient failure',
      },
    ] as SessionEvent[];

    const html = renderSessionHtml(meta, events);
    expect(html).toContain('<!doctype html>');
    expect(html).toContain('Content-Security-Policy');
    expect(html).toContain('Session sess-html-1');
    expect(html).toContain('anthropic/claude-sonnet-4-6');
    expect(html).toContain(
      '<pre class="code-block" data-lang="ts"><code>const x = 1 &lt; 2;</code></pre>',
    );
    expect(html).toContain('thinking-card');
    expect(html).toContain('git_status');
    expect(html).toContain('M src/index.ts');
    expect(html).toContain('12000 &rarr; 3200 tokens');
    expect(html).toContain('Transient failure');
    expect(html).toContain('aria-label="Session timeline"');
    expect(html).toContain('href="#ev-1"');
    expect(html).toContain('1 tool');
    expect(html).toContain('Compaction (12000 → 3200)');
    expect(html).toContain('Error (tool): Transient failure');
  });

  it('escapes untrusted HTML/script payloads in metadata, messages, and tool output', () => {
    const xssMeta = {
      ...meta,
      id: '<script>alert("id")</script>',
    } as SessionMetadata;
    const events: SessionEvent[] = [
      {
        type: 'user_input',
        ts: '2026-12-07T10:00:01Z',
        content: '<img src=x onerror=alert(1)><script>evil()</script>',
      },
      {
        type: 'tool_result',
        ts: '2026-12-07T10:00:02Z',
        toolUseId: 't1',
        content: '</script><script>pwn()</script>',
        isError: true,
      },
    ] as SessionEvent[];

    const html = renderSessionHtml(xssMeta, events);
    expect(html).not.toContain('<script>alert("id")</script>');
    expect(html).not.toContain('<img src=x onerror=alert(1)>');
    expect(html).not.toContain('<script>evil()</script>');
    expect(html).not.toContain('<script>pwn()</script>');
    expect(html).toContain('&lt;script&gt;evil()&lt;/script&gt;');
  });
});

describe('exportCmd --format html', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ws-export-html-'));
  });

  afterEach(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });

  it('supports --format html and auto-detects html from .html --out extension', async () => {
    const store = new DefaultSessionStore({ dir: path.join(dir, 'sessions') });
    const writer = await store.create({
      id: 'sess-cli-html',
      model: 'gpt-5',
      provider: 'openai',
      checkout: dir,
    });
    await writer.append({
      type: 'user_input',
      ts: '2026-12-07T10:00:00Z',
      content: 'Hello HTML export',
    });
    await writer.append({
      type: 'tool_use',
      ts: '2026-12-07T10:00:01Z',
      id: 't1',
      name: 'read',
      input: { path: 'README.md' },
    });
    await writer.close();

    let stdout = '';
    const deps = {
      cwd: dir,
      sessionStore: store,
      renderer: {
        write: (s: string) => {
          stdout += s;
        },
        writeError: () => {},
      },
    };

    const code1 = await exportCmd(
      ['sess-cli-html', '--format', 'html', '--no-tools'],
      deps as never,
    );
    expect(code1).toBe(0);
    expect(stdout).toContain('<!doctype html>');
    expect(stdout).toContain('Hello HTML export');
    expect(stdout).not.toContain('README.md');

    const code2 = await exportCmd(['sess-cli-html', '--out', 'transcript.html'], deps as never);
    expect(code2).toBe(0);
    const written = await fs.readFile(path.join(dir, 'transcript.html'), 'utf8');
    expect(written).toContain('<!doctype html>');
    expect(written).toContain('README.md');
  });
});
