/** Shared transport & data contracts for the ACP Clients and ACP Doctor pages. */

export type AcpHttpTransport = (
  resource: string,
  method?: 'GET' | 'POST',
  body?: unknown,
) => Promise<unknown>;

export interface AcpAgentInstallSpec {
  method: 'npm' | 'bun' | 'uv' | 'script' | 'manual';
  hint: string;
  package?: string;
}

export interface AcpDoctorCheck {
  name: string;
  severity: 'ok' | 'warn' | 'error';
  message: string;
  fix?: string;
}

export interface AcpDoctorNextAction {
  kind: 'login' | 'install' | 'sync' | 'probe' | 'config';
  label: string;
  command?: string;
}

export interface AcpDoctorAgentEntry {
  id: string;
  displayName: string;
  vendor: string;
  status: 'ready' | 'needs-login' | 'installed' | 'not-installed' | 'quarantined';
  health: 'healthy' | 'warning' | 'error' | 'not-installed';
  installed: boolean;
  configured: boolean;
  authStatus: 'authenticated' | 'unauthenticated' | 'unknown';
  authSource?: string;
  binaryPath?: string;
  launchCommand?: string;
  loginCommand?: string;
  install?: AcpAgentInstallSpec;
  docs: string;
  registryVersion?: string;
  quarantineReason?: string;
  contextWindow?: number;
  profile: {
    mcpInjection: string;
    systemPromptChannel: string;
    bridgeByDefault: boolean;
  };
  probe?: {
    ok: boolean;
    ms: number;
    error?: string;
    capabilities: string[];
  };
  checks: AcpDoctorCheck[];
  nextAction?: AcpDoctorNextAction;
}

export interface AcpDoctorReport {
  checkedAt: string;
  environment: {
    platform: string;
    launchers: {
      npx: string | null;
      npm: string | null;
      uvx: string | null;
      uv: string | null;
      bun: string | null;
    };
    registry: {
      synced: boolean;
      fetchedAt?: string;
      ageHours?: number;
      stale: boolean;
      agentCount: number;
    };
  };
  agents: AcpDoctorAgentEntry[];
  summary: {
    total: number;
    installed: number;
    ready: number;
    needsLogin: number;
    notInstalled: number;
    healthy: number;
    warnings: number;
    errors: number;
    probed: number;
  };
}

export type AcpBridgeServer =
  | 'codebase-index'
  | 'sage'
  | 'mailbox'
  | 'kanban'
  | 'requirement-intake';

export interface AcpConfigData {
  agents?: Record<string, { command: string; args?: string[]; env?: Record<string, string> }>;
  bridge?: {
    agents?: string[];
    servers?: AcpBridgeServer[];
    indexSurface?: 'mcp' | 'cli';
  };
  leader?: {
    sideModel?: string;
  };
}

export interface AcpConfigResponse {
  profile: string;
  acp: AcpConfigData;
}

export interface AcpInstallResponse {
  ok: boolean;
  id: string;
  command?: string;
  output?: string;
  error?: string;
  entry?: AcpDoctorAgentEntry;
}

export interface AcpExternalClientItem {
  id: string;
  name: string;
  status: string;
  setup: string;
  guide: string;
  config?: string;
}

export interface AcpExternalClientsInventory {
  command: string | null;
  clients: AcpExternalClientItem[];
}

export interface AcpClientVisibility {
  disabledModels: readonly string[];
  disabledProviders?: readonly string[] | undefined;
  busy?: boolean;
  onChange: (disabledModels: string[]) => void;
}

export interface AcpPageProps {
  /** Transport to call `/api/desktop/acp-*` endpoints. */
  http: AcpHttpTransport;
  /** Optional external link opener (Desktop uses Tauri shell; WebUI uses window.open). */
  onOpenExternal?: (url: string) => void | Promise<void>;
  /** Optional callback to navigate from ACP Clients to ACP Doctor (or vice versa). */
  onNavigate?: (page: 'acp-clients' | 'acp-doctor') => void;
}
