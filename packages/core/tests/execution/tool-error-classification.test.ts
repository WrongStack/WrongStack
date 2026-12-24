import type { ErrorCode, ErrorSubsystem } from '@wrongstack/contracts/types/errors';
import {
  ERROR_CODES,
  FetchError,
  ToolValidationError,
  WrongStackError,
} from '@wrongstack/contracts/types/errors';
import { ToolErrorCategory } from '@wrongstack/contracts/types/tool';
import { describe, expect, it } from 'vitest';
import { classifyToolError } from '../../src/execution/tool-executor.js';

// ---------------------------------------------------------------------------
// classifyToolError — exhaustive coverage of every branch
// ---------------------------------------------------------------------------
describe('classifyToolError', () => {
  // --- AbortError ---
  it('classifies AbortError as FATAL, not retryable', () => {
    const err = new Error('user cancelled');
    err.name = 'AbortError';
    expect(classifyToolError(err)).toEqual({
      category: ToolErrorCategory.FATAL,
      retryable: false,
      detail: 'aborted',
    });
  });

  // --- Node.js ErrnoException paths ---
  it.each([
    ['ETIMEDOUT', ToolErrorCategory.TRANSIENT, true, 'ETIMEDOUT'],
    ['ECONNRESET', ToolErrorCategory.TRANSIENT, true, 'ECONNRESET'],
    ['ECONNREFUSED', ToolErrorCategory.TRANSIENT, true, 'ECONNREFUSED'],
    ['ENETUNREACH', ToolErrorCategory.TRANSIENT, true, 'ENETUNREACH'],
    ['EHOSTUNREACH', ToolErrorCategory.TRANSIENT, true, 'EHOSTUNREACH'],
    ['ENOENT', ToolErrorCategory.NOT_FOUND, false, 'ENOENT'],
    ['ENOTDIR', ToolErrorCategory.NOT_FOUND, false, 'ENOTDIR'],
    ['EACCES', ToolErrorCategory.PERMISSION, false, 'EACCES'],
    ['EPERM', ToolErrorCategory.PERMISSION, false, 'EPERM'],
    ['EBUSY', ToolErrorCategory.TRANSIENT, true, 'EBUSY'],
    ['EMFILE', ToolErrorCategory.TRANSIENT, true, 'EMFILE'],
    ['ENFILE', ToolErrorCategory.TRANSIENT, true, 'ENFILE'],
  ])('classifies system errno %s correctly', (code, category, retryable, detail) => {
    const err = new Error(`system error: ${code}`);
    (err as NodeJS.ErrnoException).code = code;
    expect(classifyToolError(err)).toEqual({ category, retryable, detail });
  });

  it('does NOT classify an Error with a non-matching code as errno', () => {
    const err = Object.assign(new Error('unknown'), { code: 'UNKNOWN_CODE' });
    // Should fall through to the default branch
    const result = classifyToolError(err);
    expect(result.category).toBe(ToolErrorCategory.FATAL);
    expect(result.retryable).toBe(false);
  });

  // --- FetchError (structured) ---
  it.each([
    [429, ToolErrorCategory.TRANSIENT, true, 'HTTP 429'],
    [503, ToolErrorCategory.TRANSIENT, true, 'HTTP 503'],
    [502, ToolErrorCategory.TRANSIENT, true, 'HTTP 502'],
    [504, ToolErrorCategory.TRANSIENT, true, 'HTTP 504'],
    [404, ToolErrorCategory.NOT_FOUND, false, 'HTTP 404'],
    [410, ToolErrorCategory.NOT_FOUND, false, 'HTTP 410'],
    [401, ToolErrorCategory.PERMISSION, false, 'HTTP 401'],
    [403, ToolErrorCategory.PERMISSION, false, 'HTTP 403'],
    [400, ToolErrorCategory.VALIDATION, false, 'HTTP 400'],
    [500, ToolErrorCategory.FATAL, false, 'HTTP 500'],
    [418, ToolErrorCategory.FATAL, false, 'HTTP 418'],
  ])('classifies FetchError with status %i correctly', (status, category, retryable, detail) => {
    const err = new FetchError({ status, message: 'fetch failed' });
    expect(classifyToolError(err)).toEqual({ category, retryable, detail });
  });

  // --- Duck-typed response error (fallback) ---
  it('classifies duck-typed response errors by status', () => {
    const err = Object.assign(new Error('upstream failed'), { response: { status: 429 } });
    expect(classifyToolError(err)).toEqual({
      category: ToolErrorCategory.TRANSIENT,
      retryable: true,
      detail: 'HTTP 429',
    });
  });

  it('classifies duck-typed response with undefined status as fatal', () => {
    const err = Object.assign(new Error('no status'), { response: {} });
    // Falls through default since response.status is undefined
    const result = classifyToolError(err);
    expect(result.category).toBe(ToolErrorCategory.FATAL);
    expect(result.retryable).toBe(false);
  });

  // --- ToolValidationError (structured) ---
  it('classifies ToolValidationError as VALIDATION, not retryable', () => {
    const err = new ToolValidationError({
      context: { toolName: 'bash' },
      message: 'invalid input',
    });
    // `detail` was the constant 'validation' — a restatement of the category
    // beside it. Ten field log lines for the `edit` tool read
    // `"errorCategory":"validation","errorDetail":"validation"` and were not
    // diagnosable. It now names the failure. See classify-tool-error-detail.
    expect(classifyToolError(err)).toEqual({
      category: ToolErrorCategory.VALIDATION,
      retryable: false,
      detail: 'invalid input',
    });
  });

  // --- Validation by message (legacy fallback) ---
  it('classifies Error with "validation" in message as VALIDATION', () => {
    const err = new Error('input validation failed: field x is required');
    expect(classifyToolError(err)).toEqual({
      category: ToolErrorCategory.VALIDATION,
      retryable: false,
      detail: 'input validation failed: field x is required',
    });
  });

  // --- WrongStackError catch-all ---

  function makeWSE(overrides: {
    severity?: string;
    recoverable?: boolean;
    code?: ErrorCode;
    subsystem?: ErrorSubsystem;
  }): WrongStackError {
    const err = new WrongStackError({
      message: 'wse',
      code: overrides.code ?? ERROR_CODES.UNKNOWN,
      subsystem: overrides.subsystem ?? 'general',
      severity: (overrides.severity ?? 'error') as 'fatal' | 'error' | 'warning',
      recoverable: overrides.recoverable ?? false,
    });
    return err;
  }

  it('classifies WrongStackError with severity=warning as TRANSIENT with recoverable', () => {
    const err = makeWSE({ severity: 'warning', recoverable: true });
    expect(classifyToolError(err)).toEqual({
      category: ToolErrorCategory.TRANSIENT,
      retryable: true,
      detail: expect.stringContaining(`${ERROR_CODES.UNKNOWN} [general]: `),
    });
  });

  it('classifies WrongStackError with severity=error as FATAL', () => {
    const err = makeWSE({ severity: 'error', recoverable: false });
    expect(classifyToolError(err)).toEqual({
      category: ToolErrorCategory.FATAL,
      retryable: false,
      detail: expect.stringContaining(`${ERROR_CODES.UNKNOWN} [general]: `),
    });
  });

  it('classifies WrongStackError with severity=fatal as FATAL', () => {
    const err = makeWSE({ severity: 'fatal', recoverable: false });
    expect(classifyToolError(err)).toEqual({
      category: ToolErrorCategory.FATAL,
      retryable: false,
      detail: expect.stringContaining(`${ERROR_CODES.UNKNOWN} [general]: `),
    });
  });

  it('includes code and subsystem in detail for WrongStackError', () => {
    const err = makeWSE({
      code: ERROR_CODES.FS_WRITE_FAILED,
      subsystem: 'fs',
      recoverable: true,
      severity: 'warning',
    });
    expect(classifyToolError(err)).toMatchObject({
      detail: expect.stringMatching(/^FS_WRITE_FAILED \[fs\]: ./),
    });
  });

  // --- Default / unclassified ---
  it('classifies a bare Error as FATAL with truncated message detail', () => {
    const err = new Error('x'.repeat(200));
    const result = classifyToolError(err);
    expect(result.category).toBe(ToolErrorCategory.FATAL);
    expect(result.retryable).toBe(false);
    expect(result.detail?.length).toBeLessThanOrEqual(100);
  });

  it('classifies a primitive string error as FATAL with truncated string', () => {
    const result = classifyToolError('something went wrong');
    expect(result.category).toBe(ToolErrorCategory.FATAL);
    expect(result.retryable).toBe(false);
    expect(result.detail).toBe('something went wrong');
  });

  it('classifies null/undefined as FATAL with "null"/"undefined" detail', () => {
    expect(classifyToolError(null).detail).toBe('null');
    expect(classifyToolError(undefined).detail).toBe('undefined');
  });
});
