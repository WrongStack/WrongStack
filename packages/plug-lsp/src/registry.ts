import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type { EventBus } from '@wrongstack/contracts/kernel';
import type { Logger } from '@wrongstack/contracts/types';
import { languageIdFor } from './language-detect.js';
import { nextReconnectDelay } from './server/lifecycle.js';
import { LSPServer } from './server/lsp-server.js';
import type { ReopenableTracker } from './shared-types.js';
import type { AutoStartMode, PlugLSPConfig, ServerConfig } from './types.js';
import { LSPError, LSPErrorCode } from './types.js';
import { findWorkspaceRoot } from './workspace-root.js';

interface RegistryContext {
  cwd: string;
  log: Logger;
  events: EventBus;
  onAvailabilityChange?: ((available: boolean) => void) | undefined;
}

export class LSPRegistry {
  private readonly servers = new Map<string, LSPServer>();
  private readonly languageIndex = new Map<string, string>();
  private readonly reconnectAttempts = new Map<string, number>();
  private readonly reconnectTimers = new Map<string, NodeJS.Timeout>();
  private cwd: string;
  private autoStart: AutoStartMode;
  private generation = 0;

  constructor(
    private readonly cfg: PlugLSPConfig,
    private readonly tracker: ReopenableTracker,
    private readonly ctx: RegistryContext,
  ) {
    this.cwd = ctx.cwd;
    /* v8 ignore next -- constructor assignment has no alternate behavior. */
    this.autoStart = cfg.autoStart;
  }

  async bind(cwd: string, autoStart: AutoStartMode = this.cfg.autoStart): Promise<void> {
    const bindGen = ++this.generation;
    // Rebinding replaces every mounted LSPServer instance. Stop their child
    // processes first; clearing the maps alone would orphan those processes
    // and leave their stdout/stderr listeners alive for the rest of the host.
    if (this.servers.size > 0 || this.reconnectTimers.size > 0) {
      await this.shutdownServers();
      if (this.generation !== bindGen) return;
    }
    this.reconnectAttempts.clear();
    this.cwd = cwd;
    this.autoStart = autoStart;
    this.rebuildServers();
    this.notifyAvailability();
    if (autoStart === 'eager') {
      const languages = await detectProjectLanguages(cwd, this.cfg.servers);
      if (this.generation !== bindGen) return;
      await Promise.all(
        this.list()
          .filter((s) => s.config.languages.some((lang) => languages.has(lang)))
          .map(async (s) => {
            await startServerSafely(s, this.ctx.log);
            if (this.generation !== bindGen) {
              await s
                .shutdown()
                .catch((err) => this.ctx.log.warn(`LSP ${s.name} shutdown failed`, err));
              return;
            }
            if (s.state === 'ready') await this.tracker.reopenForServer(s);
          }),
      );
    }
  }

  async shutdown(): Promise<void> {
    this.generation++;
    await this.shutdownServers();
  }

  private async shutdownServers(): Promise<void> {
    for (const timer of this.reconnectTimers.values()) clearTimeout(timer);
    this.reconnectTimers.clear();
    await Promise.all(
      this.list().map((s) =>
        s.shutdown().catch((err) => this.ctx.log.warn(`LSP ${s.name} shutdown failed`, err)),
      ),
    );
  }

  async findForPath(filePath: string, signal?: AbortSignal): Promise<LSPServer | null> {
    if (this.servers.size === 0) this.rebuildServers();
    const language = configuredLanguageIdFor(filePath, this.cfg.servers);
    if (!language) return null;
    const name = this.languageIndex.get(language);
    if (!name) return null;
    const server = this.servers.get(name);
    if (!server) return null;
    const wasReady = server.state === 'ready';
    if (!wasReady && this.autoStart === 'lazy') {
      await server.start(signal);
      if (server.state === 'ready') await this.tracker.reopenForServer(server);
    }
    return server.state === 'ready' ? server : null;
  }

  languageIdForPath(filePath: string): string | null {
    return configuredLanguageIdFor(filePath, this.cfg.servers);
  }

  /** Start only servers whose languages actually exist in this project. */
  async ensureProjectServersReady(signal?: AbortSignal): Promise<void> {
    if (this.autoStart !== 'lazy') return;
    const gen = this.generation;
    const languages = await detectProjectLanguages(this.cwd, this.cfg.servers);
    if (this.generation !== gen) return;
    await Promise.all(
      this.list()
        .filter(
          (server) =>
            server.state !== 'ready' &&
            server.config.languages.some((language) => languages.has(language)),
        )
        .map(async (server) => {
          try {
            await server.start(signal);
            if (this.generation !== gen) {
              await server.shutdown().catch(() => undefined);
              return;
            }
            await this.tracker.reopenForServer(server);
          } catch (err) {
            this.ctx.log.warn(`LSP ${server.name} failed to start`, err);
          }
        }),
    );
  }

