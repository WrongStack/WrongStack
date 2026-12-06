/**
 * The ACP leader as a pickable provider for the WebUI: `acp`, with one
 * "model" per ACP agent installed here. It has no saved record and no
 * models.dev entry, so the WebUI pickers only offer it through this list.
 */
import {
  type AcpAuthStatus,
  canonicalAcpAgentId,
  detectAcpAgentAuth,
  findAgentDescriptor,
  readCachedAcpRegistry,
} from '@wrongstack/acp';
import type { Config, Provider, ProviderConfig } from '@wrongstack/contracts/types';
import { acpAgentName } from '@wrongstack/contracts/types/agent-identity';
import type { ProviderRegistry } from '@wrongstack/core/registry';
import { installedAcpAgents, peekCachedAcpRuntime } from '@wrongstack/fleet';
import { ACP_LEADER_PROVIDER_ID, isHostBuiltLeader } from './acp-leader-host.js';

export interface PickableHostProvider {
  id: string;
  type: string;
  refreshQuota?: () => Promise<boolean>;
  models: Array<{
    id: string;
    name: string;
    description: string;
    contextWindow?: number;
    reasoningEffortLevels?: string[];
    effortSupported?: boolean;
    authStatus?: AcpAuthStatus;
    loginCommand?: string;
  }>;
}

function cachedAgentSummary(
  config: Config | undefined,
  projectRoot: string,
  agentId: string,
  liveById: NonNullable<ReturnType<typeof readCachedAcpRegistry>>['byId'],
): string | undefined {
  if (!config) return undefined;
  const cached = peekCachedAcpRuntime(config, projectRoot, agentId, liveById);
  if (!cached) return undefined;
  const parts: string[] = [];
  const labelFor = (opt: (typeof cached.options)[number]) =>
    opt.options.find((o) => o.value === opt.currentValue)?.name ?? opt.currentValue;
  const modelOpt = cached.options.find((o) => o.category === 'model' || o.id === 'model');
  if (modelOpt?.currentValue) parts.push(labelFor(modelOpt));
  const effortOpt = cached.options.find(
    (o) =>
      o.category === 'thought_level' ||
      o.id === 'thought_level' ||
      o.id === 'reasoning_effort' ||
      o.id === 'effort',
  );
  if (effortOpt?.currentValue) parts.push(labelFor(effortOpt));
  if (cached.currentModeId && cached.currentModeId.toLowerCase() !== 'default') {
    const modeLabel =
      cached.modes?.find((m) => m.id === cached.currentModeId)?.name ?? cached.currentModeId;
    if (modeLabel) parts.push(modeLabel);
  }
  if (modelOpt && modelOpt.options.length > 1) {
    parts.push(`${modelOpt.options.length} models`);
  }
  return parts.length > 0 ? parts.join(' · ') : undefined;
}

const AUTH_RANK: Readonly<Record<AcpAuthStatus, number>> = {
  authenticated: 0,
  unknown: 1,
  unauthenticated: 2,
};

/** The `acp` entry, or none when no ACP agent is installed. */
export function acpLeaderPickable(
  config: Config | undefined,
  projectRoot = process.cwd(),
): PickableHostProvider[] {
  const live = readCachedAcpRegistry();
  const liveById = live?.byId ?? {};
  const agents = installedAcpAgents(config?.acp, undefined, liveById);
  if (agents.length === 0) return [];
  const models = agents
    .map((id) => {
      const descriptor =
        findAgentDescriptor(id) ??
        live?.agents.find((agent) => canonicalAcpAgentId(agent.id) === id);
      const summary = cachedAgentSummary(config, projectRoot, id, liveById);
      const auth = detectAcpAgentAuth(id);
      const loginCommand = descriptor?.loginCommand;
      const fallbackDesc =
        auth.status === 'unauthenticated'
          ? loginCommand
            ? `Needs login · run: ${loginCommand}`
            : 'Installed · sign in required'
          : auth.status === 'authenticated'
            ? 'Logged in · session leader or subagent'
            : 'Installed coding agent · session leader or subagent';
      return {
        id,
        name: descriptor?.displayName ?? acpAgentName(id),
        description: summary ?? fallbackDesc,
        authStatus: auth.status,
        ...(loginCommand ? { loginCommand } : {}),
        ...(descriptor?.contextWindow ? { contextWindow: descriptor.contextWindow } : {}),
      };
    })
    .sort(
      (a, b) => AUTH_RANK[a.authStatus] - AUTH_RANK[b.authStatus] || a.name.localeCompare(b.name),
    );
  return [
    {
      id: ACP_LEADER_PROVIDER_ID,
      type: ACP_LEADER_PROVIDER_ID,
      models,
    },
  ];
}

/**
 * Build a host-registered leader (the ACP leader, WrongForge) from the host's
 * provider registry, where its factory is registered; undefined for every
 * other provider, which the WebUI builds as before.
 */
export function buildAcpLeaderProvider(
  registry: Pick<ProviderRegistry, 'has' | 'create'> | undefined,
  providerId: string,
  config: ProviderConfig,
): Provider | undefined {
  const type = config.type ?? providerId;
  if (!isHostBuiltLeader(type) || !registry?.has(type)) return undefined;
  return registry.create({ ...config, type: providerId }, type);
}
