import { createHmac, randomBytes } from 'node:crypto';
import type { Config } from '@wrongstack/contracts/types/config';
import type { Tool } from '@wrongstack/contracts/types/tool';
import { createFallbackManageTools } from './fallback-manage-tools.js';
import {
  type Changes,
  changesFor,
  check,
  invalid,
  patchFor,
  readDomain,
  validateChanges,
} from './settings-patch.js';
import { changesSchema, closed, domainSchema, domains } from './settings-schema.js';

const describe = closed({ domain: domainSchema, query: { type: 'string', maxLength: 100 } });
const get = closed({ domain: domainSchema }, ['domain']);
const preview = closed({ changes: changesSchema }, ['changes']);
const apply = closed(
  { changes: changesSchema, revision: { type: 'string', pattern: '^[a-f0-9]{64}$' } },
  ['changes', 'revision'],
);
const readOnly = {
  category: 'config',
  icon: 'settings',
  permission: 'auto',
  mutating: false,
} as const;
const scope =
  'Brain, council, Chimera, auto-review, refiner, routing, fleet, context, SAGE, preferences and runtime';

// Stable across reordered JSON object keys; array order matters for model pools.
function canonical(_key: string, value: unknown): unknown {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)))
    : value;
}

/** Keep the standalone model/fallback factory compatible for existing consumers. */
export function createManagementTools(
  opts: Parameters<typeof createFallbackManageTools>[0] & { profileConfigPath: string },
): Tool[] {
  const key = randomBytes(32);
  // The host binds its profile writer at registration. Never route a later
  // profile's settings into the original profile after a live switch.
  const boundProfile = opts.getConfig().activeProfile;
  function plan(config: Config, changes: Changes) {
    if (config.activeProfile !== boundProfile) {
      invalid('revision', 'Profile changed; stale writer. Restart before previewing again.');
    }
    validateChanges(config, changes);
    const entries = changesFor(config, changes);
    patchFor(config, entries); // Check the shape of the target branches before persistence.
    const snapshot = Object.keys(changes)
      .map((domain) => [domain, readDomain(config, domain)])
      .sort();
    const revision = createHmac('sha256', key)
      .update(
        JSON.stringify(
          {
            profile: config.activeProfile,
            snapshot,
            changes,
            provider: config.provider,
            model: config.model,
            profiles: config.fallbackProfiles,
          },
          canonical,
        ),
      )
      .digest('hex');
    return { entries, revision };
  }
  const describeTool: Tool<{ domain?: string; query?: string }> = {
    ...readOnly,
    name: 'config_describe',
    inputSchema: describe,
    description: `Discover WrongStack settings: ${scope}. Omit domain to list or search, supply domain for its exact change schema.`,
    async execute(input, _ctx, options) {
      options?.signal.throwIfAborted();
      check(input, describe);
      const query = input.query?.trim().toLowerCase();
      const matches = Object.entries(domains).filter(
        ([name, domain]) =>
          (!input.domain || name === input.domain) &&
          (!query ||
            `${name} ${domain.description} ${JSON.stringify(domain.fields)}`
              .toLowerCase()
              .includes(query)),
      );
      return {
        domains: Object.fromEntries(
          matches.map(([name, domain]) => [
            name,
            {
              description: domain.description,
              ...(input.domain
                ? { schema: structuredClone(closed(domain.fields)) }
                : { fields: Object.keys(domain.fields) }),
            },
          ]),
        ),
      };
    },
  };
  const getTool: Tool<{ domain: string }> = {
    ...readOnly,
    name: 'config_get',
    inputSchema: get,
    description: `Read supported settings from the live config for one domain: ${scope}. Absent overrides are omitted.`,
    async execute(input, _ctx, options) {
      options?.signal.throwIfAborted();
      check(input, get);
      return { domain: input.domain, settings: readDomain(opts.getConfig(), input.domain) };
    },
  };
  const previewTool: Tool<{ changes: Changes }> = {
    ...readOnly,
    name: 'config_preview',
    inputSchema: preview,
    description: `Validate and preview one or more active-profile changes without writing: ${scope}. Returns a revision for config_apply.`,
    usageHint:
      'Example: {changes:{brain:{strategy:"round-robin"},chimera:{maxFiles:30}}}. Only listed settings are writable. Arrays replace, objects merge.',
    async execute(input, _ctx, options) {
      options?.signal.throwIfAborted();
      check(input, preview);
      const { entries, revision } = plan(opts.getConfig(), input.changes);
      return {
        revision,
        diff: entries.map(({ field, before, after }) => ({ field, before: before ?? null, after })),
      };
    },
  };
  const applyTool: Tool<{ changes: Changes; revision: string }> = {
    name: 'config_apply',
    inputSchema: apply,
    category: 'config',
    icon: 'settings',
    permission: 'confirm',
    riskTier: 'destructive',
    mutating: true,
    capabilities: ['config.mutate'],
    subjectKey: 'revision',
    writeTargets: () => [opts.profileConfigPath],
    description: `Apply the exact changes and revision from config_preview to the active profile: ${scope}. Requires confirmation.`,
    async execute(input, _ctx, options) {
      options?.signal.throwIfAborted();
      check(input, apply);
      const { changes, revision } = structuredClone(input);
      function verified() {
        const next = plan(opts.getConfig(), changes);
        if (next.revision !== revision)
          invalid('revision', 'Changed or stale preview. Run config_preview again.');
        return next.entries;
      }
      const entries = verified();
      await opts.updateConfig(
        (profile) => {
          // Recheck after waiting for the host's serialized profile writer.
          const latest = verified();
          const patch = patchFor(profile, latest, true);
          const live = opts.getConfig();
          const stored: Partial<Config> = profile;
          validateChanges(
            { ...live, ...stored, context: { ...live.context, ...stored.context } },
            changes,
          );
          options?.signal.throwIfAborted();
          Object.assign(profile, patch);
        },
        (current) => patchFor(current, entries),
      );
      return {
        status: 'ok',
        fields: entries.map(({ field }) => field),
        message:
          'Saved to the active profile. Restart for boot-time settings and existing Brain or plugin instances.',
      };
    },
  };
  return [...createFallbackManageTools(opts), describeTool, getTool, previewTool, applyTool];
}
