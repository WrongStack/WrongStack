import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { mainMock } = vi.hoisted(() => ({ mainMock: vi.fn() }));
vi.mock('../src/main.js', () => ({ main: mainMock }));

const CLI_PATH = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
const originalArgv = process.argv.slice();

/** Re-import the entry so its top-level isMainModule() guard runs against the current argv. */
async function importCli(): Promise<void> {
  vi.resetModules();
  await import('../src/cli.js');
  // Let main()'s promise handlers settle before asserting on process.exitCode.
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
}

beforeEach(() => {
  mainMock.mockReset();
});

afterEach(() => {
  process.argv = [...originalArgv];
  // Bun does not clear process.exitCode when assigned undefined; leave a clean code.
  process.exitCode = 0;
  vi.restoreAllMocks();
});

describe('kanban-mcp CLI entry wiring', () => {
  it('propagates the exit code from main when run as the entry module', async () => {
    process.argv[1] = CLI_PATH;
    mainMock.mockResolvedValue(3);
    await importCli();
    expect(mainMock).toHaveBeenCalledOnce();
    expect(process.exitCode).toBe(3);
  });

  it('reports an unexpected rejection on stderr and exits 1', async () => {
    process.argv[1] = CLI_PATH;
    mainMock.mockRejectedValue(new Error('boom'));
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    await importCli();
    expect(process.exitCode).toBe(1);
    const written = stderr.mock.calls.map((call) => String(call[0])).join('');
    expect(written).toContain('unexpected error');
    expect(written).toContain('boom');
  });

  it('does not run main when imported as a library', async () => {
    process.argv[1] = fileURLToPath(import.meta.url);
    const exitBefore = process.exitCode;
    await importCli();
    expect(mainMock).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(exitBefore);
  });

  it('does not run main when argv[1] is absent', async () => {
    const argv = process.argv;
    process.argv = argv.slice(0, 1);
    const exitBefore = process.exitCode;
    try {
      await importCli();
      expect(mainMock).not.toHaveBeenCalled();
      expect(process.exitCode).toBe(exitBefore);
    } finally {
      process.argv = argv;
    }
  });

  it('does not run main when the entry path cannot be resolved', async () => {
    process.argv[1] = `${CLI_PATH}.does-not-exist`;
    const exitBefore = process.exitCode;
    await importCli();
    expect(mainMock).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(exitBefore);
  });
});
