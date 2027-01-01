import { describe, expect, it } from 'vitest';
import { acpNativeCommand } from '../src/portable-commands/acp-native-commands.js';
import { createHostTreeFoldHooks } from '../src/portable-commands/tree-synthesis.js';
import { checkHooks } from '../src/portable-commands/tuneup-report.js';

describe('Wave 7 runtime command regressions (F1080, F1081, F1083)', () => {
  it('F1080: checkHooks does not flag hooks at exact 10_000ms target cap', () => {
    const findings = checkHooks({
      config: {
        hooks: { PreToolUse: [{ type: 'command', command: 'echo ok', timeoutMs: 10_000 }] },
      },
      skills: [],
      skillMode: 'progressive',
      eagerMaxChars: 24_000,
      memoryFiles: [],
      power: false,
    } as never);
    expect(findings).toHaveLength(0);
  });

  it('F1081: acpNativeCommand trims leading whitespace before building runText', async () => {
    const res = await acpNativeCommand('command', '  review src/a.ts', {
      model: 'claude-code',
      session: { id: 's1' },
      provider: {
        listNativeCommands: async () => [{ name: 'review', description: 'Review code' }],
      },
    } as never);
    expect(res.runText).toBe('/review src/a.ts');
  });

  it('F1083: createHostTreeFoldHooks keeps synthesizeSummary lazily callable when provider binds later', () => {
    let provider: unknown;
    const hooks = createHostTreeFoldHooks({
      getProvider: () => provider as never,
      getModel: () => 'gpt-4o',
    });
    expect(typeof hooks.synthesizeSummary).toBe('function');
  });
});
