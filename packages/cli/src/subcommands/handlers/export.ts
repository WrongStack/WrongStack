import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type { SessionEvent, SessionMetadata } from '@wrongstack/contracts/types';
import { restrictFilePermissions } from '@wrongstack/core/security';
import { DefaultSessionReader } from '@wrongstack/core/storage';
import { expectDefined, toErrorMessage } from '@wrongstack/core/utils';
import type { SubcommandHandler } from '../contracts.js';
import { restoreFlags } from '../flags.js';
import { renderSessionHtml } from './export-html.js';

export type SessionExportFormat = 'markdown' | 'json' | 'text' | 'html';

export async function renderSessionExport(
  sessionStore: NonNullable<Parameters<SubcommandHandler>[1]['sessionStore']>,
  sessionId: string,
  opts: {
    format: SessionExportFormat;
    includeTools: boolean;
    includeDiagnostics: boolean;
  },
): Promise<string> {
  const reader = new DefaultSessionReader({ store: sessionStore });
  if (opts.format === 'html') {
    const rawJson = await reader.export(sessionId, {
      format: 'json',
      includeTools: opts.includeTools,
      includeDiagnostics: opts.includeDiagnostics,
    });
    const parsed = JSON.parse(rawJson) as {
      metadata: SessionMetadata;
      events: SessionEvent[];
    };
    return renderSessionHtml(parsed.metadata, parsed.events);
  }
  return reader.export(sessionId, {
    format: opts.format,
    includeTools: opts.includeTools,
    includeDiagnostics: opts.includeDiagnostics,
  });
}

export async function writeHardenedSessionExport(
  targetPath: string,
  rendered: string,
): Promise<void> {
  await fs.mkdir(path.dirname(targetPath), { recursive: true });
  await fs.writeFile(targetPath, rendered, { encoding: 'utf8', mode: 0o600 });
  // F95 (WS-045): the export is verbatim transcript content; the write had
  // NO mode and 0o600 is a Windows no-op. Harden (best-effort).
  await restrictFilePermissions(targetPath, { label: 'session-export' });
}

export const exportCmd: SubcommandHandler = async (args, deps) => {
  // `parseArgs` strips these before the dispatcher calls us — see restoreFlags.
  // Without them `export s1 --format json --out r.json` dumped markdown to
  // stdout, wrote no file, and reported success.
  args = restoreFlags(args, deps, ['format', 'f', 'out', 'o', 'no-tools', 'no-diagnostics']);
  if (!deps.sessionStore) {
    deps.renderer.writeError('No session store configured.');
    return 1;
  }
  let format: 'markdown' | 'json' | 'text' | 'html' | undefined;
  let output: string | undefined;
  let includeTools = true;
  let includeDiagnostics = true;
  let sessionId: string | undefined;
  for (let i = 0; i < args.length; i++) {
    const a = expectDefined(args[i]);
    if (a === '--format' || a === '-f') {
      const v = args[++i];
      if (v !== 'markdown' && v !== 'json' && v !== 'text' && v !== 'html') {
        deps.renderer.writeError(`Unknown --format ${v}. Use markdown, json, text, or html.`);
        return 1;
      }
      format = v;
    } else if (a === '--out' || a === '-o') {
      const v = args[++i];
      if (!v || v.startsWith('-')) {
        deps.renderer.writeError('Missing file path for --out.');
        return 1;
      }
      output = v;
    } else if (a === '--no-tools') includeTools = false;
    else if (a === '--no-diagnostics') includeDiagnostics = false;
    else if (a.startsWith('-')) {
      deps.renderer.writeError(`Unknown flag: ${a}`);
      return 1;
    } else if (!sessionId) sessionId = a;
  }
  if (!sessionId) {
    deps.renderer.writeError(
      'Usage: wstack export <sessionId> [--format markdown|json|text|html] [--out <file>] [--no-tools] [--no-diagnostics]',
    );
    return 1;
  }
  const effectiveFormat: SessionExportFormat =
    format ?? (output && /\.html?$/i.test(output) ? 'html' : 'markdown');
  let rendered: string;
  try {
    rendered = await renderSessionExport(deps.sessionStore, sessionId, {
      format: effectiveFormat,
      includeTools,
      includeDiagnostics,
    });
  } catch (err) {
    deps.renderer.writeError(`Export failed: ${toErrorMessage(err)}`);
    return 1;
  }
  if (output) {
    try {
      await writeHardenedSessionExport(path.resolve(deps.cwd, output), rendered);
    } catch (err) {
      deps.renderer.writeError(`Export failed: ${toErrorMessage(err)}`);
      return 1;
    }
    deps.renderer.write(`Wrote ${Buffer.byteLength(rendered)} bytes to ${output}\n`);
  } else {
    deps.renderer.write(rendered);
    if (!rendered.endsWith('\n')) deps.renderer.write('\n');
  }
  return 0;
};
