import type { ToolUseBlock } from '@wrongstack/contracts/types/blocks';
import { ToolErrorCategory } from '@wrongstack/contracts/types/tool';
import { describe, expect, it } from 'vitest';
import {
  classifiedToolErrorResult,
  getToolErrorInfo,
  toolErrorResult,
} from '../../src/execution/tool-error-taxonomy.js';

const mockUse: ToolUseBlock = {
  type: 'tool_use',
  id: 'test-1',
  name: 'read',
  input: { path: 'test.ts' },
};

describe('toolErrorResult', () => {
  it('scrubs a session-registered secret from the structured detail as well as the visible text', () => {
    // `_toolErrorInfo` rides on the tool-result block into the audit log and
    // observability sinks. The classifier only applies the built-in patterns,
    // and for an unclassified error `detail` IS the message — so the session
    // scrubber has to be applied to the structured copy too.
    const secret = ['SESSION', 'ONLY', 'VALUE', '42'].join('_');
    const scrubber = (value: string): string => value.replaceAll(secret, '[redacted]');

    const block = toolErrorResult(
      mockUse,
      new Error(`write failed: refused ${secret} while opening /tmp/x`),
      { scrubber },
    );
    const info = getToolErrorInfo(block);

    expect(block.content).not.toContain(secret);
    expect(info?.userMessage).not.toContain(secret);
    expect(info?.detail ?? '').not.toContain(secret);
  });

  it('keeps a useful errno detail and shows it in the content bracket', () => {
    const err = Object.assign(new Error('permission denied opening /etc/shadow'), {
      code: 'EACCES',
    });

    const block = toolErrorResult(mockUse, err);

    expect(getToolErrorInfo(block)?.detail).toBe('EACCES');
    expect(block.content).toContain('[EACCES]');
  });

  it('classifies a network error as transient + retryable', () => {
    const err = new Error('ETIMEDOUT');
    (err as NodeJS.ErrnoException).code = 'ETIMEDOUT';

    const block = toolErrorResult(mockUse, err);

    expect(block.is_error).toBe(true);
    expect(block.content).toContain('Transient error');
    expect(block.content).toContain('retryable');
    expect(block.content).toContain('ETIMEDOUT');

    const info = getToolErrorInfo(block);
    expect(info?.category).toBe(ToolErrorCategory.TRANSIENT);
    expect(info?.retryable).toBe(true);
    expect(info?.detail).toBe('ETIMEDOUT');
  });

  it('classifies ENOENT as not_found + not retryable', () => {
    const err = new Error('ENOENT');
    (err as NodeJS.ErrnoException).code = 'ENOENT';

    const block = toolErrorResult(mockUse, err);

    expect(block.content).toContain('Not found');
    expect(block.content).not.toContain('retryable');

    const info = getToolErrorInfo(block);
    expect(info?.category).toBe(ToolErrorCategory.NOT_FOUND);
    expect(info?.retryable).toBe(false);
  });

  it('classifies EACCES as permission + not retryable', () => {
    const err = new Error('EACCES');
    (err as NodeJS.ErrnoException).code = 'EACCES';

    const block = toolErrorResult(mockUse, err);

    const info = getToolErrorInfo(block);
    expect(info?.category).toBe(ToolErrorCategory.PERMISSION);
  });

  it('classifies AbortError as fatal + not retryable', () => {
    const err = new Error('aborted');
    err.name = 'AbortError';

    const block = toolErrorResult(mockUse, err);

    const info = getToolErrorInfo(block);
    expect(info?.category).toBe(ToolErrorCategory.FATAL);
    expect(info?.retryable).toBe(false);
    expect(info?.detail).toBe('aborted');
  });

  it('applies scrubber to user message', () => {
    const err = new Error('secret-key-123 in output');
    const block = toolErrorResult(mockUse, err, {
      scrubber: (s) => s.replace(/secret-key-\d+/g, '[REDACTED]'),
    });

    expect(block.content).toContain('[REDACTED]');
    // The content prefix + scrubbed message should not contain the secret
    const contentWithoutDetail = block.content.split(' [')[0];
    expect(contentWithoutDetail).not.toContain('secret-key-123');
  });

  it('handles string errors', () => {
    const block = toolErrorResult(mockUse, 'something went wrong');

    expect(block.is_error).toBe(true);
    expect(block.content).toContain('something went wrong');
  });

  it('handles unknown error types', () => {
    const block = toolErrorResult(mockUse, { random: 'object' });

    expect(block.is_error).toBe(true);
    const info = getToolErrorInfo(block);
    expect(info?.category).toBe(ToolErrorCategory.FATAL);
  });
});

describe('classifiedToolErrorResult', () => {
  it('creates a permission-denied result', () => {
    const block = classifiedToolErrorResult(
      mockUse,
      ToolErrorCategory.PERMISSION,
      'blocked by policy',
    );

    expect(block.content).toContain('Permission denied');
    expect(block.content).toContain('blocked by policy');

    const info = getToolErrorInfo(block);
    expect(info?.category).toBe(ToolErrorCategory.PERMISSION);
    expect(info?.retryable).toBe(false);
  });

  it('creates a validation error result with detail', () => {
    const block = classifiedToolErrorResult(
      mockUse,
      ToolErrorCategory.VALIDATION,
      'missing required field',
      {
        detail: 'path is required',
      },
    );

    expect(block.content).toContain('Validation error');
    expect(block.content).toContain('[path is required]');

    const info = getToolErrorInfo(block);
    expect(info?.category).toBe(ToolErrorCategory.VALIDATION);
    expect(info?.detail).toBe('path is required');
  });

  it('infers retryable for transient', () => {
    const block = classifiedToolErrorResult(
      mockUse,
      ToolErrorCategory.TRANSIENT,
      'network timeout',
    );

    const info = getToolErrorInfo(block);
    expect(info?.retryable).toBe(true);
  });
});

describe('getToolErrorInfo', () => {
  it('returns undefined for non-error blocks', () => {
    const block = { type: 'tool_result' as const, tool_use_id: 'x', content: 'ok' };
    expect(getToolErrorInfo(block)).toBeUndefined();
  });

  it('returns undefined for error blocks without the extension', () => {
    const block = {
      type: 'tool_result' as const,
      tool_use_id: 'x',
      content: 'failed',
      is_error: true,
    };
    expect(getToolErrorInfo(block)).toBeUndefined();
  });
});
