import type {
  AcpNativeModeSelector,
  AcpRuntimeOption,
} from '@wrongstack/contracts/types/acp-runtime';

const DANGER_MODES = new Set([
  'yolo',
  'bypass',
  'bypasspermissions',
  'bypass-permissions',
  'bypass_permissions',
  'full-access',
  'full_access',
  'agent-full-access',
  'autopilot',
  'dangerously-skip-permissions',
  'dont-ask',
  'dontask',
  'auto-high',
]);

const CAUTION_MODES = new Set([
  'acceptedits',
  'accept-edits',
  'auto-edit',
  'auto_edit',
  'autoedit',
  'auto-accept',
  'auto_accept',
  'autoaccept',
  'auto-low',
  'auto-medium',
  'smart_approve',
]);

function acpModeRisk(
  agentId: string,
  modeValue: string | undefined,
): 'danger' | 'caution' | undefined {
  if (!modeValue) return undefined;
  const key = modeValue.trim().toLowerCase();
  if (DANGER_MODES.has(key)) return 'danger';
  if (CAUTION_MODES.has(key)) return 'caution';
  if (key === 'auto') {
    const id = agentId.trim().toLowerCase();
    if (id === 'kimi' || id === 'kimi-code' || id === 'goose') return 'danger';
    if (
      id === 'claude-code' ||
      id === 'claude-acp' ||
      id === 'antigravity-acp' ||
      id === 'qwen-code'
    )
      return 'caution';
  }
  return undefined;
}

export interface AcpPickerSnapshot {
  options: AcpRuntimeOption[];
  modes: AcpNativeModeSelector[];
}

export interface AcpPickerHost {
  /** Read options + modes (uses live session + disk/memory cache when !bypassCache). */
  load: (agentId: string, bypassCache?: boolean) => Promise<AcpPickerSnapshot>;
  /** Apply one runtime option (model, effort, thought_level, etc.) and return refreshed options. */
  setOption: (agentId: string, optionId: string, value: string) => Promise<AcpRuntimeOption[]>;
  /** Apply one native mode selector (mode / YOLO / collaboration_mode) and return refreshed modes. */
  setMode: (agentId: string, optionId: string, value: string) => Promise<AcpNativeModeSelector[]>;
  /** Reset session overrides to agent defaults and return refreshed options. */
  reset: (agentId: string) => Promise<AcpRuntimeOption[]>;
}

export interface AcpPickerChoice {
  value: string;
  name: string;
  selectable: boolean;
  risk?: 'danger' | 'caution' | undefined;
}

export interface AcpPickerRow {
  kind: 'option' | 'mode';
  id: string;
  name: string;
  description?: string | undefined;
  currentValue: string;
  currentLabel: string;
  currentRisk?: 'danger' | 'caution' | undefined;
  choices: AcpPickerChoice[];
}

export interface AcpPickerState {
  open: boolean;
  agentId: string;
  view: 'rows' | 'choices';
  loading: boolean;
  saving: boolean;
  options: AcpRuntimeOption[];
  modes: AcpNativeModeSelector[];
  rowSelected: number;
  choiceSelected: number;
  searchQuery: string;
  hint?: string | undefined;
}

export const INITIAL_ACP_PICKER_STATE: AcpPickerState = {
  open: false,
  agentId: '',
  view: 'rows',
  loading: false,
  saving: false,
  options: [],
  modes: [],
  rowSelected: 0,
  choiceSelected: 0,
  searchQuery: '',
};

/** Order runtime options: model first, effort second, extra config options next, then native modes. */
export function buildAcpPickerRows(
  agentId: string,
  options: readonly AcpRuntimeOption[],
  modes: readonly AcpNativeModeSelector[],
): AcpPickerRow[] {
  const rank = (o: AcpRuntimeOption) =>
    o.category === 'model' || o.id === 'model'
      ? 0
      : o.category === 'thought_level' ||
          o.id === 'effort' ||
          o.id === 'thought_level' ||
          o.id === 'reasoning_effort'
        ? 1
        : 2;
  const sortedOptions = [...options].sort((a, b) => rank(a) - rank(b));

  const optionRows: AcpPickerRow[] = sortedOptions.map((opt) => {
    const label = opt.options.find((c) => c.value === opt.currentValue)?.name ?? opt.currentValue;
    return {
      kind: 'option',
      id: opt.id,
      name: opt.name,
      ...(opt.description ? { description: opt.description } : {}),
      currentValue: opt.currentValue,
      currentLabel: label,
      choices: opt.options.map((c) => ({ value: c.value, name: c.name, selectable: true })),
    };
  });

  const modeRows: AcpPickerRow[] = modes.map((mode) => {
    const selectable = new Set(mode.selectableValues);
    const label =
      mode.options.find((c) => c.value === mode.currentValue)?.name ?? mode.currentValue;
    const currentRisk = acpModeRisk(agentId, mode.currentValue);
    return {
      kind: 'mode',
      id: mode.id,
      name: mode.name,
      ...(mode.description ? { description: mode.description } : {}),
      currentValue: mode.currentValue,
      currentLabel: label,
      ...(currentRisk ? { currentRisk } : {}),
      choices: mode.options.map((c) => {
        const risk = acpModeRisk(agentId, c.value);
        return {
          value: c.value,
          name: c.name,
          selectable: selectable.has(c.value),
          ...(risk ? { risk } : {}),
        };
      }),
    };
  });

  return [...optionRows, ...modeRows];
}

export function filterAcpChoices(
  choices: readonly AcpPickerChoice[],
  query: string,
): AcpPickerChoice[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...choices];
  return choices.filter(
    (c) => c.name.toLowerCase().includes(q) || c.value.toLowerCase().includes(q),
  );
}

/** Adjacent selectable value for inline `←/→` cycling on small selectors. */
export function adjacentAcpChoice(row: AcpPickerRow, delta: -1 | 1): AcpPickerChoice | undefined {
  const selectable = row.choices.filter((c) => c.selectable);
  if (selectable.length < 2 || selectable.length > 8) return undefined;
  const idx = selectable.findIndex((c) => c.value === row.currentValue);
  const nextIdx = idx < 0 ? 0 : (idx + delta + selectable.length) % selectable.length;
  return selectable[nextIdx];
}
