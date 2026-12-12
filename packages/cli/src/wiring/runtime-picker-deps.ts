/**
 * Builds the picker-facing runtime boundary used by CLI surfaces.
 *
 * Picker state is intentionally assembled outside `cli-main.ts`: the entry
 * point owns phase ordering, while this module owns MCP/tool/Brain projection
 * and mutations.
 */

import type { Config, ConfigStore } from '@wrongstack/contracts/types';
import { allServers } from '@wrongstack/core/infrastructure';
import type { ToolRegistry } from '@wrongstack/core/registry';
import { readJsonObjectFile } from '@wrongstack/core/utils';
import type { MCPRegistry } from '@wrongstack/mcp';
import type {
  McpPickerItem,
  PickerDeps,
  PluginPickerItem,
  ToolPickerItem,
} from '../execute-deps.js';
import { patchConfig } from '../utils.js';

interface RuntimePickerDepsInput {
  getConfig: () => Config;
  setConfig: (config: Config) => void;
  profileConfigPath: string;
  mcpRegistry: MCPRegistry;
  toolRegistry: ToolRegistry;
  configStore: Pick<ConfigStore, 'update'>;
  getPluginItems: () => PluginPickerItem[];
  togglePlugin: NonNullable<PickerDeps['onPluginToggle']>;
  getToolItems: () => ToolPickerItem[];
  brain: PickerDeps['brain'];
  brainSettings: PickerDeps['brainSettings'];
  brainRuntime: PickerDeps['brainRuntime'];
  getBrainLog: NonNullable<PickerDeps['getBrainLog']>;
}

