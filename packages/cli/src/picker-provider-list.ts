import type { ResolvedProvider } from '@wrongstack/contracts/types';
import { color, setOutputLineGuard, setRawMode, stripAnsi, writeOut } from '@wrongstack/core/utils';
import stringWidth from 'string-width';
import { LOCAL_LLM_PRESETS } from './auth-menu/local-presets.js';
import { applyPickerKey, type ProviderPickerState, pickerKeyDecoder } from './picker-key-state.js';
import { LIVE_PICKER_MAX_VISIBLE } from './picker-model-picker.js';
import {
  boxBottom,
  boxDivider,
  boxRow,
  boxTop,
  keyHints,
  padVisible,
  queryRow,
  theme,
} from './picker-ui.js';

/**
 * Filter providers by a free-text query: case-insensitive substring match
 * against the provider id OR display name. An empty/whitespace query returns
 * all providers (as a copy). Input order is preserved. Powers the live
 * type-to-filter provider picker.
 */
/**
 * Append synthetic entries for the built-in local-server presets
 * (OmniRoute / Ollama / vLLM / LM Studio) that aren't already present in
 * the merged list. These are keyless loopback gateways, so they pass the
 * `isKeylessLocalProvider` filter and become immediately selectable even
 * on a fresh install with no config and no catalog entry — mirroring the
 * `wstack auth local` shortcut. An entry is skipped when an id-match
 * already exists (catalog or saved config), so a user's customized
 * provider always wins over the preset default. Mutates and returns
 * `merged` for call-site convenience. Pure aside from the push.
 */
export function appendLocalPresetProviders(merged: ResolvedProvider[]): ResolvedProvider[] {
  const existing = new Set(merged.map((p) => p.id));
  for (const preset of LOCAL_LLM_PRESETS) {
    if (existing.has(preset.id)) continue;
    merged.push({
      id: preset.id,
      name: preset.label,
      family: 'openai-compatible',
      apiBase: preset.defaultBaseUrl,
      // No env vars → with a loopback apiBase this reads as a keyless
      // local gateway, so the picker offers it without a key.
      envVars: [],
      // No catalog models yet; OmniRoute/LM Studio/etc. auto-discover at
      // boot or the user picks `m` to set a list. An empty list still
      // lets the provider be chosen — pickModel surfaces the "no models
      // listed" hint and the user can type an id directly.
      models: [],
    });
  }
  return merged;
}

export function filterProviders(query: string, providers: ResolvedProvider[]): ResolvedProvider[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...providers];
  return providers.filter(
    (p) => p.id.toLowerCase().includes(q) || p.name.toLowerCase().includes(q),
  );
}

/** Preferred family display order; remaining families follow in insertion order. */
const PROVIDER_FAMILY_PREFERRED_ORDER = [
  'anthropic',
  'anthropic-oauth',
  'openai',
  'openai-codex',
  'github-copilot',
  'google',
  'google-antigravity',
  'kiro',
  'openai-compatible',
];

/**
 * Order providers for display: grouped by wire family in preferred order, then
 * alphabetical by id within each family. Pure. Shared by the live render and
 * the raw-stdin loop so the selection index and the rendered cursor always
 * refer to the same provider.
 */
function orderProvidersForDisplay(filtered: ResolvedProvider[]): ResolvedProvider[] {
  const families = new Map<string, ResolvedProvider[]>();
  for (const p of filtered) {
    const arr = families.get(p.family) ?? [];
    arr.push(p);
    families.set(p.family, arr);
  }
  const order = [
    ...PROVIDER_FAMILY_PREFERRED_ORDER.filter((f) => families.has(f)),
    ...[...families.keys()].filter((f) => !PROVIDER_FAMILY_PREFERRED_ORDER.includes(f)),
  ];
  const flat: ResolvedProvider[] = [];
  for (const fam of order) {
    const arr = (families.get(fam) ?? [])
      .slice()
      .sort((a, b) => a.id.toLowerCase().localeCompare(b.id.toLowerCase()));
    flat.push(...arr);
  }
  return flat;
}

/**
 * Render the live type-to-filter provider view as one string: the query line,
 * providers grouped by wire family (preferred order, alphabetical within each
 * family), the selected provider marked with ▶, and a key hint. Capped to
 * LIVE_PICKER_MAX_VISIBLE rows so a frame always fits the viewport (the raw
 * loop redraws by moving the cursor up and clearing). Pure.
 */
