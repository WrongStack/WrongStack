import { ALLOWED_MOUSE_BUTTONS, ALLOWED_MOUSE_KINDS } from './allow-lists.js';
import { MAX_PASTE_CHARS, MAX_PASTE_FRAGMENT_CHARS } from './limits.js';
import type { ValidationResult } from './result.js';

/**
 * Validate a keyboard input fragment from stdin.
 *
 * This catches raw bytes from the terminal BEFORE they enter the input
 * buffer. The allow-list is: known control sequences, printable ASCII,
 * and common Unicode (which terminals emit as normal keystrokes).
 *
 * Rejects:
 *  - Raw escape sequences that don't match known patterns
 *  - Fragments containing C0 control chars other than tab/newline (0x09, 0x0a)
 *  - Fragments longer than MAX_PASTE_FRAGMENT_CHARS (likely a flood)
 */
export function validateStdinFragment(data: Buffer | string): ValidationResult<string> {
  const s = typeof data === 'string' ? data : data.toString('utf8');

  if (s.length > MAX_PASTE_FRAGMENT_CHARS) {
    return {
      valid: false,
      error: `stdin: fragment exceeds ${MAX_PASTE_FRAGMENT_CHARS.toLocaleString()} chars (got ${s.length}).`,
    };
  }

  // Allow known CSI sequences: standard arrows, Home, End, F-keys, mouse
  // Escape is handled specially by the ESC-buffering logic, so bare \x1b
  // is allowed (it's the start of a multi-byte sequence or a standalone Esc).
  const KNOWN_ANCHORED =
    /^(?:\x1b(?:\[[\d;]*[A-DHFR]|\[\[\w+\]|\[[\d;]*[a-z]|O[A-Za-z]|\[[0-9]{1,2}[~]|\[<[\d;]+[Mm])|[ -~]|[\xA0-\uFFFF]|[\t\n])+$/;

  // If it matches known patterns, pass.
  if (KNOWN_ANCHORED.test(s)) return { valid: true, value: s };

  // Reject fragments with C0 control characters (0x00-0x1f) except tab (0x09),
  // newline (0x0a), and escape (0x1b) which is the CSI prefix.
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    if (code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x1b) {
      return {
        valid: false,
        error: `stdin: C0 control char 0x${code.toString(16)} at position ${i} is not on the allow-list.`,
      };
    }
  }

  // Reject C1 control chars (0x80-0x9f) that terminals interpret as 8-bit
  // CSI/OSC/DCS/ST/PM/APC introducers.
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    if (code >= 0x80 && code <= 0x9f) {
      return {
        valid: false,
        error: `stdin: C1 control char 0x${code.toString(16)} at position ${i} is not on the allow-list.`,
      };
    }
  }

  // Reject fragments with orphaned ESC bytes that don't form a known sequence
  for (let escIndex = s.indexOf('\x1b'); escIndex >= 0 && escIndex < s.length - 1; ) {
    const next = s[escIndex + 1] as string;
    if (next !== '[' && next !== 'O' && next !== ']' && next !== 'P' && next !== 'X') {
      return {
        valid: false,
        error: `stdin: escape byte followed by unexpected 0x${next.charCodeAt(0).toString(16)} at position ${escIndex + 1}.`,
      };
    }
    escIndex = s.indexOf('\x1b', escIndex + 2);
  }

  return { valid: true, value: s };
}

/**
 * Validate a fully-assembled paste payload AFTER the terminal markers
 * have been stripped by paste-accumulator.ts.
 *
 * Rejects:
 *  - Paste > MAX_PASTE_CHARS
 *  - Paste containing C0 control chars (except \n, \t)
 *  - Paste that looks binary (>30% non-printable)
 *  - Paste with unbalanced surrogate pairs
 */
export function validatePasteContent(content: string): ValidationResult<string> {
  if (content.length === 0) {
    return { valid: false, error: 'paste: empty content.' };
  }

  if (content.length > MAX_PASTE_CHARS) {
    return {
      valid: false,
      error: `paste: exceeds ${MAX_PASTE_CHARS.toLocaleString()} chars (got ${content.length}).`,
    };
  }

  // Reject C0 control chars (except \t=0x09, \n=0x0a, \r=0x0d)
  let nonPrintableCount = 0;
  for (let i = 0; i < content.length; i++) {
    const code = content.charCodeAt(i);
    if (code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d) {
      return {
        valid: false,
        error: `paste: C0 control char 0x${code.toString(16)} at position ${i} is not allowed.`,
      };
    }
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < content.length ? content.charCodeAt(i + 1) : 0;
      if (next < 0xdc00 || next > 0xdfff) {
        return {
          valid: false,
          error: `paste: unbalanced high surrogate at position ${i}.`,
        };
      }
      i++;
      continue;
    }
    if (code >= 0xdc00 && code <= 0xdfff) {
      return {
        valid: false,
        error: `paste: unbalanced low surrogate at position ${i}.`,
      };
    }
    if (code === 0x7f || (code >= 0x80 && code <= 0x9f)) nonPrintableCount++;
  }

  // Reject binary-looking paste: >30% non-printable (excluding common whitespace)
  if (content.length > 10 && nonPrintableCount / content.length > 0.3) {
    return {
      valid: false,
      error: `paste: content appears binary (${((nonPrintableCount / content.length) * 100).toFixed(0)}% non-printable chars).`,
    };
  }

  return { valid: true, value: content };
}

/**
 * Validate a parsed mouse event from the SGR protocol.
 *
 * Rejects:
 *  - Unknown mouse event kinds
 *  - Unknown button values
 *  - Coordinates outside reasonable terminal bounds (0 < x < 5000, 0 < y < 5000)
 *  - Wheel values other than -1, 0, 1
 */
export function validateMouseEvent(event: {
  kind: string;
  button: string;
  x: number;
  y: number;
  wheel: number;
  shift?: boolean;
  meta?: boolean;
  ctrl?: boolean;
  motion?: boolean;
}): ValidationResult<{
  kind: string;
  button: string;
  x: number;
  y: number;
  wheel: number;
  shift: boolean;
  meta: boolean;
  ctrl: boolean;
  motion: boolean;
}> {
  const kind = event.kind;
  if (!ALLOWED_MOUSE_KINDS.has(kind as string)) {
    return {
      valid: false,
      error: `mouse.kind: "${kind}" is not on the allow-list (press|release|move|wheel).`,
    };
  }

  const button = event.button;
  if (!ALLOWED_MOUSE_BUTTONS.has(button as string)) {
    return {
      valid: false,
      error: `mouse.button: "${button}" is not on the allow-list (left|middle|right|none).`,
    };
  }

  const x = event.x;
  if (!Number.isInteger(x) || x < 1 || x > 5000) {
    return {
      valid: false,
      error: `mouse.x: ${x} is out of range [1, 5000].`,
    };
  }

  const y = event.y;
  if (!Number.isInteger(y) || y < 1 || y > 5000) {
    return {
      valid: false,
      error: `mouse.y: ${y} is out of range [1, 5000].`,
    };
  }

  const wheel = event.wheel;
  if (!Number.isInteger(wheel) || (wheel !== -1 && wheel !== 0 && wheel !== 1)) {
    return {
      valid: false,
      error: `mouse.wheel: ${wheel} is not -1, 0, or 1.`,
    };
  }

  return {
    valid: true,
    value: {
      kind,
      button,
      x,
      y,
      wheel,
      shift: event.shift ?? false,
      meta: event.meta ?? false,
      ctrl: event.ctrl ?? false,
      motion: event.motion ?? false,
    },
  };
}
