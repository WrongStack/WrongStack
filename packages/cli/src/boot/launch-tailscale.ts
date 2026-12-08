import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { isIP } from 'node:net';
import { networkInterfaces } from 'node:os';
import * as path from 'node:path';
import { buildChildEnv } from '@wrongstack/core/utils';

export interface LaunchTailscale {
  state: 'connected' | 'disconnected' | 'unverified' | 'unavailable';
  addresses: string[];
  /** This address belongs to a local interface, so a TCP listener can bind it. */
  bindAddress?: string;
}

function readStatus(command: string): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      command,
      ['status', '--json', '--peers=false'],
      { env: buildChildEnv(), timeout: 1_500, maxBuffer: 128 * 1024, windowsHide: true },
      (error, stdout) => {
        // The CLI can emit valid status JSON and exit nonzero when disconnected.
        if (stdout.trim()) resolve(stdout);
        else reject(error ?? new Error('Empty Tailscale status'));
      },
    );
  });
}

function tailscaleCommand(): string {
  const installed =
    process.platform === 'win32' && process.env['ProgramFiles']
      ? path.join(process.env['ProgramFiles'], 'Tailscale', 'tailscale.exe')
      : process.platform === 'darwin'
        ? '/Applications/Tailscale.app/Contents/MacOS/Tailscale'
        : undefined;
  return installed && existsSync(installed) ? installed : 'tailscale';
}

function addressKey(address: string): string {
  // The daemon and the OS can use different valid spellings of the same IPv6 address.
  // A scoped address cannot be parsed as a URL host.
  return isIP(address) === 6 && !address.includes('%')
    ? new URL(`http://[${address}]`).hostname
    : address.toLowerCase();
}

export async function detectLaunchTailscale(
  getStatus: () => Promise<string> = () => readStatus(tailscaleCommand()),
  getInterfaces: typeof networkInterfaces = networkInterfaces,
): Promise<LaunchTailscale> {
  let localInterfaces: ReturnType<typeof networkInterfaces> = {};
  try {
    localInterfaces = getInterfaces();
  } catch {
    // The daemon can still report connectivity when interface enumeration fails.
  }
  const interfaces = Object.entries(localInterfaces).flatMap(([name, addresses]) =>
    (addresses ?? [])
      .filter(({ address, internal }) => !internal && isIP(address))
      .map(({ address }) => ({ name, address })),
  );
  const local = new Set(interfaces.map(({ address }) => addressKey(address)));
  const observed = interfaces
    .filter(({ name, address }) => {
      if (!/^tailscale(?:\b|\d)/i.test(name)) return false;
      const [, octet] = address.split('.');
      return (
        /^fd7a:115c:a1e0:/i.test(address) ||
        (address.startsWith('100.') && Number(octet) >= 64 && Number(octet) <= 127)
      );
    })
    .map(({ address }) => address);

  let state: LaunchTailscale['state'] = observed.length ? 'unverified' : 'unavailable';
  let addresses = observed;
  try {
    const status = JSON.parse(await getStatus()) as {
      BackendState?: unknown;
      TailscaleIPs?: unknown;
    } | null;
    if (typeof status?.BackendState === 'string') {
      state = status.BackendState === 'Running' ? 'connected' : 'disconnected';
      addresses =
        state === 'connected' && Array.isArray(status.TailscaleIPs)
          ? status.TailscaleIPs.filter(
              (ip): ip is string => typeof ip === 'string' && isIP(ip) !== 0,
            )
          : [];
    }
  } catch {
    // Missing CLI or a daemon we cannot query. A named interface is useful
    // for binding, but it does not prove a live connection to the tailnet.
  }

  const bindable = addresses.filter((address) => local.has(addressKey(address)));
  const bindAddress = bindable.find((address) => isIP(address) === 4) ?? bindable[0];
  return { state, addresses, ...(bindAddress ? { bindAddress } : {}) };
}
