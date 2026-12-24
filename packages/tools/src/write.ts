import * as fs from 'node:fs/promises';
import type { Tool } from '@wrongstack/contracts/types';
import { FsError, ToolValidationError } from '@wrongstack/contracts/types';
import type { Context } from '@wrongstack/core/agent';
import {
  atomicWrite,
  detectNewlineStyle,
  normalizeToLf,
  toStyle,
  unifiedDiff,
} from '@wrongstack/core/utils';
import { checkSyntax } from './_syntax-check.js';
import {
  isBinaryBuffer,
  isValidUtf8,
  safeResolveReal,
  sha256hex,
  truncateDiffPayload,
  withPathLock,
} from './_util.js';
import { enqueueReindex } from './codebase-index/background-indexer.js';

/** Byte budget for the returned unified diff — matches `maxOutputBytes`. */
const MAX_DIFF_BYTES = 262_144;

export interface WriteInput {
  path: string;
  content: string;
}

export interface WriteOutput {
  path: string;
  bytes_written: number;
  created: boolean;
  diff?: string | undefined;
  /**
   * Parse errors found in the written content (TS/JS/JSON only). The file is
   * on disk as written — fix these with a follow-up edit now.
   */
  syntax_errors?: string[] | undefined;
  note?: string | undefined;
}

export const writeTool: Tool<WriteInput, WriteOutput> = {
  name: 'write',
  category: 'Filesystem',
  toolflow: {
    example: 'await tools.write({ path: "src/new.ts", content: "export const ok = true;\\n" })',
  },
  description:
    'Write or completely overwrite a file on disk. ' +
    'This is a high-privilege operation. For modifying existing files, you should almost always prefer the `edit` tool instead, ' +
    'because `edit` is safer and works on the last-read version of the file.',
  usageHint:
    'RULES FOR CORRECT USAGE:\n' +
    '- Use `write` primarily for **new files** or when you want to replace the entire content.\n' +
    '- For any existing file, strongly prefer `edit` (it requires a prior `read` in the same session and is more precise).\n' +
    '- When overwriting an existing file, the tool reads the current content itself to compute the diff — but still `read` the file first before large rewrites so you know what you are replacing.\n' +
    '- When overwriting an existing file, the content is normalized to the dominant line-ending style (CRLF/LF) of the existing file; new files are written verbatim.\n' +
    '- The path is resolved relative to the project root and protected against escaping the workspace.',
  selection: {
    doNotUseWhen: 'making a precise change to part of an existing file.',
    useInstead: ['edit'],
  },
  permission: 'confirm',
  // WS-046: gives permission decisions something to key on — the file being
  // written, so trust rules can scope by path.
  subjectKey: 'path',
  mutating: true,
  timeoutMs: 30_000,
  maxOutputBytes: 262_144,
  capabilities: ['fs.write'],
  icon: 'file',
  inputSchema: {
    type: 'object',
    properties: {
      path: {
        type: 'string',
        description: 'Relative path from project root. Must not escape the project.',
      },
      content: {
        type: 'string',
        description: 'The complete new content of the file.',
      },
    },
    required: ['path', 'content'],
  },
  async execute(input, ctx, opts) {
    const signal = opts?.signal ?? ctx?.signal;
    return writeFile(input, ctx, signal);
  },
  async *executeStream(input, ctx, opts) {
    const signal = opts?.signal ?? ctx?.signal;
    signal?.throwIfAborted();
    const absPath = await resolveWriteTarget(input, ctx);
    let releaseLock!: () => void;
    const workDone = new Promise<void>((resolve) => {
      releaseLock = resolve;
    });
    let markAcquired!: () => void;
    const acquired = new Promise<void>((resolve) => {
      markAcquired = resolve;
    });
    const lockPromise = withPathLock(absPath, async () => {
      markAcquired();
      await workDone;
    });
    await acquired;
    try {
      signal?.throwIfAborted();
      const prepared = await prepareWrite(input, ctx, absPath);
      signal?.throwIfAborted();
      if (!prepared.existed) {
        for (const line of input.content.split('\n')) {
          signal?.throwIfAborted();
          yield { type: 'partial_output', text: `${line}\n`, data: { livePreview: true } };
        }
      }
      yield { type: 'final', output: await finishWrite(input, ctx, prepared, signal) };
    } finally {
      releaseLock();
      await lockPromise;
    }
  },
};

type PreparedWrite = {
  absPath: string;
  existed: boolean;
  prev: string;
};

function countLines(text: string): number {
  if (!text) return 0;
  const trimmed = text.endsWith('\n') ? text.slice(0, -1) : text;
  let count = 1;
  for (let i = 0; i < trimmed.length; i++) {
    if (trimmed.charCodeAt(i) === 0x0a) count++;
  }
  return count;
}

async function writeFile(
  input: WriteInput,
  ctx: Context,
  signal?: AbortSignal | undefined,
): Promise<WriteOutput> {
  signal?.throwIfAborted();
  const absPath = await resolveWriteTarget(input, ctx);
  return withPathLock(absPath, async () =>
    finishWrite(input, ctx, await prepareWrite(input, ctx, absPath), signal),
  );
}

async function resolveWriteTarget(input: WriteInput, ctx: Context): Promise<string> {
  if (!input?.path) {
    throw new ToolValidationError({
      message: 'write: path is required',
      field: 'path',
    });
  }
  if (input.content === undefined) {
    throw new ToolValidationError({
      message: 'write: content is required',
      field: 'content',
    });
  }
  return safeResolveReal(input.path, ctx);
}

