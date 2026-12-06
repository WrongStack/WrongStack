import type { AcpRuntimeOption, AcpRuntimeValues } from '@wrongstack/contracts/types/acp-runtime';
import { acpRuntimeValuesError } from '@wrongstack/contracts/types/acp-runtime';
import type { SessionId } from '../types/acp-v1.js';

/** The part of an ACP session that runtime values touch; ACPSession satisfies it. */
export interface AcpRuntimeSession {
  openSession(): Promise<{ sessionId: SessionId }>;
  getConfigOptions(): AcpRuntimeOption[];
  setConfigOption(sessionId: SessionId, configId: string, value: string): Promise<void>;
}

const record = (x: unknown): x is Record<string, unknown> =>
  !!x && typeof x === 'object' && !Array.isArray(x);
const safePrefix = (value: string, max: number): string => {
  let end = Math.min(value.length, max);
  const lastKept = value.charCodeAt(end - 1);
  if (lastKept >= 0xd800 && lastKept <= 0xdbff) end -= 1;
  return value.slice(0, end);
};
const applied = new WeakMap<
  AcpRuntimeSession,
  { original: AcpRuntimeValues; requested: AcpRuntimeValues; changedByModel: Set<string> }
>();
const ALLOWED_CATEGORIES = new Set([
  'model',
  'thought_level',
  'model_config',
  'reasoning',
  'reasoning_effort',
  'effort',
  'thinking',
]);

const ALLOWED_IDS = new Set([
  'provider',
  'model',
  'effort',
  'reasoning_effort',
  'thought_level',
  'thinking',
  'thinking_level',
  'reasoning',
]);

function isModelCategoryOrId(category: string | undefined, id: string): boolean {
  return category === 'model' || id === 'model';
}

/** Permission and automation modes are deliberately outside model configuration. */
export function acpRuntimeOptions(input: unknown): AcpRuntimeOption[] {
  return parseOptions(
    input,
    (raw, category) =>
      category !== 'mode' && (ALLOWED_CATEGORIES.has(String(category)) || ALLOWED_IDS.has(raw.id)),
  );
}

const ALLOWED_MODE_IDS = new Set([
  'mode',
  'session_mode',
  'collaboration_mode',
  'autonomy_level',
  'permission_mode',
  'approval_mode',
  'approval_policy',
  'sandbox_mode',
  'yolo',
]);

export function acpSessionModeOptions(input: unknown): AcpRuntimeOption[] {
  return parseOptions(
    input,
    (raw, category) =>
      raw.type === 'select' &&
      (category === 'mode' ||
        category === 'collaboration_mode' ||
        (category === undefined && ALLOWED_MODE_IDS.has(raw.id)) ||
        (category !== undefined &&
          ALLOWED_MODE_IDS.has(raw.id) &&
          !ALLOWED_CATEGORIES.has(category))),
  ).map((option) => ({
    ...option,
    category: option.id === 'collaboration_mode' ? 'collaboration_mode' : 'mode',
  }));
}

function parseChoiceEntry(value: unknown): { value: string; name: string } | null {
  if (typeof value === 'string' && value.length > 0 && value.length <= 2000) {
    return { value, name: value };
  }
  if (!record(value)) return null;
  const rawValue =
    typeof value.value === 'string'
      ? value.value
      : typeof value.id === 'string'
        ? value.id
        : undefined;
  if (!rawValue || rawValue.length > 2000) return null;
  const rawName =
    typeof value.name === 'string' && value.name.length > 0
      ? value.name
      : typeof value.label === 'string' && value.label.length > 0
        ? value.label
        : rawValue;
  if (rawName.length > 2000) return null;
  return { value: rawValue, name: rawName };
}

