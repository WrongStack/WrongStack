import { isDeepStrictEqual } from 'node:util';
import type { Config } from '@wrongstack/contracts/types/config';
import { ToolValidationError } from '@wrongstack/contracts/types/errors';
import type { JSONSchema } from '@wrongstack/contracts/types/tool';
import { normalizeModelRef, parseModelRef } from '@wrongstack/core/agent';
import { mergeBrainConfigPatch } from '@wrongstack/core/execution';
import { validateAgainstSchema } from '@wrongstack/core/utils';
import { isFavoriteRef } from './fallback-manage-helpers.js';
import { domains } from './settings-schema.js';

type Fields = Record<string, unknown>;
export type Changes = Record<string, Fields>;

export function invalid(field: string, message: string): never {
  throw new ToolValidationError({ field, message: `${field}: ${message}` });
}

export function check(input: unknown, schema: JSONSchema): void {
  const result = validateAgainstSchema(input, schema);
  const first = result.errors[0];
  if (first) invalid(first.path || 'input', first.message);
}

function record(value: unknown): value is Fields {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function at(root: unknown, path: string[]): unknown {
  let value = root;
  for (const key of path) {
    if (!record(value) || !Object.hasOwn(value, key)) return undefined;
    value = value[key];
  }
  return value;
}

// Project only named leaves, never whole extension/config objects. Arrays and
// model/voter objects with undeclared fields must not leak via read or diff.
function project(value: unknown, fields: Record<string, JSONSchema>): Fields {
  const result: Fields = {};
  for (const [key, schema] of Object.entries(fields)) {
    const child = at(value, [key]);
    if (child === undefined) continue;
    if (schema.properties) result[key] = project(child, schema.properties);
    else
      result[key] = validateAgainstSchema(child, schema).ok ? structuredClone(child) : '[invalid]';
  }
  return result;
}

export function readDomain(config: Config, name: string): Fields {
  const domain = domains[name];
  if (!domain || !Object.hasOwn(domains, name)) invalid('domain', 'Unknown settings domain');
  return project(at(config, domain.prefix), domain.fields);
}

interface Change {
  field: string;
  path: string[];
  before: unknown;
  after: unknown;
}

export function changesFor(config: Config, changes: Changes): Change[] {
  const entries: Change[] = [];
  function collect(
    patch: Fields,
    fields: Record<string, JSONSchema>,
    path: string[],
    label: string,
  ) {
    if (!Object.keys(patch).length) invalid(label, 'Provide at least one setting');
    for (const [key, after] of Object.entries(patch)) {
      const schema = fields[key];
      const field = `${label}.${key}`;
      if (!schema || !Object.hasOwn(fields, key)) invalid(field, 'Unknown setting');
      const storage = [...path, key];
      if (schema.properties && record(after)) {
        collect(after, schema.properties, storage, field);
      } else {
        const before = at(config, storage);
        if (before !== undefined && !validateAgainstSchema(before, schema).ok) {
          invalid(field, 'Existing setting is malformed or contains unsupported fields');
        }
        entries.push({ field, path: storage, before, after });
      }
    }
  }
  for (const [name, patch] of Object.entries(changes)) {
    const domain = domains[name];
    if (!domain || !Object.hasOwn(domains, name)) invalid(name, 'Unknown domain');
    collect(patch, domain.fields, domain.prefix, name);
  }
  if (!entries.length) invalid('changes', 'Provide at least one setting');
  return entries.sort((a, b) => a.field.localeCompare(b.field));
}

/** Copy only changed branches. Do not copy defaults or environment values from
 * the effective config into the persisted profile, even for nested updates. */
export function patchFor(root: object, entries: Change[], checkCurrent = false): Fields {
  const patch: Fields = {};
  for (const { field, path, before, after } of entries) {
    const current = at(root, path);
    if (checkCurrent && current !== undefined && !isDeepStrictEqual(current, before)) {
      invalid(field, 'Profile differs from preview. Reload before retrying.');
    }
    let dest = patch;
    for (const [index, key] of path.entries()) {
      if (index === path.length - 1) {
        if (after === null) delete dest[key];
        else dest[key] = structuredClone(after);
        break;
      }
      const child: unknown = dest[key] ?? at(root, path.slice(0, index + 1));
      if (child !== undefined && !record(child)) invalid(field, 'Malformed settings section');
      const copy = { ...child };
      dest[key] = copy;
      dest = copy;
    }
  }
  return patch;
}

export function validateChanges(config: Config, changes: Changes): void {
  if (changes.brain) {
    try {
      // Validate via the same strict patch path as the Brain runtime. Persist
      // only requested leaves, not its expanded normalized configuration.
      mergeBrainConfigPatch(config.brain ?? {}, changes.brain);
    } catch (error) {
      invalid('brain', error instanceof Error ? error.message : 'Invalid Brain settings');
    }
  }
  if (changes.context) {
    const { warnThreshold, softThreshold, hardThreshold } = {
      ...config.context,
      ...changes.context,
    };
    if (!(warnThreshold < softThreshold && softThreshold < hardThreshold)) {
      invalid('context', 'Thresholds must satisfy warn < soft < hard');
    }
  }
  const disabled = new Set(
    (config.disabledModels ?? []).map((ref) =>
      normalizeModelRef(ref, config.provider).toLowerCase(),
    ),
  );
  function checkModel(field: string, entry: unknown) {
    const parsed = typeof entry === 'string' ? parseModelRef(entry) : record(entry) ? entry : {};
    const provider = parsed.provider ?? config.provider;
    const model = parsed.model;
    if (typeof provider !== 'string' || typeof model !== 'string' || !model.trim())
      invalid(field, 'Invalid model reference');
    const ref = `${provider}/${model}`;
    if (
      (config.disabledProviders ?? []).some((id) => id.toLowerCase() === provider.toLowerCase()) ||
      disabled.has(ref.toLowerCase())
    )
      invalid(field, 'Model or provider is disabled');
    if (!isFavoriteRef(ref, config)) invalid(field, 'Use a favorite model; see favorite_manage');
    if (
      provider !== config.provider &&
      !Object.hasOwn(config.providers ?? {}, provider) &&
      !config.favoriteModels?.length
    )
      invalid(field, 'Unknown provider');
  }
  for (const [domain, patch] of Object.entries(changes)) {
    if (domain === 'brain') {
      const council = record(patch.council) ? patch.council : {};
      for (const list of [patch.models, council.voters]) {
        if (Array.isArray(list)) for (const entry of list) checkModel(domain, entry);
      }
      if (council.judge) checkModel(domain, council.judge);
    }
    if (!['chimera', 'autoReview', 'refiner'].includes(domain)) continue;
    const profile = patch.fallbackProfile ?? patch.refinerFallbackProfile;
    if (typeof profile === 'string') {
      const chain = at(config.fallbackProfiles, [profile]);
      if (!Array.isArray(chain) || !chain.length)
        invalid(domain, 'Unknown or empty fallback profile');
      for (const ref of chain) checkModel(domain, ref);
    }
    if (Array.isArray(patch.fallbackModels))
      for (const ref of patch.fallbackModels) checkModel(domain, ref);
    const modelKey = domain === 'refiner' ? 'refinerModel' : 'model';
    const providerKey = domain === 'refiner' ? 'refinerProvider' : 'provider';
    if (patch[modelKey] || patch[providerKey]) {
      const next = { ...readDomain(config, domain), ...patch };
      checkModel(domain, {
        model: next[modelKey] ?? config.model,
        provider: next[providerKey] ?? config.provider,
      });
    }
  }
}
