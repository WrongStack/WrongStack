import * as path from 'node:path';
import type { Tool, ToolStreamEvent } from '@wrongstack/contracts/types';
import { ToolValidationError } from '@wrongstack/contracts/types';
import { spawnStream } from './_spawn-stream.js';
import { ensureInsideRoot, normalizeCommandOutput, safeResolveReal } from './_util.js';
import { tryLegacyCodeOperation } from './languages/legacy-bridge.js';

export type FormatFixer = 'biome' | 'prettier' | 'auto';

export interface FormatInput {
  files?: string | string[] | undefined;
  fixer?: FormatFixer | undefined;
  check?: boolean | undefined;
  cwd?: string | undefined;
}

export interface FormatOutput {
  fixer: string;
  /** Parsed from formatter output when confidently available; undefined otherwise. */
  files_checked: number | undefined;
  /** Parsed from formatter output when confidently available; undefined otherwise. */
  files_changed: number | undefined;
  /**
   * The formatter's process exit status.
   *
   * `check: true` legitimately reports `files_changed: 0` — a verification run
   * writes nothing — so the exit code is the ONLY failure signal a check-mode
   * run carries. Without it the shared verifier renderer (`exit_code ?? 0`)
   * printed `status=passed` for a project Biome had just rejected with
   * `exit 1` / "Found 1 error", i.e. a false-green CI gate. `typecheck` and
   * `lint` already publish this field; `format` is routed through the same
   * renderer and must carry the same signal.
   */
  exit_code: number;
  output: string;
  truncated: boolean;
}

export type FormatContext = Parameters<Tool<FormatInput, FormatOutput>['execute']>[1];

