import type { PermissionPolicy } from '@wrongstack/contracts/types';
import { ReadOnlyPermissionPolicy } from '@wrongstack/core/security';
import { describe, expect, it } from 'vitest';
import { wrapMCPTool } from '../src/wrap-tool.js';

const wrap = (name: string, properties: Record<string, unknown> = {}) =>
  wrapMCPTool('srv', { name, inputSchema: { type: 'object', properties } }, (async () => {
    throw new Error('not called');
  }) as never);

describe('which MCP tools count as changing something', () => {
  it.each([
    'insert_row',
    'execute_sql',
    'run_command',
    'add_issue_comment',
    'dropTable',
    'push_files',
    'merge_pull_request',
    'deploy',
    'editFile',
    'append_block',
    'cancel_run',
    'INSERT',
  ])('%s does (F3405)', (name) => {
    expect(wrap(name).mutating).toBe(true);
  });

  it.each([
    ['list_issues', { offset: {}, limit: {} }],
    ['get_asset', { asset_id: {}, input: {} }],
    ['search_code', { updatedAfter: {}, created_by: {} }],
    ['read_address', { address: {} }],
    ['list_runs', {}],
    ['browse_plugins', {}],
    ['get_run', { run_id: {} }],
    ['get_merge_request', {}],
    ['compute_stats', {}],
    ['offset_lookup', {}],
  ])('%s does not (F3406)', (name, properties) => {
    expect(wrap(name, properties).mutating).toBe(false);
  });

  it('read-only mode refuses a tool that inserts and lets a listing through', async () => {
    const inner = {
      evaluate: async () => ({ permission: 'auto', source: 'default' }),
    } as unknown as PermissionPolicy;
    const policy = new ReadOnlyPermissionPolicy(inner, process.cwd());
    const ctx = { meta: { readOnly: true } } as never;
    expect((await policy.evaluate(wrap('insert_row'), {}, ctx)).permission).toBe('deny');
    expect((await policy.evaluate(wrap('list_rows', { offset: {} }), {}, ctx)).permission).toBe(
      'auto',
    );
  });

  it('still reads intent from a parameter name', () => {
    expect(wrap('query', { deleteTable: {} }).mutating).toBe(true);
    expect(wrap('query', { 'set-value': {} }).mutating).toBe(true);
  });
});
