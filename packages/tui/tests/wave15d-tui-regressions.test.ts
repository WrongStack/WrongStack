import { describe, expect, it } from 'vitest';
import { commandArgsPreview } from '../src/components/command-list-window.js';
import { validateDraft } from '../src/components/user-input-draft.js';
import { worktreeAxisLine, worktreeBaseRuns } from '../src/components/worktree-timeline-bars.js';
import { validatePasteContent } from '../src/input-validation/terminal.js';
import { feedPaste } from '../src/paste-accumulator.js';
import { buildSteeringPreamble } from '../src/steering-preamble.js';

describe('Wave 15D TUI regressions (F1276-F1281)', () => {
  it('F1276: feedPaste exits overflow when [201~ end marker splits across the overflow boundary', () => {
    const s1 = feedPaste(null, `[200~${'a'.repeat(49_997)}[20`);
    const s2 = feedPaste(s1!.accum, '1');
    const s3 = feedPaste(s2!.accum, '~');
    expect(s3?.accum).toBeNull();
  });

  it('F1277: validateDraft uses Object.hasOwn for prototype-key question IDs', () => {
    const res = validateDraft(
      [{ id: 'toString', kind: 'text', label: 'Name', required: true } as never],
      {},
    );
    expect(res.valid).toBe(false);
    expect(res.missingCount).toBe(1);
  });

  it('F1278: worktreeAxisLine and worktreeBaseRuns handle NaN ticks and Infinity width safely', () => {
    expect(worktreeAxisLine([Number.NaN, 0, 1], 0, 10, 10, (n) => `t${n}`)).toBe('t0        ');
    expect(worktreeAxisLine([0], 0, 10, Number.POSITIVE_INFINITY, String)).toBe('');
    expect(
      worktreeBaseRuns({ baseCommits: [], start: 0, end: 10 } as never, Number.POSITIVE_INFINITY),
    ).toEqual([]);
  });

  it('F1279: validatePasteContent keeps a paste that holds a lone UTF-16 surrogate', () => {
    expect(validatePasteContent('hello 🚀 world').valid).toBe(true);
    expect(validatePasteContent('hello\uD800world').valid).toBe(true);
    expect(validatePasteContent('hello\uDC00world').valid).toBe(true);
  });

  it('F1280: buildSteeringPreamble never splits a UTF-16 surrogate pair at the -300 tail boundary', () => {
    const out = buildSteeringPreamble(
      {
        runningTools: [],
        subagentsTerminated: 0,
        subagents: [],
        partialAssistantText: `🚀${'a'.repeat(299)}`,
      },
      'stop',
    );
    expect(out.isWellFormed()).toBe(true);
  });

  it('F1281: commandArgsPreview returns empty string on NaN width', () => {
    expect(commandArgsPreview('--foo --bar <path>', Number.NaN)).toBe('');
  });
});
