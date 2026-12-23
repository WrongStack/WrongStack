export interface ProviderPickerState {
  query: string;
  selected: number;
  status: 'typing' | 'submitted' | 'cancelled';
}

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

export function dropLastGrapheme(text: string): string {
  return text.slice(0, graphemes.segment(text).containing(text.length - 1)?.index ?? 0);
}

/** Group adjacent text so pastes filter once. Keep CSI/SS3 sequences intact. */
function splitPickerKeys(chunk: string): { keys: string[]; pending: string } {
  const keys: string[] = [];
  let pending = '';
  let text = '';
  for (const ch of chunk) {
    // A control key (notably Return) cannot continue an escape sequence.
    if (pending === '\x1b' && ch < ' ' && ch !== '\x1b') {
      keys.push(pending);
      pending = '';
    }
    if (!pending && ch >= ' ' && (ch < '\x7f' || ch >= '\xa0')) {
      text += ch;
      continue;
    }
    if (text) {
      keys.push(text);
      text = '';
    }
    if (ch === '\x1b') {
      if (pending === ch) keys.push(ch);
      pending = ch;
    } else if (pending === '\x1b' && (ch === '[' || ch === 'O')) {
      pending += ch;
    } else if (pending && ch >= '@' && ch <= '~') {
      keys.push(pending + ch);
      pending = '';
    } else if (pending && ch >= ' ' && ch <= '?' && pending.length < 32) {
      pending += ch;
    } else {
      pending = '';
      keys.push(ch);
    }
  }
  if (text) keys.push(text);
  return { keys, pending };
}

// Keep provenance for fields where even a single letter can be a shortcut.
type PickerKey = string | { paste: string };

/** A lone Esc is indistinguishable from the start of an arrow until the next read. */
export function pickerKeyDecoder(deliver: (keys: PickerKey[]) => void) {
  let pending = '';
  let pasting = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  function dispose() {
    clearTimeout(timer);
    pending = '';
    pasting = false;
  }
  function push(chunk: string) {
    clearTimeout(timer);
    const decoded = splitPickerKeys(pending + chunk);
    pending = decoded.pending;
    const keys: PickerKey[] = [];
    for (const key of decoded.keys) {
      if (key === '\x1b[200~') pasting = true;
      else if (key === '\x1b[201~') pasting = false;
      else if (!pasting || key === '\x03') keys.push(key);
      else if (key >= ' ' && (key < '\x7f' || key >= '\xa0')) {
        // Single-line fields: a pasted Return never submits or navigates.
        const last = keys.at(-1);
        if (typeof last === 'object') last.paste += key;
        else keys.push({ paste: key });
      }
    }
    // Inside a paste, even a slow split of the end marker must be lossless.
    if (pending && !pasting) {
      timer = setTimeout(() => {
        const loneEscape = pending === '\x1b';
        pending = '';
        if (loneEscape) deliver(['\x1b']);
      }, 50);
    }
    if (keys.length) deliver(keys);
  }
  return { push, dispose };
}

export function applyPickerKey(
  state: ProviderPickerState,
  chunk: PickerKey,
  matchCount: number,
): ProviderPickerState {
  if (typeof chunk !== 'string') {
    return { query: state.query + chunk.paste, selected: 0, status: 'typing' };
  }
  const safeCount = Number.isFinite(matchCount) ? Math.max(0, Math.floor(matchCount)) : 0;
  let selected = Number.isFinite(state.selected) ? Math.max(0, Math.floor(state.selected)) : 0;
  let query = state.query;
  const { keys, pending } = splitPickerKeys(chunk);
  if (pending === '\x1b') keys.push(pending);
  for (const ch of keys) {
    if (ch === '\r' || ch === '\n') {
      const submit = safeCount > 0;
      return { query, selected, status: submit ? 'submitted' : 'typing' };
    }
    if (ch === '\x03') return { ...state, status: 'cancelled' };
    if (ch === '\x1b[A' || ch === '\x1bOA' || ch === '\x1b[B' || ch === '\x1bOB') {
      const delta = ch.endsWith('A') ? -1 : 1;
      selected = Math.max(0, Math.min(safeCount - 1, selected + delta));
      continue;
    }
    if (ch === '\x15' || ch === '\x1b') query = '';
    else if (ch === '\x7f' || ch === '\b') query = dropLastGrapheme(query);
    else if (ch >= ' ' && (ch < '\x7f' || ch >= '\xa0')) query += ch;
    else continue;
    selected = 0;
  }
  return { query, selected, status: 'typing' };
}
