import type { ModelsDevModel, ResolvedProvider } from '@wrongstack/contracts/types';
import {
  color,
  expectDefined,
  setOutputLineGuard,
  setRawMode,
  writeOut,
} from '@wrongstack/core/utils';
import {
  cycleStartupEffort,
  EFFORT_KEEP,
  type StartupEffortChoice,
  startupEffortOptions,
} from './picker-effort.js';
import { applyPickerKey, type ProviderPickerState, pickerKeyDecoder } from './picker-key-state.js';
import {
  boxBottom,
  boxDivider,
  boxRow,
  boxTop,
  codexPickerPreamble,
  keyHints,
  padVisible,
  queryRow,
  theme,
} from './picker-ui.js';

export const LIVE_PICKER_MAX_VISIBLE = 15;

export function filterModels(query: string, models: ModelsDevModel[]): ModelsDevModel[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...models];
  return models.filter((m) => m.id.toLowerCase().includes(q) || m.name.toLowerCase().includes(q));
}

/** Effort strip state for the focused row; omitted → no strip line at all. */
export interface LiveModelEffortStrip {
  options: readonly StartupEffortChoice[];
  choice: StartupEffortChoice;
}

export interface LiveModelPick {
  model: ModelsDevModel;
  /** {@link EFFORT_KEEP} when the user left the configured effort alone. */
  effort: StartupEffortChoice;
}

function renderEffortStrip(strip: LiveModelEffortStrip): string {
  const label = color.dim('effort (←/→):');
  if (strip.options.length === 0) {
    return `${label} ${color.dim('not adjustable for this model')}`;
  }
  const levels = strip.options
    .map((option) =>
      option === strip.choice ? theme.accent(color.bold(`[${option}]`)) : color.dim(option),
    )
    .join(color.dim(' · '));
  return `${label} ${levels}`;
}

export function renderLiveModelList(
  query: string,
  filtered: ModelsDevModel[],
  selectedIdx: number,
  header: string,
  effort?: LiveModelEffortStrip,
): string {
  const ordered = [...filtered].sort((a, b) =>
    (b.release_date ?? '').localeCompare(a.release_date ?? ''),
  );
  // Reserve the frame, search, footer, optional effort strip and scroll hint.
  const rows = process.stdout.rows || Number.POSITIVE_INFINITY;
  // Compact frames omit the subtitle, separator rules and scroll count.
  const compact = rows < (effort ? 11 : 9);
  const overhead = compact ? (effort ? 5 : 4) : effort ? 10 : 8;
  const capacity = Math.max(1, Math.min(LIVE_PICKER_MAX_VISIBLE, rows - overhead));
  const offset = Math.max(0, selectedIdx - capacity + 1);
  const visible = ordered.slice(offset, offset + capacity);

  const lines: string[] = [];
  lines.push(boxTop('Select a model'));
  if (!compact) lines.push(boxRow(color.dim(header)));
  lines.push(queryRow('Select model:', query));
  if (!compact) lines.push(boxDivider());
  if (!visible.length) lines.push(boxRow('No matches · Esc to clear'));

  let flat = offset;
  for (const m of visible) {
    const selected = flat === selectedIdx;
    const marker = selected ? theme.cursor('▶') : ' ';
    const ctxRaw = m.limit?.context ? `${(m.limit.context / 1000).toFixed(0)}k` : '?';
    const ctx = theme.ctx(ctxRaw.padStart(6));
    const costRaw = m.cost?.input !== undefined ? `$${m.cost.input}/$${m.cost.output ?? '?'}` : '';
    const cost = costRaw ? theme.cost(costRaw) : '';
    const capTags: string[] = [];
    if (m.tool_call) capTags.push('tools');
    if (m.reasoning) capTags.push('reason');
    if (m.modalities?.input?.includes('image')) capTags.push('vision');
    const caps = capTags.map((c) => theme.caps(c)).join(color.dim(' '));
    const id = selected ? theme.accent(color.bold(m.id)) : m.id;
    lines.push(boxRow(`${marker} ${padVisible(id, 34)} ${ctx}  ${padVisible(cost, 12)} ${caps}`));
    flat++;
  }

  if (!compact && ordered.length > capacity) {
    const below = ordered.length - offset - visible.length;
    const hint = offset ? offset + ' ↑ · ' + below + ' ↓' : below + ' more — type to filter';
    lines.push(boxRow(color.dim('  ' + hint)));
  }
  if (!compact) lines.push(boxDivider());
  if (effort) {
    const short = effort.options.length
      ? `${theme.accent(`[${effort.choice}]`)} ${color.dim('←→ effort')}`
      : color.dim('Effort unavailable');
    lines.push(boxRow(renderEffortStrip(effort), short));
    if (!compact) lines.push(boxDivider());
  }
  lines.push(
    boxRow(
      keyHints([
        ['↑↓', 'move'],
        ...(effort && effort.options.length > 0
          ? ([['←→', 'effort']] as Array<[string, string]>)
          : []),
        ['Enter', 'select'],
        ['Esc', 'clear'],
        ['Ctrl+C', 'quit'],
      ]),
    ),
  );
  lines.push(boxBottom());
  return lines.join('\n');
}