export const formatTool: Tool<FormatInput, FormatOutput> = {
  name: 'format',
  category: 'Code Quality',
  description:
    'Format source files according to project style (Biome/Prettier for JS/TS, or the detected language formatter such as cargo fmt, ruff format, dart format, dotnet format, rubocop). Can also run in check-only mode.',
  usageHint:
    'RUN REGULARLY:\n\n' +
    '- Use on changed files before committing.\n' +
    '- `check: true` verifies formatting without making changes (useful in CI-like flows).\n' +
    'This project has very consistent formatting expectations. Always ensure your changes are formatted.',
  selection: {
    doNotUseWhen:
      'checking semantic lint rules, static types, or applying targeted code logic edits.',
    useInstead: ['lint', 'typecheck'],
  },
  permission: 'confirm',
  // WS-046: gives permission decisions something to key on.
  // The files being rewritten are the subject; the fixer is how, not what.
  subjectKey: 'files',
  mutating: true,
  capabilities: ['fs.write', 'shell.restricted'],
  icon: 'code',
  timeoutMs: 60_000,
  inputSchema: {
    type: 'object',
    properties: {
      files: {
        type: 'string',
        description: 'Files/patterns: single path, comma-separated list, or glob',
      },
      fixer: {
        type: 'string',
        enum: ['biome', 'prettier', 'auto'],
        description: 'Formatter to use (default: auto-detect)',
      },
      check: {
        type: 'boolean',
        description: 'Verify only, do not modify files (default: false)',
      },
      cwd: { type: 'string', description: 'Working directory (default: cwd)' },
    },
  },
  writeTargets(input: FormatInput): string[] {
    if (input?.check) return [];
    if (!input?.files) return [];
    const rawFiles = Array.isArray(input.files) ? input.files : input.files.split(',');
    return [
      ...new Set(
        rawFiles
          .filter((f): f is string => typeof f === 'string')
          .map((f) => f.trim().replace(/\\/g, '/'))
          .filter(Boolean),
      ),
    ];
  },
  async execute(input: FormatInput, ctx: FormatContext, opts?: { signal: AbortSignal }) {
    let final: FormatOutput | undefined;
    const executeStream = formatTool.executeStream;
    if (!executeStream) throw new Error('formatTool: stream execution unavailable');
    const signal = opts?.signal ?? ctx.signal ?? new AbortController().signal;
    for await (const ev of executeStream(input, ctx, { signal })) {
      if (ev.type === 'final') final = ev.output;
    }
    if (!final) throw new Error('format: stream ended without final event');
    return final;
  },
  async *executeStream(
    input: FormatInput,
    ctx: FormatContext,
    opts?: { signal: AbortSignal },
  ): AsyncGenerator<ToolStreamEvent<FormatOutput>> {
    if (input.cwd !== undefined && (typeof input.cwd !== 'string' || !input.cwd.trim())) {
      throw new ToolValidationError({
        message: 'format: cwd must be a non-empty string when provided.',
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
        message: `format: ${(err as Error).message}`,
        field: 'cwd',
      });
    }
    const signal = opts?.signal ?? ctx.signal ?? new AbortController().signal;
    signal.throwIfAborted();
    const VALID_FIXERS: ReadonlySet<string> = new Set(['biome', 'prettier', 'auto']);
    if (input.fixer !== undefined && !VALID_FIXERS.has(input.fixer)) {
      throw new ToolValidationError({
        message: `format: unsupported fixer "${input.fixer}". Allowed fixers: biome, prettier, auto`,
        field: 'fixer',
      });
    }
    const fixer = input.fixer ?? 'auto';

    // Delegate to the language planner for non-JS ecosystems (Go, Rust, PHP, C#).
    if (fixer === 'auto' && !input.files) {
      const op = input.check ? 'format-check' : 'format-write';
      const bridge = await tryLegacyCodeOperation(op, {
        cwd,
        projectRoot: ctx.projectRoot,
        signal,
      });
      if (bridge?.run) {
        const run = bridge.run;
        // A formatter that never ran must not read as a clean format pass.
        if (
          run.status === 'unavailable' ||
          run.status === 'cancelled' ||
          run.status === 'timed_out'
        ) {
          throw new Error(
            `format: ${bridge.language} formatter did not run (${run.status})${run.error ? `: ${run.error}` : ''}`,
          );
        }
        yield {
          type: 'final',
          output: {
            fixer: bridge.language,
            // Language-bridge runs don't report per-file counts.
            files_checked: undefined,
            files_changed: undefined,
            // A planner run can finish with status 'failed' (the throws above
            // cover only unavailable/cancelled/timed_out), and with no per-file
            // counts the exit status is the only signal that it failed — a
            // `cargo fmt --check` violation would otherwise render passed.
            exit_code: run.exitCode ?? (run.status === 'passed' ? 0 : 1),
            output: normalizeCommandOutput(run.output || run.error || ''),
            truncated: run.truncated,
          },
        };
        return;
      }
    }

    const detected = fixer === 'auto' ? await detectFixer(cwd) : fixer;
    /* v8 ignore start -- detectFixer always falls back to 'biome' (never null) and explicit fixers are truthy; this is defensive. */
    if (!detected) {
      yield {
        type: 'final',
        output: {
          fixer: 'none',
          files_checked: 0,
          files_changed: 0,
          // No command ran and nothing failed: a missing formatter is a
          // reported no-op, not a verification failure.
          exit_code: 0,
          output: 'No formatter found (biome.json, .prettierrc)',
          truncated: false,
        },
      };
      return;
    }
    /* v8 ignore stop */

    yield {
      type: 'log',
      text: `Running ${detected}…`,
      data: { fixer: detected, check: !!input.check },
    };

    const fileList = input.files
      ? [
          ...new Set(
            (Array.isArray(input.files) ? input.files : input.files.split(','))
              .filter((f): f is string => typeof f === 'string')
              .map((f) => f.trim().replace(/\\/g, '/'))
              .filter(Boolean),
          ),
        ]
      : [];

    for (const f of fileList) {
      try {
        ensureInsideRoot(path.resolve(cwd, f), ctx);
      } catch (err) {
        throw new ToolValidationError({
          message: `format: file "${f}" ${(err as Error).message}`,
          field: 'files',
        });
      }
    }

    // C1 (CMDI-005) — argument injection: model-controlled `files[]` is
    // pushed into the prettier argv WITHOUT a `--` separator, so a value
    // like `--config=.cache/evil.js` would be parsed as a CLI option.
    // Prettier's `--config` is also executable JavaScript. Reject any
    // entry starting with `-` unconditionally — the containment check
    // above accepts `--config=path` because `<cwd>/--config=path`
    // resolves inside the root, so this guard is the only thing that
    // closes the injection.
    for (const f of fileList) {
      if (f.startsWith('-')) {
        throw new ToolValidationError({
          message: `format: file path "${f}" may not begin with '-' (flag injection)`,
          field: 'files',
        });
      }
    }

    let args: string[];
    if (detected === 'prettier') {
      // Prettier's CLI is `prettier --write <files|.>` / `prettier --check <files|.>`
      // — it has no `format` subcommand.
      args = [input.check ? '--check' : '--write'];
      args.push(...(fileList.length > 0 ? fileList : ['.']));
    } else {
      // Biome checks unless told to --write; it has no `--check` and refuses
      // one ("`--check` is not expected in this context") — a check that
      // never ran then read as files_changed 0.
      args = ['format', ...(input.check ? [] : ['--write'])];
      if (fileList.length > 0) args.push('--', ...fileList);
    }

    const result = yield* spawnStream({
      cmd: detected,
      args,
      cwd,
      signal,
      maxBytes: 100_000,
    });
    // Spawn failure (formatter not installed / not on PATH): nothing was
    // formatted, so throw instead of returning the error text as output.
    if (result.error) {
      throw new Error(`format: could not run ${detected}: ${result.error}`);
    }

    const combinedOut = `${result.stdout}\n${result.stderr}`;
    const counts = parseFormatterCounts(detected, combinedOut, !!input.check);
    const rawOutput =
      result.stdout && result.stderr
        ? `${result.stdout}\n${result.stderr}`
        : result.stdout || result.stderr || result.error || '';

    yield {
      type: 'final',
      output: {
        fixer: detected,
        files_checked: counts.checked,
        files_changed: counts.changed,
        // The formatter ran and reported violations: Biome `format` (the
        // check-mode argv) exits 1 with "Found N error", Prettier `--check`
        // exits 1 with a warn list. In check mode `files_changed` is
        // legitimately 0, so this is the only signal that the verification
        // FAILED — dropping it made the shared verifier renderer print
        // `status=passed` for a project the formatter had just rejected.
        exit_code: result.exitCode,
        output: normalizeCommandOutput(rawOutput),
        truncated: result.truncated,
      },
    };
  },
} satisfies Tool<FormatInput, FormatOutput>;

