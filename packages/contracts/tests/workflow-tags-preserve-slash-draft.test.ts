/**
 * Regression: preserveWorkflowTags must not strand tags onto drafts that
 * cannot carry them. A rewritten prompt that starts with "/" is a command
 * draft; appending tags there produced "/clear\n\n:plan:" — literal text the
 * module's own parser (acceptsWorkflowTags) refuses, so the user's toggled
 * tags silently corrupted the command instead of being preserved. Found by a
 * property fuzz of the composer tag invariants (bug-hunt round 2026-12-01).
 */
import { describe, expect, it } from 'vitest';
import { draftWorkflowTags, preserveWorkflowTags } from '../src/types/workflow-tags.js';

const original = 'where should the config live :plan:';

describe('preserveWorkflowTags on slash-command drafts', () => {
  it('keeps tags active on a normal replacement text (control)', () => {
    const preserved = preserveWorkflowTags('the config belongs in the repo root', original);
    expect(draftWorkflowTags(preserved)).toEqual([':plan:']);
  });

  it('leaves a slash-command replacement text untouched instead of stranding tags', () => {
    expect(preserveWorkflowTags('/clear', original)).toBe('/clear');
  });

  it('leaves a path-leading rewritten prompt untouched', () => {
    const text = '/etc/wrongstack/config.yaml is the recommended location';
    expect(preserveWorkflowTags(text, original)).toBe(text);
  });

  it('returns the text unchanged when the original has no tags', () => {
    expect(preserveWorkflowTags('/clear', 'plain draft')).toBe('/clear');
  });

  it('still strips the replacement text own tags and re-attaches the originals', () => {
    const preserved = preserveWorkflowTags('rewrite :kanban:', original);
    expect(draftWorkflowTags(preserved)).toEqual([':plan:']);
    expect(preserved).not.toContain(':kanban:');
  });
});
