import { describe, expect, it } from 'vitest';
import { parseWindowsKillCommand } from '../src/bash-kill-parse-windows.js';
import { resolveScanLanguage } from '../src/security-scan-languages.js';
import { toolSearchTool } from '../src/tool-search.js';

describe('Wave 12D tools regressions (F1183-F1185)', () => {
  it('F1183: toolSearchTool does not throw on Object.prototype query terms like constructor', async () => {
    const signal = new AbortController().signal;
    const ctx = {
      tools: [
        {
          name: 'read',
          description: 'Read a file',
          permission: 'auto',
          mutating: false,
          inputSchema: { type: 'object', properties: {} },
          execute: async () => ({}),
        },
      ],
      cwd: process.cwd(),
      signal,
    };
    const res = await toolSearchTool.execute({ query: 'constructor' } as never, ctx as never, {
      signal,
    });
    expect(res).toBeDefined();
  });

  it('F1184: resolveScanLanguage ignores Object.prototype properties', () => {
    const res = resolveScanLanguage(undefined, 'constructor');
    expect(res.supported).toBe(false);
    expect(res.id).toBe('constructor');
  });

  it('F1185: parseWindowsKillCommand recognizes taskkill.exe and path-qualified taskkill.exe', () => {
    expect(
      parseWindowsKillCommand('taskkill.exe /F /PID 1234', 'taskkill.exe /F /PID 1234')?.pid,
    ).toBe(1234);
    expect(
      parseWindowsKillCommand(
        'C:\\Windows\\System32\\taskkill.exe /F /PID 1234',
        'C:\\Windows\\System32\\taskkill.exe /F /PID 1234',
      )?.pid,
    ).toBe(1234);
  });
});
