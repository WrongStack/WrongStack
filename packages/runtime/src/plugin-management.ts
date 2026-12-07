/**
 * Plugin management (`/plugin`, `wstack plugin`, the plugin_manager tool):
 * list, official catalog, install, enable/disable, remove, trust, manager locks
 * and per-plugin LLM routing. Moved from the CLI so the WebUI engines run the
 * same command.
 */
export {
  extractChangelogHighlights,
  type PluginChangelogOptions,
  type PluginChangelogSummary,
  readInstalledPackageVersion,
  readPluginChangelogSummary,
  resolvePluginChangelogPath,
} from './plugin-management/changelog.js';
export {
  errorResult,
  globalPluginsRoot,
  isRecord,
  pluginName,
  readConfig,
  upsertPlugin,
} from './plugin-management/config.js';
export { runPluginLlmCommand } from './plugin-management/llm-command.js';
export {
  PLUGIN_AUDIT_ENTRIES,
  type PluginAuditEntry,
  renderConfiguredPlugins,
  renderPluginAuditReport,
  runPluginManagementCommand,
} from './plugin-management/management.js';
export { installPluginPackage, updatePluginPackages } from './plugin-management/package-install.js';
export {
  normalizePluginReloadTarget,
  PluginDevWatchController,
  type PluginDevWatchOptions,
} from './plugin-management/plugin-watch.js';
export type {
  PackageManagerRunResult,
  PluginManagementDeps,
  PluginManagementResult,
} from './plugin-management/types.js';
export {
  checkPluginUpdates,
  formatPluginUpdateNotice,
  type PluginUpdateAvailable,
  type PluginUpdateCheckOptions,
} from './plugin-management/update-check.js';
