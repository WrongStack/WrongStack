import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { resolveWstackPaths } from '../../src/utils/wstack-paths.js';

it('switches data only after local activation, leaving transcripts and trust in home', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'project-data-'));
  try {
    const projectRoot = path.join(dir, 'main');
    const options = { projectRoot, globalRoot: path.join(dir, 'home') };
    const state = path.join(projectRoot, '.wrongstack', 'state');
    mkdirSync(state, { recursive: true });
    const before = resolveWstackPaths(options);
    expect(before.projectCodebaseIndex).toBe(path.join(before.projectDir, 'codebase-index'));
    mkdirSync(before.projectDir, { recursive: true });
    const marker = path.join(before.projectDir, 'local-state-v1.json');
    writeFileSync(marker, JSON.stringify({ root: projectRoot }));
    const after = resolveWstackPaths(options);
    expect(after.projectCodebaseIndex).toBe(path.join(state, 'codebase-index'));
    expect(after.projectMemory).toBe(path.join(state, 'memory.md'));
    expect(after.projectRequirementIntakes).toBe(path.join(state, 'requirement-intakes'));
    expect(after.projectTrust).toBe(before.projectTrust);
    expect(after.projectSessions).toBe(before.projectSessions);
    writeFileSync(marker, JSON.stringify({ root: dir }));
    expect(() => resolveWstackPaths(options)).toThrow(/project identity/);
    writeFileSync(marker, 'x'.repeat(32769));
    expect(() => resolveWstackPaths(options)).toThrow(/Invalid project state marker/);
    writeFileSync(marker, '{');
    expect(() => resolveWstackPaths(options)).toThrow(SyntaxError);
    writeFileSync(marker, JSON.stringify({ root: projectRoot }));
    rmSync(state, { recursive: true });
    expect(() => resolveWstackPaths(options)).toThrow(/ENOENT/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
