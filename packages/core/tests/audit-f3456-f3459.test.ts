import { describe, expect, it } from 'vitest';
import { buildContainerRoute } from '../src/sandbox/backends/container.js';
import { configureSandboxPolicy } from '../src/sandbox/manager.js';
import { createSandboxExecWrapper } from '../src/sandbox/wrap.js';
import { deepMerge } from '../src/utils/deep-merge.js';
import { validateAgainstSchema } from '../src/utils/json-schema-validate.js';

describe('Round 7 core audit regressions (F3456-F3459)', () => {
  it('keeps argv tokens unquoted and quotes image in shell mode (F3456)', () => {
    const argvRoute = buildContainerRoute(
      { tool: 'exec', kind: 'argv', command: 'echo', argv: ['echo', 'hi'], cwd: 'C:\\proj' },
      {
        mode: 'enforced',
        backend: 'container',
        tier: 'read-only',
        image: 'alpine:latest',
        writableRoots: [],
      },
    );
    expect(argvRoute?.argv?.some((a) => a.startsWith('"') || a.startsWith("'"))).toBe(false);

    const shellRoute = buildContainerRoute(
      { tool: 'bash', kind: 'shell', command: 'echo hi', cwd: 'C:\\proj' },
      {
        mode: 'enforced',
        backend: 'container',
        tier: 'read-only',
        image: 'alpine;id',
        writableRoots: [],
      },
    );
    expect(shellRoute?.command?.includes(' alpine;id ')).toBe(false);
  });

  it('quotes shell metacharacters for the shell of the platform when serializing routed bash argv (F3457)', async () => {
    configureSandboxPolicy({
      mode: 'enforced',
      backend: 'container',
      tier: 'read-only',
      image: 'alpine',
      writableRoots: [],
    });
    const run = async (argv: string[]) => {
      const backend = {
        id: 'container' as const,
        async enforceExec() {
          return { outcome: 'allow' as const };
        },
        routeExec: () => ({ argv }),
      };
      const tool = {
        name: 'bash',
        description: '',
        inputSchema: { type: 'object' as const },
        execute: async (input: unknown) => input,
      };
      const wrapped = createSandboxExecWrapper({ backend: backend as never })(tool as never);
      const out = await wrapped.execute({ command: 'ls' } as never, {} as never, {} as never);
      return (out as { command: string }).command;
    };
    const windows = process.platform === 'win32';
    expect(await run(['echo', 'a&b', 'x | y', ''])).toBe(
      windows ? 'echo "a&b" "x | y" ""' : "echo 'a&b' 'x | y' ''",
    );
    if (windows) {
      for (const arg of ['$(id)', '%PATH%', 'a"b', '`id`', 'a\nb']) {
        await expect(run(['echo', arg])).rejects.toThrow(/cannot be quoted safely/);
      }
    } else {
      expect(await run(['echo', '$(id)', "it's"])).toBe("echo '$(id)' 'it'\\''s'");
    }
  });

  it('does not stack-overflow on circular plain object absent from base (F3458)', () => {
    const circ: Record<string, unknown> = { x: 1 };
    circ.self = circ;
    expect(() => deepMerge({}, { a: circ })).not.toThrow();
  });

  it('checks own keys in schema deepEqual so { a: undefined } != { b: 1 } (F3459)', () => {
    expect(validateAgainstSchema({ b: 1 }, { enum: [{ a: undefined }] }).ok).toBe(false);
    expect(
      validateAgainstSchema([{ a: undefined }, { b: 1 }], { type: 'array', uniqueItems: true }).ok,
    ).toBe(true);
  });
});
