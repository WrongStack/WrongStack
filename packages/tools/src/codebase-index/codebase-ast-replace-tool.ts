import type {
  CodebaseAstReplaceInput,
  CodebaseAstReplaceOutput,
} from './codebase-ast-replace-contracts.js';

export type {
  CodebaseAstReplaceInput,
  CodebaseAstReplaceOutput,
} from './codebase-ast-replace-contracts.js';

/**
 * `codebase-ast-replace` tool — surgically replace a function, method, or class body via AST.
 *
 * Usage: codebase-ast-replace({
 *   file: string,             // relative or absolute file path
 *   symbol: string,           // name of the function, method, or declaration to mutate
 *   newBody: string,          // new implementation code
 *   target?: 'body' | 'full', // whether to replace only the body (default) or the full declaration
 * })
 */

import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { type Tool, ToolValidationError } from '@wrongstack/contracts/types';
import { safeResolveProjectPath, sha256hex } from '../_util.js';
import { replaceSymbolInFile } from './ast-symbol-mutator.js';
import { astReplaceNote, withNextStepNote } from './next-step-notes.js';

const codebaseAstReplaceToolBase: Tool<CodebaseAstReplaceInput, CodebaseAstReplaceOutput> = {
  name: 'codebase-ast-replace',
  category: 'Edit',
  icon: 'edit',
  permission: 'confirm',
  subjectKey: 'file',
  mutating: true,
  capabilities: ['fs.write', 'fs.read'],
  description:
    'Surgically replace the implementation body or full definition of a named declaration (function, method, class, interface, type alias, enum, variable) using AST parsing. ' +
    'Test cases (`it(...)`/`test(...)` titles) are call arguments, not declarations — use the edit tool for those. ' +
    'Guarantees zero string-matching errors, regex escape bugs, or whitespace indentation mismatches. ' +
    'Automatically verifies AST backward-compatibility invariants (no mandatory param addition, no export deletion, no interface breaking).',
  usageHint:
    'SURGICAL AST-BASED CODE EDITING:\n\n' +
    '- Use when updating an existing function, method, or class without worrying about context lines.\n' +
    '- Pass `symbol: "calculateTotal"` and `newBody: "return items.reduce(...);"`.\n' +
    '- Default `target: "body"` replaces only the inner `{ ... }` block while preserving the signature and JSDoc.\n' +
    '- Use `target: "full"` if you also need to modify the function parameters or return type.\n' +
    '- Setting `allowBreakingChanges: true` bypasses the invariant engine if breaking changes are deliberate.',
  selection: {
    doNotUseWhen:
      'editing a test case title/call (`it(...)`), non-code text, or applying a bulk regex across many files.',
    useInstead: ['edit', 'replace'],
  },
  inputSchema: {
    type: 'object',
    properties: {
      file: {
        type: 'string',
        description: 'Target file path (relative to project root or absolute).',
      },
      symbol: {
        type: 'string',
        description:
          'Declaration name (function, method, class, interface, type, enum, variable). ' +
          'Qualify nested members as "ClassName.method" when the bare name is ambiguous. Not a test-case title.',
      },
      newBody: {
        type: 'string',
        description: 'The new body implementation (or complete declaration if target="full").',
      },
      target: {
        type: 'string',
        enum: ['body', 'full'],
        description:
          "Whether to replace only the inner body ('body', default) or the entire symbol declaration ('full').",
      },
      checkInvariants: {
        type: 'boolean',
        description:
          'Whether to check AST backward-compatibility invariants before write. Defaults to true.',
      },
      allowBreakingChanges: {
        type: 'boolean',
        description:
          'Explicitly allow breaking changes (e.g. adding mandatory parameter, removing export) if intentional.',
      },
    },
    required: ['file', 'symbol', 'newBody'],
    additionalProperties: false,
  },
  // Failures THROW. A returned `{ status: 'error' }` is a successful tool call
  // to the executor (is_error:false) — the UI showed "ok", the audit log and
  // spans recorded success, and only a model reading the payload noticed.
  async execute(input, ctx) {
    // A missing or mistyped field crashed deep inside the mutator with
    // "Cannot read properties of undefined (reading 'trim')", naming nothing
    // the caller could fix. `newBody` may be empty (an emptied body is valid).
    for (const field of ['file', 'symbol', 'newBody'] as const) {
      const value = input?.[field];
      if (typeof value !== 'string' || (field !== 'newBody' && !value.trim())) {
        throw new ToolValidationError({
          message: `codebase-ast-replace: ${field} is required and must be a${field === 'newBody' ? ' string' : ' non-empty string'}`,
          field,
        });
      }
    }
    if (input.target !== undefined && input.target !== 'body' && input.target !== 'full') {
      throw new ToolValidationError({
        message: `codebase-ast-replace: target must be "body" or "full", got ${JSON.stringify(input.target)}`,
        field: 'target',
      });
    }
    const projectRoot = ctx.projectRoot ?? ctx.cwd ?? process.cwd();
    // H-5 (security report VF-07): this was the only MUTATING file tool that
    // resolved its target with a bare isAbsolute passthrough — an absolute
    // or ../ path wrote outside the project root (unprompted under YOLO).
    // safeResolveProjectPath keeps the project-root-relative contract while
    // enforcing containment; the mutator then receives an already-canonical
    // absolute path.
    const file = await safeResolveProjectPath(input.file, ctx);
    const result = await replaceSymbolInFile({ ...input, file }, projectRoot);

    const written = await fs.stat(result.file);
    ctx.recordRead?.(result.file, written.mtimeMs, 'write', sha256hex(result.updatedContent));
    ctx.session?.recordFileChange?.({
      path: result.file,
      action: 'modified',
      before: result.previousContent ?? null,
      after: result.updatedContent,
    });

    return {
      status: 'ok',
      file: path.relative(projectRoot, result.file).replace(/\\/g, '/'),
      symbol: result.symbol,
      originalRange: result.originalRange,
      newRange: result.newRange,
      violations: result.violations?.map((v) => `[${v.ruleId}] ${v.message}`),
      appliedTarget: result.appliedTarget,
    };
  },
};

export const codebaseAstReplaceTool = withNextStepNote(codebaseAstReplaceToolBase, astReplaceNote);
