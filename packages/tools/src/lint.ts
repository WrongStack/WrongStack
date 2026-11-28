import * as path from 'node:path';
import type { Tool, ToolStreamEvent } from '@wrongstack/contracts/types';
import { ToolValidationError } from '@wrongstack/contracts/types';
import { spawnStream } from './_spawn-stream.js';
import { ensureInsideRoot, normalizeCommandOutput, safeResolveReal } from './_util.js';
import { tryLegacyCodeOperation } from './languages/legacy-bridge.js';

export type LinterName = 'biome' | 'eslint' | 'tslint' | 'auto';

export interface LintInput {
  files?: string | string[] | undefined;
  fix?: boolean | undefined;
  linter?: LinterName | undefined;
  cwd?: string | undefined;
}

export interface LintOutput {
  linter: string;
  /** Files the linter reported checking; undefined when it did not say. */
  files_checked: number | undefined;
  errors: number;
  warnings: number;
  output: string;
  fix_applied: boolean;
  truncated: boolean;
}

export type LintContext = Parameters<Tool<LintInput, LintOutput>['execute']>[1];

export const lintTool: Tool<LintInput, LintOutput> = {
  name: 'lint',
  category: 'Code Quality',
  description:
    'Run the project linter (Biome/ESLint for JS/TS, or the detected language linter such as clippy, ruff, golangci-lint/go vet, rubocop, dotnet). Detects style violations, potential bugs, and formatting issues.',
  usageHint:
    'RUN OFTEN DURING DEVELOPMENT:\n\n' +
    '- `fix: true` will automatically correct what it can.\n' +
    '- Target specific files or globs when you only want to check part of the project.\n' +
    'This is a fast and important quality gate. Use it before typecheck in most workflows.',
  selection: {
    doNotUseWhen: 'only formatting whitespace/style or checking static types across the workspace.',
    useInstead: ['format', 'typecheck'],
  },
  permission: 'confirm',
  // `fix: true` forwards `--fix` / `--write` to the selected linter, so this
  // is conditionally a filesystem mutator. Keep the declaration conservative:
  // the permission, ledger and capability surfaces must never describe a
  // possible rewrite as a read-only inspection.
  subjectKey: 'files',
  mutating: true,
  timeoutMs: 60_000,
  capabilities: ['fs.write', 'shell.restricted'],
  icon: 'code',
  inputSchema: {
    type: 'object',
    properties: {
      files: {
        type: 'string',
        description:
          'Files/patterns: single path, comma-separated list, or glob (e.g. "src/**/*.ts")',
      },
      fix: { type: 'boolean', description: 'Auto-fix fixable issues (default: false)' },
      linter: {
        type: 'string',
        enum: ['biome', 'eslint', 'tslint', 'auto'],
        description: 'Linter to use (default: auto-detect)',
      },
      cwd: { type: 'string', description: 'Working directory (default: cwd)' },
    },
  },
  writeTargets(input: LintInput): string[] {
    if (!input?.fix || !input.files) return [];
    const rawFiles = Array.isArray(input.files) ? input.files : input.files.split(',');
    return [
      ...new Set(
        rawFiles
          .filter((file): file is string => typeof file === 'string')
          .map((file) => file.trim().replace(/\\/g, '/'))
          .filter(Boolean),
      ),
    ];
  },
  async execute(input, ctx, opts) {
    let final: LintOutput | undefined;
    const executeStream = lintTool.executeStream;
    if (!executeStream) throw new Error('lintTool: stream execution unavailable');
    for await (const ev of executeStream(input, ctx, opts)) {
      if (ev.type === 'final') final = ev.output;
    }
    if (!final) throw new Error('lint: stream ended without final event');
    return final;
  },
  async *executeStream(input, ctx, opts): AsyncGenerator<ToolStreamEvent<LintOutput>> {
    if (input.cwd !== undefined && (typeof input.cwd !== 'string' || !input.cwd.trim())) {
      throw new ToolValidationError({
        message: 'lint: cwd must be a non-empty string when provided.',
        field: 'cwd',
      });
    }
    let cwd: string;
    try {
      cwd =
        input.cwd || ctx.workingDir
          ? await safeResolveReal(input.cwd ?? ctx.workingDir!, ctx)
          : ctx.cwd;
    } catch (err) {
      throw new ToolValidationError({
        message: `lint: ${(err as Error).message}`,
        field: 'cwd',
      });
    }
    const signal = opts?.signal ?? ctx.signal ?? new AbortController().signal;
    signal.throwIfAborted();
    const VALID_LINTERS: ReadonlySet<string> = new Set(['biome', 'eslint', 'tslint', 'auto']);
    if (input.linter !== undefined && !VALID_LINTERS.has(input.linter)) {
      throw new ToolValidationError({
        message: `lint: unsupported linter "${input.linter}". Allowed linters: biome, eslint, tslint, auto`,
        field: 'linter',
      });
    }
    const linter = input.linter ?? 'auto';

    // Delegate to the language planner for non-JS ecosystems (Go, Rust, PHP, C#).
    if (linter === 'auto' && !input.files) {
      const bridge = await tryLegacyCodeOperation('lint', {
        cwd,
        projectRoot: ctx.projectRoot,
        signal,
      });
      if (bridge?.run) {
        const run = bridge.run;
        // A linter that never ran must not read as "0 errors".
        if (
          run.status === 'unavailable' ||
          run.status === 'cancelled' ||
          run.status === 'timed_out'
        ) {
          throw new Error(
            `lint: ${bridge.language} lint did not run (${run.status})${run.error ? `: ${run.error}` : ''}`,
          );
        }
        yield {
          type: 'final',
          output: {
            linter: bridge.language,
            files_checked: 0,
            errors: run.summary.errors,
            warnings: run.summary.warnings,
            output: normalizeCommandOutput(run.output || run.error || ''),
            fix_applied: false,
            truncated: run.truncated,
          },
        };
        return;
      }
    }

    const detected = linter === 'auto' ? await detectLinter(cwd) : linter;
    /* v8 ignore start -- detectLinter always falls back to 'biome' (never null) and explicit linters are truthy; this is defensive. */
    if (!detected) {
      yield {
        type: 'final',
        output: {
          linter: 'none',
          files_checked: 0,
          errors: 0,
          warnings: 0,
          output: 'No linter found (biome.json, .eslintrc, tslint.json)',
          fix_applied: false,
          truncated: false,
        },
      };
      return;
    }
    /* v8 ignore stop */

    yield { type: 'log', text: `Running ${detected}…`, data: { linter: detected } };

    const files = input.files
      ? [
          ...new Set(
            (Array.isArray(input.files) ? input.files : input.files.split(','))
              .filter((f): f is string => typeof f === 'string')
              .map((f) => f.trim().replace(/\\/g, '/'))
              .filter(Boolean),
          ),
        ]
      : [];

    // C1 (CMDI-005) — argument injection: model-controlled `files[]` is
    // pushed BEFORE the `--` separator in the eslint branch, so a value
    // like `--config=.cache/evil.js` would be parsed as a CLI option.
    // eslint's `--config` is executable JavaScript, and the attack
    // succeeds even when `bash`/`exec` are explicitly denied because
    // `lint` is a `shell.restricted` tool the user is likely to have
    // trusted. Reject any entry starting with `-` unconditionally —
    // mirrors the guard in `diff.ts:170-181`.
    for (const f of files) {
      if (f.startsWith('-')) {
        throw new ToolValidationError({
          message: `lint: file path "${f}" may not begin with '-' (flag injection)`,
          field: 'files',
        });
      }
    }

    // Containment, mirroring `format`: with `fix: true` the linter rewrites
    // these paths, so an out-of-root target must be refused up front.
    for (const f of files) {
      try {
        ensureInsideRoot(path.resolve(cwd, f), ctx);
      } catch (err) {
        throw new ToolValidationError({
          message: `lint: file "${f}" ${(err as Error).message}`,
          field: 'files',
        });
      }
    }

    const args: string[] = [];
    if (detected === 'eslint') {
      if (input.fix) args.push('--fix');
      if (files.length) args.push(...files);
    } else {
      args.push('lint');
      if (input.fix) args.push('--write');
      if (files.length) args.push('--', ...files);
    }

    const cmd = detected === 'biome' ? 'biome' : detected;
    const result = yield* spawnStream({ cmd, args, cwd, signal, maxBytes: 100_000 });
    // Spawn failure (linter not installed / not on PATH): nothing was linted,
    // so this is a failure, not a lint report with errors: 1.
    if (result.error) {
      throw new Error(`lint: could not run ${cmd}: ${result.error}`);
    }

    const combined = `${result.stdout}\n${result.stderr}`;
    let errors = 0;
    let warnings = 0;
    // Biome 2 prints one summary line per severity ("Found 1 error." /
    // "Found 2 warnings."), so a warnings-only run has no error line at all.
    const biomeSummary = combined.match(/Found\s+(\d+)\s+errors?(?:\s+and\s+(\d+)\s+warnings?)?/i);
    const biomeWarnings = combined.match(/Found\s+(\d+)\s+warnings?\b/i);
    const eslintSummary = combined.match(
      /(\d+)\s+problems?\s+\((\d+)\s+errors?,\s*(\d+)\s+warnings?\)/i,
    );
    if (biomeSummary || biomeWarnings) {
      errors = Number.parseInt(biomeSummary?.[1] ?? '0', 10);
      warnings = Number.parseInt(biomeWarnings?.[1] ?? biomeSummary?.[2] ?? '0', 10);
    } else if (eslintSummary) {
      errors = Number.parseInt(eslintSummary[2] ?? '0', 10);
      warnings = Number.parseInt(eslintSummary[3] ?? '0', 10);
    } else {
      errors = [...combined.matchAll(/\berror\b/gi)].length;
      warnings = [...combined.matchAll(/\bwarning\b/gi)].length;
    }
    if (errors === 0 && result.exitCode !== 0) {
      errors = 1;
    }

    const rawOutput =
      result.stdout && result.stderr
        ? `${result.stdout}\n${result.stderr}`
        : result.stdout || result.stderr || result.error || '';

    yield {
      type: 'final',
      output: {
        linter: detected,
        // The linter's own count: with no `files` argument it lints the whole
        // project, and `files.length` (0) reported that as "files_checked=0".
        files_checked: lintedFileCount(combined) ?? (files.length > 0 ? files.length : undefined),
        errors,
        warnings,
        output: normalizeCommandOutput(rawOutput),
        fix_applied: input.fix ?? false,
        truncated: result.truncated,
      },
    };
  },
};

async function detectLinter(cwd: string): Promise<string | null> {
  const { stat } = await import('node:fs/promises');
  const checks = [
    'biome.json',
    'biome.jsonc',
    'eslint.config.js',
    'eslint.config.mjs',
    'eslint.config.cjs',
    'eslint.config.ts',
    '.eslintrc.json',
    '.eslintrc.js',
    '.eslintrc.cjs',
    '.eslintrc.yaml',
    '.eslintrc.yml',
    'tslint.json',
    'tsconfig.json',
  ];
  for (const f of checks) {
    try {
      const { join } = await import('node:path');
      await stat(join(cwd, f));
      if (f.includes('biome')) return 'biome';
      if (f.includes('eslint')) return 'eslint';
      if (f.includes('tslint')) return 'tslint';
    } catch {
      // continue
    }
  }
  return 'biome';
}

/** Biome's "Checked N files" summary; ESLint prints no file count. */
function lintedFileCount(output: string): number | undefined {
  const m = /\bChecked\s+(\d+)\s+files?\b/i.exec(output);
  return m?.[1] !== undefined ? Number(m[1]) : undefined;
}