  get(name: string): LSPServer | null {
    if (this.servers.size === 0) this.rebuildServers();
    return this.servers.get(name) ?? null;
  }

  list(): readonly LSPServer[] {
    if (this.servers.size === 0) this.rebuildServers();
    return Array.from(this.servers.values());
  }

  async start(name: string): Promise<void> {
    const server = this.getOrThrow(name);
    this.cancelReconnect(name);
    this.reconnectAttempts.delete(name);
    const wasReady = server.state === 'ready';
    await server.start();
    if (!wasReady) {
      await this.tracker.reopenForServer(server);
    }
  }

  async stop(name: string): Promise<void> {
    // Cancel any pending auto-reconnect so the server doesn't come back
    // up moments after a user-requested stop.
    this.cancelReconnect(name);
    await this.getOrThrow(name).shutdown();
  }

  async restart(name: string): Promise<void> {
    const server = this.getOrThrow(name);
    // Cancel pending auto-reconnect AND clear the strike counter — a
    // manual restart should not count against the 3-attempt limit.
    this.cancelReconnect(name);
    this.reconnectAttempts.delete(name);
    await server.shutdown();
    await server.start();
    await this.tracker.reopenForServer(server);
  }

  /**
   * Add or replace one server without touching the others. `rebuildServers`
   * drops every LSPServer instance on the floor, so using it here would orphan
   * the child processes of servers that are already running.
   */
  async upsertServer(name: string, cfg: ServerConfig): Promise<void> {
    if (this.servers.size === 0) this.rebuildServers();
    await this.dropServer(name);
    Object.defineProperty(this.cfg.servers, name, {
      value: cfg,
      enumerable: true,
      writable: true,
      configurable: true,
    });
    if (cfg.enabled !== false) this.mountServer(name, cfg);
    this.notifyAvailability();
  }

  /** Stop the server and forget its config entry. */
  async removeServer(name: string): Promise<void> {
    if (this.servers.size === 0) this.rebuildServers();
    await this.dropServer(name);
    delete this.cfg.servers[name];
    this.notifyAvailability();
  }

  /**
   * Flip one server's `enabled` flag. Disabling stops it now; enabling mounts
   * it so `/lsp start` can find it without a session restart.
   */
  async setServerEnabled(name: string, enabled: boolean): Promise<ServerConfig> {
    if (this.servers.size === 0) this.rebuildServers();
    const cfg = Object.hasOwn(this.cfg.servers, name) ? this.cfg.servers[name] : undefined;
    if (!cfg) {
      throw new LSPError(LSPErrorCode.ServerNotFound, `No LSP server named "${name}"`);
    }
    const next = { ...cfg, enabled };
    Object.defineProperty(this.cfg.servers, name, {
      value: next,
      enumerable: true,
      writable: true,
      configurable: true,
    });
    await this.dropServer(name);
    if (enabled) this.mountServer(name, next);
    this.notifyAvailability();
    return next;
  }

  /** Stop `name` if it is mounted and release its language claims. */
  private async dropServer(name: string): Promise<void> {
    this.cancelReconnect(name);
    this.reconnectAttempts.delete(name);
    const existing = this.servers.get(name);
    if (existing) {
      await existing
        .shutdown()
        .catch((err) => this.ctx.log.warn(`LSP ${name} shutdown failed`, err));
      this.servers.delete(name);
    }
    for (const [language, owner] of [...this.languageIndex]) {
      if (owner !== name) continue;
      this.languageIndex.delete(language);
      for (const candidate of this.servers.values()) {
        if (candidate.config.languages.includes(language)) {
          this.languageIndex.set(language, candidate.name);
          break;
        }
      }
    }
  }

  private mountServer(name: string, cfg: ServerConfig): void {
    const rootPath = findWorkspaceRoot(
      path.join(this.cwd, '__probe__'),
      cfg.rootPatterns,
      this.cwd,
    );
    const server = new LSPServer(name, cfg, {
      cwd: this.cwd,
      rootPath,
      log: this.ctx.log,
      events: this.ctx.events,
      onCrash: (crashed) => this.scheduleReconnect(crashed),
    });
    this.servers.set(name, server);
    for (const language of cfg.languages) {
      if (this.languageIndex.has(language)) {
        this.ctx.log.warn(`LSP language "${language}" is claimed by multiple servers; using first`);
        continue;
      }
      this.languageIndex.set(language, name);
    }
  }

