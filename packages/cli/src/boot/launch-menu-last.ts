import * as fs from 'node:fs';
import * as path from 'node:path';
import { atomicWrite, wstackGlobalRoot } from '@wrongstack/core/utils';
import type { LaunchMenuMode, NetworkLaunchMode } from './launch-menu-types.js';
import { DEFAULT_PORTS, MODE_OPTIONS } from './launch-menu-types.js';

/** What the launch menu offers first next time. */
export interface LastLaunch {
  mode: LaunchMenuMode;
  /** Ports that differ from a surface's default. */
  ports: Partial<Record<NetworkLaunchMode, number>>;
}

/**
 * Kept in the cache, not in the profile config: the menu runs before a profile
 * is loaded, and creating a config here would look like a completed first run.
 */
function lastLaunchPath(): string {
  return path.join(wstackGlobalRoot(), 'cache', 'launch-menu.json');
}

export function readLastLaunch(file = lastLaunchPath()): LastLaunch | undefined {
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as {
      mode?: unknown;
      ports?: Record<string, unknown> | null;
    };
    const mode = MODE_OPTIONS.find((option) => option.mode === raw.mode)?.mode;
    if (!mode) return undefined;
    const ports: LastLaunch['ports'] = {};
    for (const surface of Object.keys(DEFAULT_PORTS) as NetworkLaunchMode[]) {
      const port = raw.ports?.[surface];
      if (typeof port === 'number' && Number.isInteger(port) && port > 0 && port < 65536) {
        ports[surface] = port;
      }
    }
    return { mode, ports };
  } catch {
    return undefined;
  }
}

/**
 * Remember a completed menu choice. The host is deliberately not remembered:
 * listening on every interface should be chosen each time, not inherited.
 */
export async function saveLastLaunch(
  choice: { mode: string; port?: number | undefined },
  file = lastLaunchPath(),
): Promise<void> {
  const mode = MODE_OPTIONS.find((option) => option.mode === choice.mode)?.mode;
  if (!mode) return;
  const ports = { ...readLastLaunch(file)?.ports };
  if (mode === 'webui' || mode === 'vibeui' || mode === 'hq') {
    if (choice.port === undefined || choice.port === DEFAULT_PORTS[mode]) delete ports[mode];
    else ports[mode] = choice.port;
  }
  await fs.promises.mkdir(path.dirname(file), { recursive: true });
  await atomicWrite(file, JSON.stringify({ mode, ports }), { mode: 0o600 });
}
