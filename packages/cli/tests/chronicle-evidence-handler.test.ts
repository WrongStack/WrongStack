import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { resolveWstackPaths } from '@wrongstack/persistence';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { evidenceCommand } from '../src/subcommands/handlers/chronicle-evidence.js';

const id = '2026-12-18/sess_example';
const marker = 'PRIVATE_HANDLER_FIXTURE';
let root: string;
let cwd: string;
let home: string;
let project: string;

beforeEach(() => {
  const tmp = fileURLToPath(new URL('../../../.temp_files/', import.meta.url));
  mkdirSync(tmp, { recursive: true });
  root = mkdtempSync(path.join(tmp, 'ea01-handler-'));
  cwd = path.join(root, 'workspace');
  mkdirSync(cwd);
  home = path.join(root, 'state');
  vi.stubEnv('WRONGSTACK_HOME', home);
  project = resolveWstackPaths({
    projectRoot: realpathSync.native(cwd),
    globalRoot: home,
  }).projectDir;
});

afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

function invoke(...args: string[]) {
  const chunks: string[] = [];
  const status = evidenceCommand(args, cwd, (text) => chunks.push(text));
  const output = chunks.join('');
  expect(output).not.toContain(marker);
  expect(output).not.toContain(root);
  return { status, output };
}

function seedTranscript(sessionId: string) {
  const file = path.join(project, 'sessions', `${id}.jsonl`);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(
    file,
    [
      JSON.stringify({ type: 'session_start', id: sessionId }),
      JSON.stringify({ type: 'llm_response', text: marker }),
    ].join('\n'),
  );
}

describe('evidenceCommand', () => {
  it('distinguishes help from invalid input without opening a project', () => {
    cwd = path.join(root, 'missing');
    const help = invoke('--help');
    expect(help.status).toBe(0);
    expect(help.output).toContain('Usage: wstack chronicle evidence');
    for (const args of [[], [`../${marker}`], ['NUL'], [id, '--help']]) {
      expect(invoke(...args)).toEqual({ status: 2, output: help.output });
    }
  });

  it('reports an inaccessible project without disclosing its path', () => {
    cwd = path.join(root, marker);
    expect(invoke(id)).toEqual({ status: 1, output: 'Local evidence unavailable.\n' });
    expect(existsSync(cwd)).toBe(false);
  });

  it('reads an archived session without restoring a plaintext file', () => {
    const file = path.join(project, 'sessions', `${id}.jsonl`);
    mkdirSync(path.dirname(file), { recursive: true });
    const event = JSON.stringify({ type: 'session_resumed', id, title: marker });
    writeFileSync(`${file}.gz`, gzipSync(`\n${event}\n`));
    const { status, output } = invoke(id);
    expect(status).toBe(0);
    expect(JSON.parse(output)).toMatchObject({
      session: { linkage: 'linked' },
      provider: { availability: 'unavailable', linkage: 'unlinked' },
    });
    expect(existsSync(file)).toBe(false);
  });

  it('discards partial attribution when a later record is not an event', () => {
    const file = path.join(project, 'sessions', `${id}.jsonl`);
    mkdirSync(path.dirname(file), { recursive: true });
    const start = JSON.stringify({ type: 'session_start', id });
    const response = JSON.stringify({ type: 'llm_response', text: marker });
    writeFileSync(file, `${start}\n${response}\nnull`);
    const { status, output } = invoke(id);
    expect(status).toBe(0);
    expect(JSON.parse(output)).toMatchObject({
      session: { reason: 'invalid-event', linkage: 'unlinked' },
      provider: { linkage: 'unlinked' },
    });
  });

  it('reports a truncated journal without guessing a schema version', () => {
    const dir = path.join(project, 'chronicle');
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, 'chronicle.sqlite'), marker);
    const { status, output } = invoke(id);
    expect(status).toBe(0);
    expect(JSON.parse(output).journal).toMatchObject({
      availability: 'unavailable',
      reason: 'invalid-header',
      version: null,
    });
  });

  it('reports absent evidence without initializing storage', () => {
    const { status, output } = invoke(id);
    expect(status).toBe(0);
    expect(JSON.parse(output)).toMatchObject({
      session: { availability: 'unavailable', linkage: 'unlinked' },
      provider: { availability: 'unavailable' },
      repository: { availability: 'unavailable' },
      automation: { availability: 'unavailable' },
    });
    expect(existsSync(home)).toBe(false);
  });

  it('links only session metadata and treats a Git marker as unlinked', () => {
    seedTranscript(id);
    writeFileSync(path.join(cwd, '.git'), `gitdir: ${marker}`);
    const { status, output } = invoke(id);
    expect(status).toBe(0);
    expect(JSON.parse(output)).toMatchObject({
      session: { availability: 'available', linkage: 'linked' },
      provider: { availability: 'available', linkage: 'linked' },
      repository: { availability: 'available', linkage: 'unlinked' },
      publication: { linkage: 'unlinked' },
      ci: { linkage: 'unlinked' },
    });
  });

  it('refuses to attribute a response when the transcript identity differs', () => {
    seedTranscript(marker);
    const { status, output } = invoke(id);
    expect(status).toBe(0);
    expect(JSON.parse(output)).toMatchObject({
      session: { reason: 'identity-mismatch', linkage: 'unlinked' },
      provider: { availability: 'unavailable', linkage: 'unlinked' },
    });
  });

  it('isolates an unsupported metrics schema from a valid session and busy journal', () => {
    seedTranscript(id);
    const dir = path.join(project, 'chronicle');
    mkdirSync(dir);
    const header = Buffer.alloc(100);
    header.write('SQLite format 3\0');
    header.writeInt32BE(99, 60);
    writeFileSync(path.join(dir, 'metrics.db'), header);
    writeFileSync(path.join(dir, 'chronicle.sqlite-wal'), marker);
    const { status, output } = invoke(id);
    expect(status).toBe(0);
    expect(JSON.parse(output)).toMatchObject({
      session: { linkage: 'linked' },
      journal: { availability: 'unavailable', reason: 'active-sidecar' },
      tasks: { availability: 'unsupported', version: 99 },
      files: { availability: 'unsupported', version: 99 },
      daily: { availability: 'unsupported', version: 99 },
    });
  });
});
