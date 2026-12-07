import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type { SessionEvent, SessionMetadata } from '@wrongstack/contracts/types';
import { restrictFilePermissions } from '@wrongstack/core/security';
import { DefaultSessionReader } from '@wrongstack/core/storage';
import { expectDefined, toErrorMessage } from '@wrongstack/core/utils';
import type { SubcommandHandler } from '../contracts.js';
import { restoreFlags } from '../flags.js';
import { renderSessionHtml } from './export-html.js';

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
  const effectiveFormat: 'markdown' | 'json' | 'text' | 'html' =
    format ?? (output && /\.html?$/i.test(output) ? 'html' : 'markdown');
  const reader = new DefaultSessionReader({ store: deps.sessionStore });
  let rendered: string;
  try {
    if (effectiveFormat === 'html') {
      const rawJson = await reader.export(sessionId, {
        format: 'json',
        includeTools,
        includeDiagnostics,
      });
      const parsed = JSON.parse(rawJson) as {
        metadata: SessionMetadata;
        events: SessionEvent[];
      };
      rendered = renderSessionHtml(parsed.metadata, parsed.events);
    } else {
      rendered = await reader.export(sessionId, {
        format: effectiveFormat,
        includeTools,
        includeDiagnostics,
      });
    }
  } catch (err) {
    deps.renderer.writeError(`Export failed: ${toErrorMessage(err)}`);
    return 1;
  }
  if (output) {
    await fs.mkdir(path.dirname(path.resolve(deps.cwd, output)), { recursive: true });
    await fs.writeFile(path.resolve(deps.cwd, output), rendered, { encoding: 'utf8', mode: 0o600 });
    // F95 (WS-045): the export is verbatim transcript content; the write had
    // NO mode and 0o600 is a Windows no-op. Harden (best-effort).
    await restrictFilePermissions(path.resolve(deps.cwd, output), { label: 'session-export' });
    deps.renderer.write(`Wrote ${rendered.length} bytes to ${output}\n`);
  } else {
    deps.renderer.write(rendered);
    if (!rendered.endsWith('\n')) deps.renderer.write('\n');
  }
  return 0;
};
