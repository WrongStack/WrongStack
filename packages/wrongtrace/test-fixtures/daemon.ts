import * as http from 'node:http';
import type { AddressInfo } from 'node:net';

/**
 * Minimal in-process WrongTrace daemon stub. Serves exactly the endpoints
 * the gate path touches (health / file-health / friction / guardrail
 * lock-unlock-list / atlas) against an in-memory lock store.
 *
 * Why: the live daemon's fragile files are precisely the files other agents
 * hold locks on — picking one from the live atlas and asserting "allow +
 * nudge" races real shared state, because the gate denies any foreign-locked
 * file before the nudge can fire. Serving a stub makes the fragile-file
 * contract deterministic while the test still drives the REAL HookRunner +
 * hook-pair wiring.
 */
export function startStubDaemon(fragilePath?: string): Promise<{
  url: string;
  close: () => Promise<void>;
  lockOwners: () => Array<{ path: string; owner: string }>;
  setAvailable: (value: boolean) => void;
}> {
  const locks = new Map<string, string>();
  let available = true;
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://stub.local');
    const respond = (body: unknown, status = 200): void => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    const route = (post: Record<string, unknown>): void => {
      switch (url.pathname) {
        case '/api/health':
          if (!available) {
            respond({ status: 'offline' }, 503);
            return;
          }
          // socket_path: '' keeps IPC unwired (client.test.ts precedent for
          // deterministic runs beside a live daemon). Returning NO
          // socket_path would fall back to defaultSocketPath() — the LIVE
          // daemon's pipe on this machine — and IPC-first getFileHealth
          // would bypass this stub entirely.
          respond({ status: 'ok', socket_path: '' });
          return;
        case '/api/file/health': {
          const p = url.searchParams.get('path') ?? '';
          const owner = locks.get(p);
          respond({
            file_path: p,
            health_score: p === fragilePath ? 25 : 90,
            is_fragile: p === fragilePath,
            recent_thrashing_count: 0,
            warning: '',
            ...(owner === undefined
              ? { is_locked: false }
              : {
                  is_locked: true,
                  lock_owner: owner,
                  lock_reason: 'stub lock',
                  lock_expires_at: new Date(Date.now() + 60_000).toISOString(),
                }),
          });
          return;
        }
        case '/api/metrics/friction':
          respond({ edges: [], recent_collisions: [], total_collisions: 0 });
          return;
        case '/api/guardrail/lock': {
          const p = String(post['path'] ?? '');
          const owner = locks.get(p);
          if (owner !== undefined) {
            respond({ ok: false, path: p, owner, error: 'conflict' }, 409);
            return;
          }
          locks.set(p, String(post['owner'] ?? 'unknown'));
          respond({ ok: true, path: p, status: 'locked' });
          return;
        }
        case '/api/guardrail/unlock': {
          const p = String(post['path'] ?? '');
          locks.delete(p);
          respond({ ok: true, path: p, status: 'unlocked' });
          return;
        }
        case '/api/guardrail/locks':
          respond([...locks.entries()].map(([path, owner]) => ({ path, owner })));
          return;
        case '/api/atlas':
          respond({
            workspaces: ['stub'],
            packages: [
              {
                name: 'stub',
                files:
                  fragilePath === undefined
                    ? []
                    : [
                        {
                          path: fragilePath,
                          health_score: 25,
                          is_fragile: true,
                          recent_thrashing_count: 0,
                        },
                      ],
              },
            ],
          });
          return;
        default:
          respond({ error: 'not found' }, 404);
      }
    };
    if (req.method === 'POST') {
      let body = '';
      req.on('data', (chunk: Buffer) => {
        body += chunk;
      });
      req.on('end', () => {
        route(body.length > 0 ? (JSON.parse(body) as Record<string, unknown>) : {});
      });
    } else {
      route({});
    }
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address() as AddressInfo;
      resolve({
        url: `http://127.0.0.1:${addr.port}`,
        close: () =>
          new Promise<void>((resolveClose) => {
            // Kill keep-alive sockets (undici's global fetch agent) so close
            // resolves instead of hanging on open connections.
            server.closeAllConnections();
            server.close(() => resolveClose());
          }),
        lockOwners: () => [...locks.entries()].map(([path, owner]) => ({ path, owner })),
        setAvailable: (value) => {
          available = value;
        },
      });
    });
  });
}