async function prepareWrite(
  input: WriteInput,
  ctx: Context,
  absPath: string,
): Promise<PreparedWrite> {
  let existed = false;
  let prev = '';
  try {
    const stat = await fs.stat(absPath);
    if (stat.isDirectory()) {
      throw new FsError({
        message: `write: "${input.path}" is an existing directory and cannot be overwritten`,
        code: 'FS_WRITE_FAILED',
        path: absPath,
        context: { reason: 'is-directory' },
      });
    }
    existed = stat.isFile();
    if (existed) {
      const buf = await fs.readFile(absPath);
      // The overwritten content is the session-rewind `before` snapshot (a
      // string). A binary or legacy single-byte file cannot round-trip through
      // a UTF-8 decode, so a later rewind would "restore" U+FFFD-mangled bytes
      // and report success. Refuse rather than make the write un-undoable.
      if (isBinaryBuffer(buf) || !isValidUtf8(buf)) {
        throw new ToolValidationError({
          message:
            `write: "${input.path}" exists and is not UTF-8 text (binary, or a legacy ` +
            'single-byte encoding). Overwriting it could not be undone by a session rewind — ' +
            'remove or rename the file first if replacing it is intended.',
          field: 'path',
          context: { reason: 'not_utf8', contract: false },
        });
      }
      prev = buf.toString('utf8');
      if (ctx.hasRead ? !ctx.hasRead(absPath) : true) {
        // User approved this write (confirm → yes/always) but ctx has no
        // read record. The model may call write without a prior explicit
        // read. Read the file now so we can compute the diff and honor
        // the user's intent to overwrite. Tag as 'write' (NOT 'user') so
        // this internal read-for-diff does not widen the permission bypass
        // — the user never saw the old content (P1 #1).
        ctx.recordRead?.(absPath, stat.mtimeMs, 'write', sha256hex(prev));
      }
    }
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw err;
    }
  }

  return { absPath, existed, prev };
}

async function finishWrite(
  input: WriteInput,
  ctx: Context,
  prepared: PreparedWrite,
  signal?: AbortSignal | undefined,
): Promise<WriteOutput> {
  // EOL preservation (mirrors edit.ts): when overwriting an existing file,
  // normalize the incoming content to the file's dominant newline style so a
  // model that always emits LF does not silently flip a CRLF file (or vice
  // versa). New files are written verbatim.
  const content = prepared.existed
    ? toStyle(normalizeToLf(input.content), detectNewlineStyle(prepared.prev))
    : input.content;

  // Last exit before mutating the filesystem: a run aborted during
  // prepare/diff must not leave a fresh write behind. (atomicWrite itself
  // is all-or-nothing, so past this point the file is old or new — never
  // partial.)
  signal?.throwIfAborted();
  await atomicWrite(prepared.absPath, content);

  try {
    enqueueReindex({ projectRoot: ctx.projectRoot, files: [prepared.absPath] });
  } catch {
    // Non-fatal background reindex
  }

  const isIdentical = prepared.existed && prepared.prev === content;
  const rawDiff = prepared.existed
    ? isIdentical
      ? '(no-op: file content is identical to existing content)'
      : unifiedDiff(prepared.prev, content, { fromFile: input.path, toFile: input.path })
    : `+++ ${input.path}\n+ (new file, ${countLines(content)} lines)`;
  const { text: diff, truncated: diffTruncated } = truncateDiffPayload(rawDiff, MAX_DIFF_BYTES);

  const contentHash = sha256hex(content);
  const stat = await fs.stat(prepared.absPath);
  // Tag as 'write' so the permission bypass does not auto-approve a later
  // write to this path — the user approved THIS write, not future ones
  // (P1 #1).
  ctx.recordRead?.(prepared.absPath, stat.mtimeMs, 'write', contentHash);

  // Record for session rewind
  ctx.session?.recordFileChange?.({
    path: prepared.absPath,
    action: prepared.existed ? 'modified' : 'created',
    before: prepared.existed ? prepared.prev : null,
    after: content,
  });

  // Post-write syntax validation (TS/JS/JSON). The file stays on disk as
  // written — errors come back in the same turn so the model fixes them
  // before the user ever opens a broken file.
  const syntax = await checkSyntax(
    prepared.absPath,
    content,
    prepared.existed ? prepared.prev : undefined,
  ).catch(() => undefined);
  const hasSyntaxErrors = syntax !== undefined && syntax.errors.length > 0;

  const notes: string[] = [];
  if (isIdentical) {
    notes.push(
      'Write completed with no content changes (new content is identical to existing content).',
    );
  }
  if (diffTruncated) {
    notes.push('Diff truncated to the 256 KiB output budget — the full write is on disk.');
  }
  if (hasSyntaxErrors) {
    notes.push(
      syntax.preExisting
        ? 'Syntax check: the file still has parse errors (they pre-date this write) — see syntax_errors.'
        : `Syntax check: the written content has ${syntax.errors.length} parse error(s) — fix them now, see syntax_errors.`,
    );
  }

  return {
    path: prepared.absPath,
    bytes_written: Buffer.byteLength(content, 'utf8'),
    created: !prepared.existed,
    diff,
    syntax_errors: hasSyntaxErrors ? syntax.errors : undefined,
    note: notes.length > 0 ? notes.join('\n') : undefined,
  };
}