function parseOptions(
  input: unknown,
  include: (raw: { id: string; type: string }, category: string | undefined) => boolean,
): AcpRuntimeOption[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  return input.slice(0, 64).flatMap((raw): AcpRuntimeOption[] => {
    if (
      !record(raw) ||
      typeof raw.id !== 'string' ||
      !raw.id ||
      raw.id.length > 2000 ||
      seen.has(raw.id)
    )
      return [];
    // Tolerate non-compliant ACP clients that omit `type` when `options` or a boolean `currentValue` is present.
    const inferredType =
      raw.type === 'select' || raw.type === 'boolean'
        ? raw.type
        : raw.type === undefined && Array.isArray(raw.options)
          ? 'select'
          : raw.type === undefined && typeof raw.currentValue === 'boolean'
            ? 'boolean'
            : undefined;
    if (!inferredType) return [];
    const isBool = inferredType === 'boolean';
    if (!isBool && !Array.isArray(raw.options)) return [];
    const category = typeof raw.category === 'string' ? raw.category : undefined;
    if (!include({ id: raw.id, type: inferredType }, category)) return [];
    const options = isBool
      ? [
          { value: 'true', name: 'Enabled' },
          { value: 'false', name: 'Disabled' },
        ]
      : (raw.options as unknown[])
          .slice(0, 4096)
          .flatMap((group) =>
            record(group) && Array.isArray(group.options) ? group.options.slice(0, 4096) : [group],
          )
          .slice(0, 8192)
          .flatMap((value) => {
            const parsed = parseChoiceEntry(value);
            return parsed ? [parsed] : [];
          });
    if (!options.length) return [];
    const rawCurrent = raw.currentValue ?? raw.current ?? raw.value;
    const currentValue = isBool
      ? typeof rawCurrent === 'boolean'
        ? String(rawCurrent)
        : typeof rawCurrent === 'string' && (rawCurrent === 'true' || rawCurrent === 'false')
          ? rawCurrent
          : undefined
      : typeof rawCurrent === 'string' && rawCurrent.length > 0
        ? rawCurrent
        : rawCurrent === undefined || rawCurrent === null || rawCurrent === ''
          ? options[0]!.value
          : undefined;
    if (currentValue === undefined) return [];
    if (acpRuntimeValuesError({ [raw.id]: currentValue })) return [];
    seen.add(raw.id);
    const inferredCategory =
      category ??
      (raw.id === 'model' ? 'model' : raw.id === 'provider' ? undefined : 'thought_level');
    return [
      {
        id: raw.id,
        name: typeof raw.name === 'string' ? safePrefix(raw.name, 2000) : raw.id,
        ...(isBool ? { type: 'boolean' as const } : {}),
        category: inferredCategory,
        description:
          typeof raw.description === 'string' ? safePrefix(raw.description, 2000) : undefined,
        currentValue,
        options,
      },
    ];
  });
}

/**
 * Parse ACP's legacy `models` session block (`{ currentModelId, availableModels }`),
 * plus tolerant variants from non-compliant ACP servers (bare arrays, `models`/`available`
 * keys, `currentModel`/`modelId`/`current`, bare string items, `value`/`label` fields),
 * into a canonical `AcpRuntimeOption`.
 */
export function acpLegacyModelOption(input: unknown): AcpRuntimeOption | undefined {
  let currentModelId: string | undefined;
  let available: unknown[];
  if (Array.isArray(input)) {
    available = input;
  } else if (record(input)) {
    const rawCurrent =
      input['currentModelId'] ?? input['currentModel'] ?? input['modelId'] ?? input['current'];
    currentModelId =
      typeof rawCurrent === 'string' && rawCurrent.length > 0 ? rawCurrent : undefined;
    available = Array.isArray(input['availableModels'])
      ? input['availableModels']
      : Array.isArray(input['models'])
        ? input['models']
        : Array.isArray(input['available'])
          ? input['available']
          : [];
  } else {
    return undefined;
  }
  if (!available.length) return undefined;
  const options: { value: string; name: string }[] = [];
  const seen = new Set<string>();
  for (const item of available.slice(0, 4096)) {
    if (typeof item === 'string') {
      if (!item || item.length > 2000 || seen.has(item)) continue;
      seen.add(item);
      options.push({ value: item, name: safePrefix(item, 2000) });
      continue;
    }
    if (!record(item)) continue;
    const rawId = item['modelId'] ?? item['id'] ?? item['value'];
    if (typeof rawId !== 'string' || !rawId || rawId.length > 2000 || seen.has(rawId)) continue;
    seen.add(rawId);
    const rawName =
      typeof item['name'] === 'string' && item['name'].length > 0
        ? item['name']
        : typeof item['label'] === 'string' && item['label'].length > 0
          ? item['label']
          : rawId;
    options.push({ value: rawId, name: safePrefix(rawName, 2000) });
  }
  if (!options.length) return undefined;
  const currentValue = currentModelId ?? options[0]!.value;
  if (acpRuntimeValuesError({ model: currentValue })) return undefined;
  return {
    id: 'model',
    name: 'Model',
    category: 'model',
    currentValue,
    options,
  };
}

/**
 * Tolerantly parse legacy ACP session modes from `session/new` / `session/resume` / `session/load`.
 * Accepts standard `{ availableModes, currentModeId }` under `modes`/`initialMode` or top-level,
 * bare arrays of mode objects or strings, omitted `name` (falls back to `id`), and `currentMode`/`modeId`.
 */