  private cancelReconnect(name: string): void {
    const timer = this.reconnectTimers.get(name);
    if (timer) {
      clearTimeout(timer);
      this.reconnectTimers.delete(name);
    }
  }

  private rebuildServers(): void {
    this.servers.clear();
    this.languageIndex.clear();
    for (const [name, cfg] of Object.entries(this.cfg.servers)) {
      if (cfg.enabled === false) continue;
      this.mountServer(name, cfg);
    }
  }

  private notifyAvailability(): void {
    this.ctx.onAvailabilityChange?.(
      Object.values(this.cfg.servers).some((config) => config.enabled !== false),
    );
  }

  private getOrThrow(name: string): LSPServer {
    const server = this.get(name);
    if (!server) throw new LSPError(LSPErrorCode.ServerNotFound, `No LSP server named "${name}"`);
    return server;
  }

  private scheduleReconnect(server: LSPServer): void {
    const mounted = this.servers.get(server.name);
    if (
      (mounted && mounted !== server) ||
      server.state === 'exited' ||
      server.state === 'shutting_down' ||
      server.state === 'disabled'
    )
      return;
    if (this.reconnectTimers.has(server.name)) return;
    const attempt = this.reconnectAttempts.get(server.name) ?? 0;
    if (attempt >= 3) {
      this.ctx.log.warn(`LSP ${server.name} reconnect attempts exhausted`);
      return;
    }
    if (!server.transition('reconnecting')) return;
    this.reconnectAttempts.set(server.name, attempt + 1);
    const timer = setTimeout(() => {
      this.reconnectTimers.delete(server.name);
      const current = this.servers.get(server.name);
      if ((current && current !== server) || server.state !== 'reconnecting') return;
      void server
        .start()
        .then(() => {
          const active = this.servers.get(server.name);
          if ((active && active !== server) || server.state !== 'ready') return;
          this.reconnectAttempts.delete(server.name);
          return this.tracker.reopenForServer(server);
        })
        /* v8 ignore start -- reconnect failure exhaustion is timing-dependent; startup failure is covered separately. */
        .catch((err) => {
          const active = this.servers.get(server.name);
          if (
            (active && active !== server) ||
            server.state === 'exited' ||
            server.state === 'shutting_down' ||
            server.state === 'disabled'
          ) {
            return;
          }
          this.ctx.log.warn(`LSP ${server.name} reconnect attempt ${attempt + 1} failed`, err);
          server.transition('failed');
          this.scheduleReconnect(server);
        });
      /* v8 ignore stop */
    }, nextReconnectDelay(attempt));
    timer.unref?.();
    this.reconnectTimers.set(server.name, timer);
  }
}

async function detectProjectLanguages(
  root: string,
  servers: Record<string, ServerConfig> = {},
): Promise<Set<string>> {
  const found = new Set<string>();
  const visit = async (dir: string, depth: number): Promise<void> => {
    if (depth > 3) return;
    let entries: import('node:fs').Dirent[];
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
      /* v8 ignore next -- unreadable directories depend on OS permissions. */
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.git') continue;
      const p = path.join(dir, entry.name);
      if (entry.isDirectory()) await visit(p, depth + 1);
      else {
        const lang = configuredLanguageIdFor(p, servers);
        if (lang) found.add(lang);
      }
    }
  };
  await visit(root, 0);
  return found;
}

function configuredLanguageIdFor(
  filePath: string,
  servers: Record<string, ServerConfig>,
): string | null {
  const builtIn = languageIdFor(filePath);
  if (builtIn) return builtIn;
  const base = path.basename(filePath).toLowerCase();
  const extension = path.extname(base);
  for (const config of Object.values(servers)) {
    const mappings = config.fileExtensions;
    if (!mappings) continue;
    const language = mappings[base] ?? mappings[extension];
    if (language && config.languages.includes(language)) return language;
  }
  return null;
}

async function startServerSafely(server: LSPServer, log: Logger): Promise<void> {
  await server.start().catch((err) => log.warn(`LSP ${server.name} failed to start`, err));
}

/** Direct-module test seam; not re-exported by the package barrel. */
export const registryCoverage = {
  configuredLanguageIdFor,
  detectProjectLanguages,
  startServerSafely,
};
