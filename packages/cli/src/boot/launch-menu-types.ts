import type { LaunchMenuChoice } from '@wrongstack/contracts/types';
import type { DesktopLocation } from '../desktop/desktop-locate.js';
import { DEFAULT_PORT as HQ_DEFAULT_PORT } from '../hq-server.js';
import type { ReadlineInputReader } from '../input-reader.js';
import type { TerminalRenderer } from '../renderer.js';
import type { LaunchTailscale } from './launch-tailscale.js';

/** Top-level surfaces the user can launch from the menu. */
export type LaunchMenuMode = LaunchMenuChoice['mode'] | 'desktop';

// Default ports — keep in sync with the rest of the codebase.
//   WebUI / VibeUI:   packages/webui-server/src/server/port-utils.ts
//   HQ:               packages/cli/src/hq-server.ts (DEFAULT_PORT)
/** Surfaces that bind a TCP listener and therefore need a port/host prompt. */
export type NetworkLaunchMode = Extract<LaunchMenuMode, 'webui' | 'vibeui' | 'hq'>;

export const DEFAULT_PORTS: Record<NetworkLaunchMode, number> = {
  webui: 3456,
  vibeui: 3476,
  hq: HQ_DEFAULT_PORT,
};

/** Numbered choices shown to the user. Order MUST match the menu printout. */
export const MODE_OPTIONS: ReadonlyArray<{
  key: number;
  mode: LaunchMenuMode;
  label: string;
  hint: string;
  icon: string;
}> = [
  {
    key: 1,
    mode: 'tui',
    label: 'TUI',
    hint: 'interactive terminal (default)',
    icon: '⌨',
  },
  {
    key: 2,
    mode: 'repl',
    label: 'REPL',
    hint: 'line-by-line terminal prompt',
    icon: '❯',
  },
  {
    key: 3,
    mode: 'webui',
    label: 'WebUI',
    hint: `browser-based project UI (port ${DEFAULT_PORTS.webui})`,
    icon: '🌐',
  },
  {
    key: 4,
    mode: 'vibeui',
    label: 'VibeUI',
    hint: `focused coding workspace (port ${DEFAULT_PORTS.vibeui})`,
    icon: '✦',
  },
  {
    key: 5,
    mode: 'hq',
    label: 'HQ',
    hint: `project-independent dashboard (port ${HQ_DEFAULT_PORT})`,
    icon: '📊',
  },
  { key: 6, mode: 'desktop', label: 'Desktop', hint: 'open or install the native app', icon: '▣' },
];

/** What the launch menu offers first next time. */
export interface LastLaunch {
  mode: LaunchMenuMode;
  /** Ports that differ from a surface's default. */
  ports: Partial<Record<NetworkLaunchMode, number>>;
}

export interface RunLaunchMenuDeps {
  argv: string[];
  flags: Record<string, string | boolean>;
  positional: string[];
  renderer: TerminalRenderer;
  reader: ReadlineInputReader;
  /** The previous menu choice: preselected, with its port as the default. */
  readLast?: (() => LastLaunch | undefined) | undefined;
  /**
   * Override the default ports (used by tests). Production callers
   * should leave this unset.
   */
  defaultPorts?: Partial<typeof DEFAULT_PORTS> | undefined;
  locateDesktop?: () => DesktopLocation;
  detectTailscale?: () => Promise<LaunchTailscale>;
}