export function acpLegacyModes(response: Record<string, unknown>): {
  availableModes: Array<{ id: string; name: string; description?: string }>;
  currentModeId: string | null;
} {
  const modeState = response['modes'] ?? response['initialMode'];
  let rawList: unknown[] | undefined;
  let rawCurrent: unknown;

  if (Array.isArray(modeState)) {
    rawList = modeState;
    rawCurrent = response['currentModeId'] ?? response['currentMode'] ?? response['modeId'];
  } else if (record(modeState)) {
    rawList = Array.isArray(modeState['availableModes'])
      ? modeState['availableModes']
      : Array.isArray(modeState['modes'])
        ? modeState['modes']
        : Array.isArray(modeState['options'])
          ? modeState['options']
          : undefined;
    rawCurrent =
      modeState['currentModeId'] ??
      modeState['currentMode'] ??
      modeState['modeId'] ??
      modeState['current'];
  } else if (Array.isArray(response['availableModes'])) {
    rawList = response['availableModes'];
    rawCurrent = response['currentModeId'] ?? response['currentMode'] ?? response['modeId'];
  }

  const availableModes: Array<{ id: string; name: string; description?: string }> = [];
  const seen = new Set<string>();
  for (const entry of (rawList ?? []).slice(0, 128)) {
    if (typeof entry === 'string') {
      if (!entry || entry.length > 2000 || seen.has(entry)) continue;
      seen.add(entry);
      availableModes.push({ id: entry, name: entry });
      continue;
    }
    if (!record(entry)) continue;
    const rawId = entry['id'] ?? entry['value'];
    if (typeof rawId !== 'string' || !rawId || rawId.length > 2000 || seen.has(rawId)) continue;
    seen.add(rawId);
    const rawName =
      typeof entry['name'] === 'string' && entry['name'].length > 0
        ? entry['name']
        : typeof entry['label'] === 'string' && entry['label'].length > 0
          ? entry['label']
          : rawId;
    const description =
      typeof entry['description'] === 'string' && entry['description'].length > 0
        ? safePrefix(entry['description'], 2000)
        : undefined;
    availableModes.push({
      id: rawId,
      name: safePrefix(rawName, 2000),
      ...(description ? { description } : {}),
    });
  }

  const currentModeId = typeof rawCurrent === 'string' && rawCurrent.length > 0 ? rawCurrent : null;
  return { availableModes, currentModeId };
}

/**
 * Apply dependencies first, then read the agent's revised options.
 * Discovery may report and skip saved selections that disappeared from the catalog.
 */
export async function applyAcpRuntimeValues(
  session: AcpRuntimeSession,
  values: AcpRuntimeValues,
  onUnavailableRestore?: (id: string, value: string) => void,
  onUnavailableSelection?: (id: string, value: string) => void,
): Promise<AcpRuntimeOption[]> {
  const invalid = acpRuntimeValuesError(values);
  if (invalid) throw new Error(invalid);
  const { sessionId } = await session.openSession();
  const state = applied.get(session) ?? {
    original: Object.fromEntries(session.getConfigOptions().map((x) => [x.id, x.currentValue])),
    requested: {},
    changedByModel: new Set<string>(),
  };
  // Retain the baseline even when a later dependent option is rejected.
  applied.set(session, state);
  const rank = (id: string) =>
    id === 'provider'
      ? 0
      : isModelCategoryOrId(session.getConfigOptions().find((x) => x.id === id)?.category, id)
        ? 1
        : 2;
  const replacingModel = Object.keys(values).some(
    (id) => rank(id) < 2 && state.requested[id] !== values[id],
  );
  const restoringModel = Object.keys(state.requested).some(
    (id) => rank(id) < 2 && !(id in values) && Object.hasOwn(state.original, id),
  );
  const restoreIds = Object.keys(state.original).filter(
    (id) =>
      !(id in values) &&
      (Object.hasOwn(state.requested, id) || (restoringModel && state.changedByModel.has(id))) &&
      !(replacingModel && rank(id) === 2),
  );
  const effective = {
    ...Object.fromEntries(restoreIds.map((id) => [id, state.original[id]!])),
    ...values,
  };
  const requested = { ...values };
  for (const [id, value] of Object.entries(effective).sort(([a], [b]) => rank(a) - rank(b))) {
    const before = session.getConfigOptions();
    const option = before.find((x) => x.id === id);
    const offered = option?.options.some((x) => x.value === value);
    if (!offered && Object.hasOwn(values, id) && onUnavailableSelection) {
      onUnavailableSelection(id, value);
      delete requested[id];
      continue;
    }
    if (!offered && !Object.hasOwn(values, id)) {
      if (option?.currentValue === value) continue;
      if (onUnavailableRestore) {
        onUnavailableRestore(id, value);
        continue;
      }
      if (!Object.hasOwn(state.requested, id)) continue;
    }
    if (!option) throw new Error(`ACP agent does not advertise a model setting named "${id}"`);
    if (!offered)
      throw new Error(`ACP setting "${id}" does not offer "${value}" for the selected model`);
    if (option.currentValue === value) continue;
    await session.setConfigOption(sessionId, id, value);
    state.requested[id] = value;
    const after = session.getConfigOptions();
    if (id === 'provider' || isModelCategoryOrId(option.category, id)) {
      const afterValues = new Map(after.map((item) => [item.id, item.currentValue]));
      // Switching a model can reset its effort or other dependent settings without a separate write.
      for (const item of before) {
        if (
          item.id !== 'provider' &&
          !isModelCategoryOrId(item.category, item.id) &&
          Object.hasOwn(state.original, item.id) &&
          item.currentValue !== afterValues.get(item.id)
        ) {
          state.changedByModel.add(item.id);
        }
      }
    }
    if (after.find((x) => x.id === id)?.currentValue !== value)
      throw new Error(`ACP agent did not confirm "${id}" = "${value}"`);
  }
  state.requested = requested;
  if (!Object.keys(values).some((id) => rank(id) < 2)) state.changedByModel.clear();
  applied.set(session, state);
  return session.getConfigOptions();
}