const ARROW_RIGHT = '\x1b[C';
const ARROW_LEFT = '\x1b[D';

export async function runLiveModelPicker(
  provider: ResolvedProvider,
  defaultModel?: string,
): Promise<LiveModelPick | undefined> {
  const stdin = process.stdin;
  const out = process.stdout;
  if (!stdin.isTTY || !out.isTTY) return undefined;

  const header = `${provider.name} (${provider.id}) models:`;
  const byNewest = (a: ModelsDevModel, b: ModelsDevModel): number =>
    (b.release_date ?? '').localeCompare(a.release_date ?? '');
  const ranked = [...provider.models].sort(byNewest);
  const defaultIdx =
    defaultModel !== undefined ? ranked.findIndex((m) => m.id === defaultModel) : -1;

  setOutputLineGuard(null);
  let state: ProviderPickerState = {
    query: '',
    selected: Math.max(defaultIdx, 0),
    status: 'typing',
  };
  const order = (filtered: ModelsDevModel[]): ModelsDevModel[] => [...filtered].sort(byNewest);
  let ordered = order(filterModels(state.query, provider.models));
  const visibleCount = (): number => ordered.length;
  const clamp = (): void => {
    if (state.selected >= visibleCount()) state.selected = Math.max(0, visibleCount() - 1);
  };
  clamp();
  // The chosen effort belongs to ONE row: moving the focus (arrows or a filter
  // edit) resets it to `default`, so a level picked on a sibling never rides
  // along onto a model that cannot carry it — same rule as the `/model` strip.
  let effortChoice: StartupEffortChoice = EFFORT_KEEP;
  const effortStrip = (): LiveModelEffortStrip => ({
    options: startupEffortOptions(ordered[state.selected]),
    choice: effortChoice,
  });
  const preamble = codexPickerPreamble(provider);
  if (preamble) writeOut(preamble);
  let frame = renderLiveModelList(state.query, ordered, state.selected, header, effortStrip());
  writeOut(frame);

  return new Promise<LiveModelPick | undefined>((resolve) => {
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
      setRawMode(stdin, wasRaw);
      if (wasPaused) stdin.pause();
    };
    const repaint = (): void => {
      const ups = (frame.match(/\n/g) ?? []).length;
      writeOut(`\x1b[${ups}A\r\x1b[J`);
      frame = renderLiveModelList(state.query, ordered, state.selected, header, effortStrip());
      writeOut(frame);
    };
    const input = pickerKeyDecoder((keys) => {
      for (const key of keys) {
        if (key === ARROW_RIGHT || key === ARROW_LEFT || key === '\x1bOC' || key === '\x1bOD') {
          const { options } = effortStrip();
          if (options.length)
            effortChoice = cycleStartupEffort(options, effortChoice, key.endsWith('C') ? 1 : -1);
          continue;
        }
        const previous = state;
        state = applyPickerKey(state, key, visibleCount());
        // A whole round trip through another row can happen between repaints.
        if (previous.selected !== state.selected || previous.query !== state.query) {
          effortChoice = EFFORT_KEEP;
        }
        if (previous.query !== state.query) {
          ordered = order(filterModels(state.query, provider.models));
          clamp();
        }
        if (state.status === 'cancelled') {
          onClose();
          return;
        }
        if (state.status === 'submitted') {
          const pick = ordered[state.selected] ?? expectDefined(ordered[0]);
          const effort = startupEffortOptions(pick).length > 0 ? effortStrip().choice : EFFORT_KEEP;
          cleanup();
          writeOut('\n');
          resolve({ model: pick, effort });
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