export function renderLiveProviderList(
  query: string,
  filtered: ResolvedProvider[],
  selectedIdx: number,
  savedSet?: Set<string>,
): string {
  const ordered = orderProvidersForDisplay(filtered);
  // Omit family headings when they would push the focused row offscreen.
  const rows = process.stdout.rows || Number.POSITIVE_INFINITY;
  const compact = rows < 9;
  const capacity = Math.max(1, Math.min(LIVE_PICKER_MAX_VISIBLE, rows - (compact ? 4 : 8)));
  const scrollOffset = Math.max(0, selectedIdx - capacity + 1);
  const visible = ordered.slice(scrollOffset, scrollOffset + capacity);
  const showFamilies = visible.length + new Set(visible.map((p) => p.family)).size + 8 <= rows;
  const lines: string[] = [];
  lines.push(boxTop('Select a provider'));
  lines.push(queryRow('Select provider:', query));
  if (!compact) lines.push(boxDivider());
  if (!visible.length) lines.push(boxRow('No matches · Esc to clear'));

  if (!compact && scrollOffset > 0) {
    lines.push(boxRow(color.dim(`  ${scrollOffset} more above ↑`)));
  }

  let flat = 0;
  let lastFamily = '';
  for (const p of visible) {
    if (showFamilies && p.family !== lastFamily) {
      // Family section label — dim, small-caps feel via a leading accent tick.
      lines.push(boxRow(`${theme.accent('·')} ${color.dim(p.family.toUpperCase())}`));
      lastFamily = p.family;
    }
    const selected = flat === selectedIdx - scrollOffset;
    const sel = selected ? theme.cursor('▶') : ' ';
    let marker: string;
    if (savedSet) {
      const mark = savedSet.has(p.id) ? color.cyan('◉') : color.dim('○');
      marker = `${sel} ${mark}`;
    } else {
      marker = `${sel}`;
    }
    const id = selected ? theme.accent(color.bold(p.id)) : p.id;
    const name = selected ? p.name : color.dim(p.name);
    lines.push(boxRow(`${marker} ${padVisible(id, 24)} ${name}`));
    flat++;
  }

  if (!compact && scrollOffset + capacity < ordered.length) {
    lines.push(boxRow(color.dim(`  ${ordered.length - scrollOffset - capacity} more below ↓`)));
  }

  if (!compact) lines.push(boxDivider());
  lines.push(
    boxRow(
      keyHints([
        ['↑↓', 'scroll'],
        ['Enter', 'select'],
        ['Esc', 'clear'],
        ['Ctrl+C', 'quit'],
      ]),
    ),
  );
  lines.push(boxBottom());
  return lines.join('\n');
}

/** Park on the painted caret, including when a long query is scrolled. */
function cursorToQuery(frame: string): void {
  const rows = frame.split('\n');
  const line = stripAnsi(rows[1] ?? '');
  const caret = line.lastIndexOf('▏');
  if (caret < 0) return;
  writeOut('\x1b[' + (rows.length - 2) + 'A\x1b[' + (stringWidth(line.slice(0, caret)) + 1) + 'G');
}

export async function runLiveProviderPicker(
  displayList: ResolvedProvider[],
  savedSet?: Set<string>,
): Promise<ResolvedProvider | undefined> {
  const stdin = process.stdin;
  const out = process.stdout;
  if (!stdin.isTTY || !out.isTTY) return undefined;

  setOutputLineGuard(null);
  let state: ProviderPickerState = { query: '', selected: 0, status: 'typing' };
  let ordered = orderProvidersForDisplay(filterProviders(state.query, displayList));
  const visibleCount = (): number => ordered.length;
  const clamp = (): void => {
    if (state.selected >= visibleCount()) state.selected = Math.max(0, visibleCount() - 1);
  };
  clamp();
  let frame = renderLiveProviderList(state.query, ordered, state.selected, savedSet);
  writeOut(frame);
  writeOut('\x1b7');
  cursorToQuery(frame);

  return new Promise<ResolvedProvider | undefined>((resolve) => {
    const wasRaw = stdin.isRaw;
    const wasPaused = stdin.isPaused();
    setRawMode(stdin, true);
    stdin.resume();
    stdin.setEncoding('utf8');

    const cleanup = (): void => {
      input.dispose();
      stdin.off('data', onData);
      stdin.off('close', onClose);
      stdin.off('end', onClose);
      writeOut('\x1b8');
      setRawMode(stdin, wasRaw);
      if (wasPaused) stdin.pause();
    };
    const repaint = (): void => {
      writeOut('\x1b8');
      const ups = (frame.match(/\n/g) ?? []).length;
      writeOut(`\x1b[${ups}A\r\x1b[J`);
      frame = renderLiveProviderList(state.query, ordered, state.selected, savedSet);
      writeOut(frame);
      writeOut('\x1b7');
      cursorToQuery(frame);
    };
    const input = pickerKeyDecoder((keys) => {
      for (const key of keys) {
        const previous = state.query;
        state = applyPickerKey(state, key, visibleCount());
        if (previous !== state.query) {
          ordered = orderProvidersForDisplay(filterProviders(state.query, displayList));
          clamp();
        }
        if (state.status === 'cancelled') {
          onClose();
          return;
        }
        if (state.status === 'submitted') {
          cleanup();
          writeOut('\n');
          resolve(ordered[state.selected]);
          return;
        }
      }
      repaint();
    });
    const onData = input.push;
    const onClose = () => {
      cleanup();
      writeOut('\n');
      resolve(undefined);
    };
    stdin.once('close', onClose);
    stdin.once('end', onClose);
    stdin.on('data', onData);
  });
}
