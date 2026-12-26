import { describe, expect, it } from 'vitest';
import { parseArgs } from '../src/main.js';

describe('mailbox-mcp edge cases', () => {
  it('refuses repeated --token with missing value instead of keeping earlier token', () => {
    const parsed = parseArgs(['--http', '--token', 'old-secret', '--token'], {});
    expect(parsed.tokenMissing).toBe(true);
    expect(parsed.httpToken).toBeUndefined();
  });
});