export function createRuntimePickerDeps(input: RuntimePickerDepsInput): PickerDeps {
  const syncMcpConfig = async () => {
    const saved = await readJsonObjectFile(input.profileConfigPath);
    if (
      saved.mcpServers &&
      typeof saved.mcpServers === 'object' &&
      !Array.isArray(saved.mcpServers)
    ) {
      input.setConfig(
        patchConfig(input.getConfig(), {
          mcpServers: saved.mcpServers as NonNullable<Config['mcpServers']>,
        }),
      );
    }
  };
  // Use the same projection on open and after every action. Live slots have
  // no editable launch details in the profile, but survive stop for restart.
  const getMcpServers = (): McpPickerItem[] => {
    const servers = input.getConfig().mcpServers ?? {};
    const liveMap = new Map(input.mcpRegistry.list().map((server) => [server.name, server]));
    const items: McpPickerItem[] = Object.entries(servers).map(([name, config]) => {
      const live = liveMap.get(name);
      liveMap.delete(name);
      return {
        name,
        enabled: config.enabled !== false,
        status: live?.state ?? 'stopped',
        transport: config.transport ?? 'stdio',
        description: config.description,
        toolCount: live?.toolCount ?? 0,
        lazy: config.lazy,
        command: config.command,
        url: config.url,
        args: config.args,
      };
    });
    for (const { name, state, toolCount } of liveMap.values()) {
      items.push({
        name,
        sessionOnly: true,
        enabled: state !== 'disconnected' && state !== 'idle',
        status: state,
        transport: '',
        toolCount,
      });
    }
    return items;
  };

  return {
    getPluginItems: input.getPluginItems,
    onPluginToggle: input.togglePlugin,
    getMcpServers,
    onMcpToggle: async (name) => {
      const selected = getMcpServers().find((item) => item.name === name);
      if (selected?.sessionOnly) {
        try {
          if (selected.enabled) await input.mcpRegistry.stop(name);
          else await input.mcpRegistry.restart(name);
          return {
            items: getMcpServers(),
            message: (selected.enabled ? 'Stopped ' : 'Started ') + name,
          };
        } catch (error) {
          return {
            items: getMcpServers(),
            error: error instanceof Error ? error.message : String(error),
          };
        }
      }
      const { enableMcp, disableMcp } = await import('@wrongstack/mcp');
      const deps = {
        configPath: input.profileConfigPath,
        registry: input.mcpRegistry,
        presets: allServers(),
      };
      const servers = input.getConfig().mcpServers ?? {};
      const configured = Object.hasOwn(servers, name) ? servers[name] : undefined;
      const isCurrentlyEnabled = configured && configured.enabled !== false;
      const result = isCurrentlyEnabled
        ? await disableMcp(name, deps)
        : await enableMcp(name, deps);
      if (configured && result.ok) {
        input.setConfig(
          patchConfig(input.getConfig(), {
            mcpServers: {
              ...input.getConfig().mcpServers,
              [name]: { ...configured, enabled: !isCurrentlyEnabled },
            },
          }),
        );
      }
      await syncMcpConfig();
      return {
        items: getMcpServers(),
        message: result.ok
          ? result.server
            ? `${result.server.status === 'connected' ? '●' : '○'} ${name}`
            : result.message
          : undefined,
        error: result.ok ? result.registryError : result.message,
      };
    },
    onMcpRestart: async (name) => {
      try {
        await input.mcpRegistry.restart(name);
      } catch (error) {
        return {
          items: getMcpServers(),
          message: undefined,
          error: error instanceof Error ? error.message : String(error),
        };
      }
      return {
        items: getMcpServers(),
        message: `Restarted "${name}".`,
        error: undefined,
      };
    },
    onMcpManage: async (action, server) => {
      if (getMcpServers().some((item) => item.name === server.name && item.sessionOnly)) {
        return {
          items: getMcpServers(),
          error: 'Session only: change the launch configuration instead.',
        };
      }
      const { addMcp, updateMcp, removeMcp } = await import('@wrongstack/mcp');
      const deps = {
        configPath: input.profileConfigPath,
        registry: input.mcpRegistry,
        presets: allServers(),
      };
      const data =
        server.command || server.url
          ? { ...server, ...(action === 'add' ? { enabled: false } : {}) }
          : { name: server.name, ...(action === 'add' ? { enabled: false } : {}) };
      const result =
        action === 'remove'
          ? await removeMcp(server.name, deps)
          : action === 'add'
            ? await addMcp(data, deps)
            : await updateMcp(data, deps);
      // Operations can save config successfully yet report a runtime error.
      // Refresh the in-memory projection from disk in either case.
      await syncMcpConfig();
      return {
        items: getMcpServers(),
        message: result.ok ? result.message : undefined,
        error: result.ok ? result.registryError : result.message,
      };
    },
    getToolsItems: input.getToolItems,
    onToolToggle: async (name) => {
      const config = input.getConfig();
      const disabled = new Set(config.tools?.disabledTools ?? []);
      const isCurrentlyDisabled = input.toolRegistry.isDisabled(name);
      if (isCurrentlyDisabled) {
        input.toolRegistry.enable(name);
        disabled.delete(name);
      } else {
        input.toolRegistry.disable(name);
        disabled.add(name);
      }
      const tools = { ...(config.tools ?? {}), disabledTools: Array.from(disabled) };
      input.setConfig(patchConfig(config, { tools }));
      input.configStore.update({ tools });
      return {
        items: input.getToolItems(),
        message: isCurrentlyDisabled ? `Enabled "${name}".` : `Disabled "${name}".`,
        error: undefined,
      };
    },
    getBrainData: () => {
      const riskLevel = input.brainSettings?.maxAutoRisk ?? 'medium';
      const log = input
        .getBrainLog()
        .slice(-20)
        .map((entry) => ({
          kind: entry.kind,
          question: entry.question,
          outcome: entry.outcome,
          age: formatAge(entry.at),
        }));
      return { riskLevel, log };
    },
    onBrainRiskLevel: (level) => {
      if (!input.brainSettings) return 'Brain settings not available.';
      input.brainSettings.maxAutoRisk = level;
      return undefined;
    },
    brain: input.brain,
    brainSettings: input.brainSettings,
    brainRuntime: input.brainRuntime,
    getBrainLog: input.getBrainLog,
  };
}

function formatAge(at: number): string {
  const seconds = Math.max(0, Math.round((Date.now() - at) / 1000));
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  return `${Math.round(seconds / 3600)}h`;
}
