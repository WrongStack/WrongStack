import { describe, expect, it } from 'vitest';
import { validatePasteContent, validateStdinFragment } from '../src/input-validation/terminal.js';
import { feedPaste } from '../src/paste-accumulator.js';
import { reduceComposer } from '../src/reducers/composer.js';
import { pruneToolInput } from '../src/reducers/helpers.js';
import { encodeOsc7501Status } from '../src/terminal-protocols.js';
import {
  displayWidth,
  stripAnsi,
  truncateDisplay,
  truncateDisplayStart,
} from '../src/terminal-width.js';

describe('TUI edge cases', () => {
  it('rejects C1 controls, subsequent bad ESC sequences', () => {
    expect(validateStdinFragment('\x9b2J\x9d52;c;YQ==\x9c').valid).toBe(false);
    expect(validateStdinFragment('\x1b[A\x1b=bad').valid).toBe(false);
    // One broken character must not cost the person the whole paste.
    expect(validatePasteContent('ok\ud800end').valid).toBe(true);
    expect(validatePasteContent('ok😀end').valid).toBe(true);
  });

  it('strips C1 controls, the 8-bit forms of the escape introducers', () => {
    // Nothing that is removed may join its neighbours into a new sequence.
    for (const split of [
      '\x1b\x80[31m',
      '\x1b\x80]52;c;AAAA\x07',
      '\x1b\x1bcc',
      '\x1b\x1b\x1bccc',
      'a\x1b',
    ])
      expect(/[\x1b\x80-\x9f]/.test(stripAnsi(split))).toBe(false);
    expect(/[\x80-\x9f]/.test(stripAnsi('\x9b31mred\x9d52;c;YQ==\x9c'))).toBe(false);
  });

  it('handles split [201~ in paste overflow and strips PM/APC sequences', () => {
    const r1 = feedPaste(null, `\x1b[200~${'x'.repeat(500_001)}`);
    const r2 = feedPaste(r1?.accum ?? null, '[20');
    const r3 = feedPaste(r2?.accum ?? null, '1~');
    expect(r3?.accum).toBeNull();
    // Also when the read that overflows already holds the start of the marker.
    const o1 = feedPaste(null, `\x1b[200~${'x'.repeat(500_001)}[20`);
    expect(o1?.error).toBeTruthy();
    expect(feedPaste(o1?.accum ?? null, '1~')?.accum).toBeNull();
    expect(feedPaste(null, '\x1b[200~a\x1b^secret\x1b\\b\x1b[201~')?.complete).toBe('ab');
    expect(feedPaste(null, '\x1b[200~a\x1b_secret\x1b\\b\x1b[201~')?.complete).toBe('ab');
  });

  it('wraps slashPickerMove without negative indices', () => {
    const st = {
      slashPicker: { open: true, query: '', matches: ['a', 'b', 'c'], selected: 0 },
    } as never;
    expect(
      reduceComposer(st, { type: 'slashPickerMove', delta: -5 } as never).slashPicker.selected,
    ).toBe(1);
  });

  it('does not split surrogate pairs in encodeOsc7501Status', () => {
    const seq = encodeOsc7501Status({ state: 'working', msg: `${'a'.repeat(238)}😀b` });
    const b64 = seq.match(/msg=([^\x1b:]+)/)?.[1] ?? '';
    expect(Buffer.from(b64, 'base64').toString('utf8').includes('\uFFFD')).toBe(false);
  });

  it('guards surrogate pairs in pruneToolInput and clamps ellipsis width', () => {
    const p = pruneToolInput(`${'a'.repeat(2047)}😀b`) as string;
    const code = p.charCodeAt(2047);
    expect(code >= 0xd800 && code <= 0xdbff).toBe(false);
    expect(displayWidth(truncateDisplay('abcdef', 1, '...'))).toBeLessThanOrEqual(1);
    expect(displayWidth(truncateDisplayStart('abcdef', 1, '...'))).toBeLessThanOrEqual(1);
  });
});
