import * as fs from 'node:fs/promises';
import type * as http from 'node:http';
import * as path from 'node:path';
import {
  buildCspHeader,
  injectWsConfig,
  isInsideDist,
  MIME_TYPES,
  setStaticSecurityHeaders,
} from './security-helpers.js';

/**
 * Live read of the host's extra `connect-src` origins. A getter rather than a
 * captured array: the operator can change the HQ / WrongProxy URL from the
 * settings panel, and the next page load must advertise the new origin.
 */
function extraConnectSrc(opts: {
  getExtraConnectSrc?: (() => readonly string[]) | undefined;
}): readonly string[] {
  try {
    return opts.getExtraConnectSrc?.() ?? [];
  } catch {
    return [];
  }
}

export async function handleStaticFileRequest(
  _req: http.IncomingMessage,
  res: http.ServerResponse,
  distDir: string,
  url: URL,
  opts: {
    publicWsUrl?: string | undefined;
    host: string;
    getExtraConnectSrc?: (() => readonly string[]) | undefined;
  },
  port: number,
  shouldSetAuthCookie: boolean,
): Promise<void> {
  let filePath: string;

  if (url.pathname === '/' || url.pathname === '') {
    filePath = path.join(distDir, 'index.html');
  } else {
    filePath = path.join(distDir, url.pathname);
  }

  const resolvedPath = path.resolve(filePath);
  if (!isInsideDist(resolvedPath, distDir)) {
    res.writeHead(403, { 'Content-Type': 'text/plain' });
    res.end('Forbidden');
    return;
  }

  const realDistDir = await fs.realpath(distDir);
  const realTarget = await fs.realpath(resolvedPath);
  if (!isInsideDist(realTarget, realDistDir)) {
    res.writeHead(403, { 'Content-Type': 'text/plain' });
    res.end('Forbidden');
    return;
  }

  const stat = await fs.stat(realTarget);
  if (!stat.isFile()) {
    const err = new Error('Not a file') as NodeJS.ErrnoException;
    err.code = 'ENOENT';
    throw err;
  }

  const ext = path.extname(realTarget);
  const contentType = MIME_TYPES[ext] ?? 'application/octet-stream';
  res.setHeader('Content-Type', contentType);
  setStaticSecurityHeaders(res);

  if (ext === '.html') {
    const html = injectWsConfig(await fs.readFile(realTarget, 'utf8'), {
      publicWsUrl: opts.publicWsUrl,
    });
    if (!shouldSetAuthCookie) res.setHeader('Cache-Control', 'no-cache');
    res.setHeader(
      'Content-Security-Policy',
      buildCspHeader(opts.publicWsUrl, opts.host, port, extraConnectSrc(opts), html),
    );
    res.writeHead(200);
    res.end(html);
    return;
  }

  if (!shouldSetAuthCookie) {
    res.setHeader(
      'Cache-Control',
      url.pathname.startsWith('/assets/') || url.pathname.startsWith('/_next/static/')
        ? 'public, max-age=31536000, immutable'
        : 'public, max-age=3600',
    );
  }
  const fileContent = await fs.readFile(realTarget);
  res.writeHead(200);
  res.end(fileContent);
}

export async function handleSpaFallback(
  res: http.ServerResponse,
  distDir: string,
  opts: {
    publicWsUrl?: string | undefined;
    host: string;
    getExtraConnectSrc?: (() => readonly string[]) | undefined;
  },
  port: number,
): Promise<void> {
  try {
    const html = injectWsConfig(await fs.readFile(path.join(distDir, 'index.html'), 'utf8'), {
      publicWsUrl: opts.publicWsUrl,
    });
    setStaticSecurityHeaders(res);
    res.writeHead(200, {
      'Content-Type': 'text/html',
      'Content-Security-Policy': buildCspHeader(
        opts.publicWsUrl,
        opts.host,
        port,
        extraConnectSrc(opts),
        html,
      ),
    });
    res.end(html);
  } catch {
    res.writeHead(404);
    res.end('Not found');
  }
}