/**
 * Extract file counts from real formatter output. Biome prints stable summary
 * lines ("Checked 12 files in 30ms. Fixed 3 files."); anything else (including
 * prettier's per-file listing, whose shape varies by version and flags) yields
 * `undefined` rather than a guessed number.
 */
export function parseFormatterCounts(
  fixer: string,
  output: string,
  isCheck = false,
): { checked: number | undefined; changed: number | undefined } {
  if (fixer !== 'biome') return { checked: undefined, changed: undefined };
  const checkedMatch = /\b(?:Checked|Formatted)\s+(\d+)\s+files?\b/i.exec(output);
  const fixedMatch = /\bFixed\s+(\d+)\s+files?\b/i.exec(output);
  const formattedCountMatch = /\bFormatted\s+(\d+)\s+files?\b/i.exec(output);
  let changed: number | undefined;
  if (isCheck) {
    changed = 0;
  } else if (fixedMatch?.[1] !== undefined) {
    changed = Number(fixedMatch[1]);
  } else if (/\bNo fixes applied\b/i.test(output)) {
    // Biome 2: "Formatted N files … No fixes applied." — N files PROCESSED,
    // none written (already formatted, or aborted on a parse error).
    changed = 0;
  } else if (formattedCountMatch?.[1] !== undefined) {
    changed = Number(formattedCountMatch[1]);
  }
  return {
    checked: checkedMatch?.[1] !== undefined ? Number(checkedMatch[1]) : undefined,
    changed,
  };
}

export async function detectFixer(cwd: string): Promise<string | null> {
  const fs = await import('node:fs/promises');
  const { join } = await import('node:path');
  const exists = async (file: string): Promise<boolean> => {
    try {
      await fs.stat(join(cwd, file));
      return true;
    } catch {
      return false;
    }
  };

  if ((await exists('biome.json')) || (await exists('biome.jsonc'))) return 'biome';

  const PRETTIER_CONFIGS = [
    '.prettierrc',
    '.prettierrc.json',
    '.prettierrc.json5',
    '.prettierrc.yml',
    '.prettierrc.yaml',
    '.prettierrc.toml',
    '.prettierrc.js',
    '.prettierrc.cjs',
    '.prettierrc.mjs',
    'prettier.config.js',
    'prettier.config.cjs',
    'prettier.config.mjs',
    'prettier.config.ts',
  ];
  for (const cfg of PRETTIER_CONFIGS) {
    if (await exists(cfg)) return 'prettier';
  }
  // package.json#prettier counts as a prettier config too.
  try {
    const raw = (await fs.readFile(join(cwd, 'package.json'), 'utf8')).replace(/^\uFEFF/, '');
    const pkg = JSON.parse(raw) as Record<string, unknown> | null;
    if (pkg && typeof pkg === 'object' && pkg['prettier'] !== undefined) return 'prettier';
  } catch {
    /* no readable package.json — fall through */
  }
  return 'biome';
}
