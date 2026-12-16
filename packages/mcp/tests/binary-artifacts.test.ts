import { existsSync, readFileSync, readdirSync, statSync, utimesSync } from 'node:fs';
import * as path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  _resetMcpArtifactSweepForTests,
  MAX_ARTIFACT_BYTES,
  mcpArtifactDir,
  saveMcpBinaryPayload,
} from '../src/binary-artifacts.js';

const b64 = (bytes: Buffer): string => bytes.toString('base64');

describe('saveMcpBinaryPayload', () => {
  beforeEach(() => _resetMcpArtifactSweepForTests());

  it('writes the decoded bytes under the artifact dir with a mime-derived extension', () => {
    const bytes = Buffer.from('RIFFdemo-audio-bytes');
    const file = saveMcpBinaryPayload(b64(bytes), 'audio/wav');
    expect(file).toBeDefined();
    expect(path.dirname(file as string)).toBe(mcpArtifactDir());
    expect(path.extname(file as string)).toBe('.wav');
    expect(readFileSync(file as string).equals(bytes)).toBe(true);
  });

  it('is content-addressed and idempotent', () => {
    const payload = b64(Buffer.from('same payload'));
    const first = saveMcpBinaryPayload(payload, 'application/zip');
    const second = saveMcpBinaryPayload(payload, 'application/zip');
    expect(second).toBe(first);
    expect(
      readdirSync(mcpArtifactDir()).filter((n) => n === path.basename(first as string)),
    ).toHaveLength(1);
  });

  it('falls back to .bin for an unknown or hostile mime type', () => {
    const file = saveMcpBinaryPayload(b64(Buffer.from('x1')), '../../etc/passwd; charset=x');
    expect(path.extname(file as string)).toBe('.bin');
    expect(path.dirname(file as string)).toBe(mcpArtifactDir());
  });

  it('ignores mime parameters and case', () => {
    const file = saveMcpBinaryPayload(b64(Buffer.from('pdf-bytes')), 'Application/PDF; x=1');
    expect(path.extname(file as string)).toBe('.pdf');
  });

  it.each([
    ['empty', ''],
    ['not base64', 'not*base64!'],
    ['bad length', 'AAA'],
    ['padding in the middle', 'AA==AAAA'],
  ])('rejects %s input without writing', (_name, input) => {
    expect(saveMcpBinaryPayload(input, 'audio/wav')).toBeUndefined();
  });

  it('refuses a payload over the size bound before decoding it', () => {
    const oversized = 'A'.repeat((Math.ceil(MAX_ARTIFACT_BYTES / 3) + 1) * 4);
    expect(saveMcpBinaryPayload(oversized, 'audio/wav')).toBeUndefined();
  });

  it('sweeps retained files older than seven days', () => {
    const old = saveMcpBinaryPayload(b64(Buffer.from('stale payload')), 'audio/mpeg') as string;
    const past = (Date.now() - 8 * 24 * 60 * 60 * 1000) / 1000;
    utimesSync(old, past, past);
    _resetMcpArtifactSweepForTests();
    const fresh = saveMcpBinaryPayload(b64(Buffer.from('fresh payload')), 'audio/mpeg') as string;
    expect(existsSync(old)).toBe(false);
    expect(statSync(fresh).isFile()).toBe(true);
  });

  it('keeps a re-used payload alive when the sweep runs in the same call', () => {
    const payload = b64(Buffer.from('reused after eight days'));
    const file = saveMcpBinaryPayload(payload, 'audio/ogg') as string;
    const past = (Date.now() - 8 * 24 * 60 * 60 * 1000) / 1000;
    utimesSync(file, past, past);
    _resetMcpArtifactSweepForTests();
    expect(saveMcpBinaryPayload(payload, 'audio/ogg')).toBe(file);
    expect(existsSync(file)).toBe(true);
  });
});
