import { createHash } from 'node:crypto';
import { lstat, readFile } from 'node:fs/promises';
import * as path from 'node:path';
import type { PipelineDef } from '@wrongstack/loom';
import { isRecord } from './ws-validation-common.js';

interface CheckChoice {
  command: string;
  source: string;
}

export interface Verification {
  input: string;
  choices: CheckChoice[];
  warning?: string;
  next: string;
}

/** An unavailable fingerprint disables learning, never the underlying workflow. */
export async function checkManifestHash(
  projectRoot: string,
  signal: AbortSignal,
): Promise<string | undefined> {
  const file = path.join(projectRoot, 'package.json');
  try {
    const stat = await lstat(file);
    if (!stat.isFile() || stat.size > 512 * 1024) return;
    return createHash('sha256')
      .update(await readFile(file, { signal }))
      .digest('hex');
  } catch {
    signal.throwIfAborted();
    return;
  }
}

/** Root only: Loom starts commands in the project, not the first nested workspace. */
async function rootChecks(projectRoot: string, signal: AbortSignal): Promise<CheckChoice[]> {
  const file = path.join(projectRoot, 'package.json');
  const stat = await lstat(file).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
    return null;
  });
  if (stat && (!stat.isFile() || stat.size > 512 * 1024)) return [];
  const options = { projectRoot, signal, limits: { maxDepth: 0, maxEntries: 512 } };
  // Tool registration and turn guidance must not initialize language tooling.
  const { detectLanguageWorkspaces, planLanguageOperation } = await import(
    '@wrongstack/tools/languages'
  );
  const detection = await detectLanguageWorkspaces(options);
  const checks: CheckChoice[] = [];
  const node = detection.workspaces.find(
    (w) => w.language === 'typescript' || w.language === 'javascript',
  );
  if (stat && node?.packageManager) {
    const pkg: unknown = JSON.parse(
      (await readFile(file, { encoding: 'utf8', signal })).replace(/^\uFEFF/, ''),
    );
    if (isRecord(pkg) && isRecord(pkg['scripts'])) {
      const declared = pkg['packageManager'];
      const manager = node.packageManager;
      if (
        declared !== undefined &&
        (typeof declared !== 'string' || declared.split('@')[0] !== manager)
      )
        return [];
      // Suggest only conventional script names, never the command body or a free-form key.
      for (const key of ['test', 'typecheck', 'lint', 'build']) {
        const body = pkg['scripts'][key];
        if (typeof body !== 'string' || !body.trim() || /no test specified/i.test(body)) continue;
        checks.push({ command: `${manager} run ${key}`, source: 'package.json' });
      }
    }
  }
  for (const workspace of detection.workspaces) {
    signal.throwIfAborted();
    if (checks.length >= 6) break;
    if (workspace.language === 'typescript' || workspace.language === 'javascript') continue;
    const manifest = workspace.evidence.find((e) => e.kind === 'manifest');
    if (!manifest?.path || !workspace.capabilities.includes('test')) continue;
    const plan = await planLanguageOperation({
      ...options,
      language: workspace.language,
      workspace: workspace.id,
      operation: 'test',
    });
    if (
      plan.status !== 'planned' ||
      plan.plan.kind !== 'process' ||
      !plan.plan.command ||
      plan.plan.cwd !== detection.projectRoot
    )
      continue;
    const tokens = [plan.plan.command, ...plan.plan.args];
    if (tokens.every((token) => /^[a-zA-Z0-9_./:-]+$/.test(token))) {
      checks.push({ command: tokens.join(' '), source: path.basename(manifest.path) });
    }
  }
  return checks;
}

/** Metadata for inspection only. Never resolve a suggestion as an input automatically. */
export async function projectVerification(
  projectRoot: string,
  pipeline: PipelineDef,
  signal: AbortSignal,
): Promise<Verification | undefined> {
  const input = ['checks', 'check', 'command'].find(
    (key) => pipeline.inputs[key]?.type === 'string',
  );
  if (!input) return;
  const fallback = pipeline.inputs[input]?.default;
  const choices = await rootChecks(projectRoot, signal).catch(() => []);
  signal.throwIfAborted();
  return {
    input,
    choices,
    ...(fallback === 'git status --short'
      ? { warning: 'The default lists changed files. It does not test your changes.' }
      : {}),
    next: choices.length
      ? `Review the root commands and their scripts. Set inputs.${input} explicitly if one fits. Nothing was run.`
      : `No reliable root check found. Ask which command to use for inputs.${input}; do not guess.`,
  };
}
