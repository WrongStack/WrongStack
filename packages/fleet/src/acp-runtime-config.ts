import { createHash } from 'node:crypto';
import {
  ACPSession,
  type AcpLiveCatalog,
  applyAcpRuntimeValues,
  canonicalAcpAgentId,
  readCachedAcpRegistry,
  readOnlyPermissionPolicy,
  resolveAcpAgentCommand,
} from '@wrongstack/acp';
import type { Config } from '@wrongstack/contracts/types';
import type {
  AcpRuntimeOptionsResult,
  AcpRuntimeValues,
} from '@wrongstack/contracts/types/acp-runtime';
import { acpRuntimeValuesError } from '@wrongstack/contracts/types/acp-runtime';
import { installedAcpAgents } from './acp-wrongstack-bridge.js';

const pending = new Map<string, Promise<AcpRuntimeOptionsResult>>();
let active = 0;
/** No prompt, MCP injection or file writes: just an authenticated private session and its selectors. */
export function inspectAcpRuntime(
  config: Config,
  projectRoot: string,
  agentId: string,
  values: AcpRuntimeValues = {},
  live: AcpLiveCatalog = readCachedAcpRegistry()?.byId ?? {},
  { skipUnavailable = false }: { skipUnavailable?: boolean } = {},
): Promise<AcpRuntimeOptionsResult> {
  const invalid = acpRuntimeValuesError(values);
  if (invalid) return Promise.reject(new Error(invalid));
  if (
    !installedAcpAgents(config.acp, undefined, live).includes(canonicalAcpAgentId(agentId)) ||
    config.disabledProviders?.includes('acp')
  )
    return Promise.reject(new Error('ACP agent is not enabled in the installed agent list'));
  const cmd = resolveAcpAgentCommand(agentId, config.acp?.agents, live);
  if (!cmd) return Promise.reject(new Error(`Unknown ACP agent: ${agentId}`));
  const desiredValues =
    Object.keys(values).length > 0
      ? { ...values }
      : { ...(config.modelRuntime?.acp?.[agentId] ?? {}) };
  const key = createHash('sha256')
    .update(JSON.stringify([agentId, projectRoot, cmd, desiredValues, skipUnavailable]))
    .digest('hex');
  const existing = pending.get(key);
  if (existing) return existing;
  if (active >= 2)
    return Promise.reject(new Error('Agent settings discovery is busy. Retry shortly.'));
  active++;
  const request = (async () => {
    let session: ACPSession | undefined;
    const deadline = setTimeout(() => {
      void session?.close({ graceMs: 0 });
    }, 90_000);
    try {
      session = await ACPSession.start({
        ...cmd,
        role: agentId,
        cwd: projectRoot,
        projectRoot,
        timeoutMs: 45_000,
        permissionPolicy: readOnlyPermissionPolicy,
      });
      await session.openSession();
      const unavailableValues: AcpRuntimeValues = {};
      const options = await applyAcpRuntimeValues(
        session,
        desiredValues,
        undefined,
        skipUnavailable
          ? (id, value) => {
              unavailableValues[id] = value;
            }
          : undefined,
      );
      const applied = Object.fromEntries(
        Object.entries(values).filter(([id]) => !Object.hasOwn(unavailableValues, id)),
      );
      const caps = session.getCapabilities();
      const commands = session
        .getAvailableCommands()
        .slice(0, 64)
        .map((c) => ({
          name: c.name.slice(0, 100),
          ...(c.description ? { description: c.description.slice(0, 300) } : {}),
          ...(c.input?.hint ? { inputHint: c.input.hint.slice(0, 300) } : {}),
        }));
      const modes = session
        .getAvailableModes()
        .slice(0, 32)
        .map((m) => ({
          id: m.id.slice(0, 100),
          name: m.name.slice(0, 200),
          ...(m.description ? { description: m.description.slice(0, 300) } : {}),
        }));
      const currentModeId = session.getCurrentModeId();
      const capabilities = {
        ...(caps.promptCapabilities?.image ? { image: true } : {}),
        ...(caps.promptCapabilities?.audio ? { audio: true } : {}),
        ...(caps.promptCapabilities?.embeddedContext ? { embeddedContext: true } : {}),
        ...(caps.loadSession ? { loadSession: true } : {}),
        ...(caps.sessionCapabilities?.resume ? { resume: true } : {}),
        ...(caps.sessionCapabilities?.fork ? { fork: true } : {}),
        ...(caps.sessionCapabilities?.list ? { list: true } : {}),
        ...(caps.sessionCapabilities?.additionalDirectories ? { additionalDirectories: true } : {}),
        ...(session.canSteer() ? { steering: true } : {}),
      };
      return {
        agentId,
        options,
        applied,
        ...(Object.keys(unavailableValues).length ? { unavailableValues } : {}),
        ...(commands.length > 0 ? { commands } : {}),
        ...(modes.length > 0 ? { modes } : {}),
        ...(currentModeId ? { currentModeId } : {}),
        ...(Object.keys(capabilities).length > 0 ? { capabilities } : {}),
      };
    } finally {
      clearTimeout(deadline);
      try {
        await session?.close({ graceMs: 1000 });
      } finally {
        active--;
        pending.delete(key);
      }
    }
  })();
  pending.set(key, request);
  return request;
}
