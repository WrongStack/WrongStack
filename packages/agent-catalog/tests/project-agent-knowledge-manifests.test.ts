import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { BUILT_IN_KNOWLEDGE_MANIFESTS, loadRoleKnowledgeManifest } from '../src/index.js';

const roots: string[] = [];

function newRoot(): string {
  const root = mkdtempSync(path.join(tmpdir(), 'ws-knowledge-manifests-'));
  roots.push(root);
  return root;
}

afterEach(() => {
  while (roots.length > 0) {
    const root = roots.pop();
    if (root) rmSync(root, { recursive: true, force: true });
  }
});

describe('built-in knowledge manifests', () => {
  it('declares a valid manifest for every covered role', () => {
    for (const [role, manifest] of Object.entries(BUILT_IN_KNOWLEDGE_MANIFESTS)) {
      expect(manifest.role).toBe(role);
      expect(manifest.checklist.length).toBeGreaterThan(0);
      for (const item of manifest.checklist) {
        expect(item.trim().length).toBeGreaterThan(0);
      }
      expect(manifest.verifyThreshold).toBeGreaterThan(0);
      expect(manifest.verifyThreshold).toBeLessThanOrEqual(1);
      // Only fixed, machine-readable JSON registries belong in liveQueries
      // (the android doctrine); every entry must be an https endpoint with a
      // concrete field key and a human-readable description.
      for (const query of Object.values(manifest.liveQueries)) {
        expect(query.registry.startsWith('https://')).toBe(true);
        expect(query.key.trim().length).toBeGreaterThan(0);
        expect(query.description.trim().length).toBeGreaterThan(0);
      }
    }
  });

  it('covers the version-sensitive roles that route live-version work', () => {
    for (const role of ['android', 'frontend', 'executor', 'tech-stack', 'dependency', 'backend']) {
      expect(BUILT_IN_KNOWLEDGE_MANIFESTS[role]).toBeDefined();
    }
  });

  it('serves built-ins at spawn time; a project knowledge.json override wins', () => {
    const root = newRoot();
    const builtIn = loadRoleKnowledgeManifest('tech-stack', root);
    expect(builtIn?.role).toBe('tech-stack');
    expect(builtIn?.liveQueries['typescript']).toBeDefined();

    mkdirSync(path.join(root, '.wrongstack', 'agents', 'tech-stack'), { recursive: true });
    writeFileSync(
      path.join(root, '.wrongstack', 'agents', 'tech-stack', 'knowledge.json'),
      JSON.stringify({
        role: 'tech-stack',
        liveQueries: {},
        checklist: ['project-specific check'],
        verifyThreshold: 0.7,
      }),
      'utf8',
    );
    const override = loadRoleKnowledgeManifest('tech-stack', root);
    expect(override?.checklist).toEqual(['project-specific check']);
    expect(override?.verifyThreshold).toBe(0.7);
  });
});
