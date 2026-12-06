/**
 * Leaf contract types for the @wrongstack/acp public surface.
 *
 * Lives separately from `ensemble-registry.ts` so callers (catalog,
 * runtime registry fetcher, public re-exports) can depend on the
 * wire-level descriptor shape without pulling in the ensemble
 * implementation. Breaks the long-standing type-level SCC
 * ARCH-CYCLE-TYPE-02 where `ensemble-registry.ts` both homed the
 * shared descriptor and was imported back by `agents.catalog.ts`.
 *
 * This module MUST contain no runtime imports.
 */

/** Vendor classification — used to filter the catalog by family. */
export type ACPAgentVendor =
  | 'anthropic'
  | 'google'
  | 'openai'
  | 'github'
  | 'moonshot'
  | 'minimax'
  | 'community';

/** Authentication/login state detected from local CLI markers (never reads secrets). */
export type AcpAuthStatus = 'authenticated' | 'unauthenticated' | 'unknown';

/** Overall readiness status for an ACP coding agent on this machine. */
export type AcpAgentStatus =
  | 'ready'
  | 'needs-login'
  | 'installed'
  | 'not-installed'
  | 'quarantined';

/** Structured installation recipe for a missing ACP coding agent. */
export interface AcpAgentInstallSpec {
  readonly method: 'npm' | 'bun' | 'uv' | 'script' | 'manual';
  /** Executable to invoke for automated install (when method !== 'manual'). */
  readonly command?: string;
  /** Arguments passed to `command` (never shell-interpolated). */
  readonly args?: readonly string[];
  /** Human-readable command or instruction shown to the user. */
  readonly hint: string;
  /** Optional package name (npm/uv) when applicable. */
  readonly package?: string;
}

/** How the agent is integrated into ACP. */
export type ACPIntegration =
  /** Agent ships with a documented ACP entry flag. */
  | 'native'
  /** Runs through Zed's SDK adapter or similar wrapper. */
  | 'adapter'
  /** Community-maintained wrapper (e.g. @agentify/cline, bub-acp-server). */
  | 'community'
  /** Listed by ACP but no public ACP entry yet; may not work. */
  | 'experimental';

/** Static metadata for a known agent. */
export interface ACPAgentDescriptor {
  /** Stable identifier used as the spawn key. Lowercase, hyphenated. */
  id: string;
  /** Display name shown in the TUI / WebUI / CLI. */
  displayName: string;
  vendor: ACPAgentVendor;
  /** argv to detect installation. Exits 0 with stdout on success. */
  probe: { command: string; args?: readonly string[] };
  /** argv to start the agent in ACP mode. */
  acp: { command: string; args?: readonly string[]; env?: Record<string, string> };
  /** Capability hints — used to fail fast when the binary predates ACP. */
  supports: {
    loadSession: boolean;
    promptImages: boolean;
    terminal: boolean;
    fs: boolean;
  };
  integration: ACPIntegration;
  /**
   * The agent's context window in tokens, when the vendor publishes one.
   * Shown as the session's context limit when the agent leads the session;
   * absent means unknown.
   */
  contextWindow?: number;
  /** Documentation URL — shown in `wstack acp list` and the ensemble UI. */
  docs: string;
  /** Alternate CLI binary names that indicate this agent is installed locally. */
  binaryNames?: readonly string[];
  /** Documented CLI command to authenticate / log in (e.g. `claude login`). */
  loginCommand?: string;
  /** Structured install recipe when the CLI is not yet installed on this machine. */
  install?: AcpAgentInstallSpec;
  /** Release metadata for the selected distribution in the official registry. */
  registry?: {
    version?: string;
    archive?: string;
    quarantineReason?: string;
  };
}

/** Full discovery + auth + install snapshot for one ACP coding agent. */
export interface AcpAgentInventoryEntry {
  readonly id: string;
  readonly displayName: string;
  readonly vendor: ACPAgentVendor;
  readonly status: AcpAgentStatus;
  readonly installed: boolean;
  readonly configured: boolean;
  readonly authStatus: AcpAuthStatus;
  /** Non-secret description of how auth was detected (e.g. `local credentials`, `env var`). */
  readonly authSource?: string;
  /** Resolved executable path or local install marker, when installed. */
  readonly binaryPath?: string;
  readonly loginCommand?: string;
  readonly install?: AcpAgentInstallSpec;
  readonly docs: string;
  readonly registryVersion?: string;
  readonly quarantineReason?: string;
  readonly contextWindow?: number;
}
