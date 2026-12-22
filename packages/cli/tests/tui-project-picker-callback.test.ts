import * as path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getProjectPickerItems, onProjectSelect } from '../src/boot/tui-project-picker-callback.js';
import type { ProjectEntry } from '../src/services/project-manifest.js';

const mocks = vi.hoisted(() => ({
  buildPickerItems: vi.fn(),
  loadManifest: vi.fn(),
  saveManifest: vi.fn(),
}));

vi.mock('../src/project-picker.js', () => ({
  buildPickerItems: mocks.buildPickerItems,
}));
vi.mock('../src/services/project-manifest.js', () => ({
  loadManifest: mocks.loadManifest,
  saveManifest: mocks.saveManifest,
  // The real helper: re-load under the manifest lock, mutate, save when changed.
  updateManifest: async (
    file: string,
    mutate: (manifest: { projects: ProjectEntry[] }) => boolean,
  ) => {
    const manifest = await mocks.loadManifest(file);
    if (mutate(manifest)) await mocks.saveManifest(manifest, file);
  },
}));

afterEach(() => {
  vi.clearAllMocks();
});

function context(overrides: Record<string, unknown> = {}) {
  return {
    state: {
      projectRoot: 'D:/current',
      wpaths: { globalConfig: 'D:/home/config.json' },
    },
    renderer: { write: vi.fn() },
    switchCtx: {},
    switchProjectInPlace: vi.fn().mockResolvedValue(null),
    ...overrides,
  };
}

describe('TUI project picker callbacks', () => {
  it('loads picker items for the current global manifest and project root', async () => {
    const ctx = context();
    mocks.buildPickerItems.mockResolvedValueOnce([{ slug: 'project' }]);
    await expect(getProjectPickerItems(ctx as never)).resolves.toEqual([{ slug: 'project' }]);
    expect(mocks.buildPickerItems).toHaveBeenCalledWith({
      globalConfigPath: 'D:/home/config.json',
      currentProjectRoot: 'D:/current',
    });
  });

  it('starts a new session in place and reports switch errors', async () => {
    const ctx = context({
      switchProjectInPlace: vi.fn().mockResolvedValue('locked'),
    });
    await expect(onProjectSelect(ctx as never, 'new-session', 'action')).resolves.toBe('locked');
    expect(ctx.switchProjectInPlace).toHaveBeenCalledWith('D:/current', 'current');
    expect(ctx.renderer.write).toHaveBeenCalledWith(
      expect.stringContaining('Project switch failed: locked'),
    );

    await onProjectSelect(ctx as never, 'prev-sessions', 'action');
    expect(ctx.switchProjectInPlace).toHaveBeenCalledOnce();
  });

  it('ignores unknown and already-selected projects', async () => {
    const ctx = context();
    mocks.loadManifest.mockResolvedValueOnce({ projects: [] });
    await onProjectSelect(ctx as never, 'missing', 'project');
    expect(ctx.switchProjectInPlace).not.toHaveBeenCalled();

    mocks.loadManifest.mockResolvedValueOnce({
      projects: [{ slug: 'same', root: 'D:/current', name: 'Current' }],
    });
    await onProjectSelect(ctx as never, 'same', 'project');
    expect(mocks.saveManifest).not.toHaveBeenCalled();
  });

  it('updates lastSeen, saves, and switches projects', async () => {
    const project: ProjectEntry = {
      slug: 'next',
      root: path.join(process.cwd(), 'next'),
      name: 'Next',
    };
    // Once to pick the project, once more for the locked lastSeen update.
    mocks.loadManifest
      .mockResolvedValueOnce({ projects: [project] })
      .mockResolvedValueOnce({ projects: [project] });
    const ctx = context();

    await onProjectSelect(ctx as never, 'next', 'project');

    expect(project.lastSeen).toMatch(/T/);
    expect(mocks.saveManifest).toHaveBeenCalledWith({ projects: [project] }, 'D:/home/config.json');
    expect(ctx.switchProjectInPlace).toHaveBeenCalledWith(path.join(process.cwd(), 'next'), 'Next');
  });

  it('reports thrown and returned project-switch failures', async () => {
    const ctx = context({
      switchProjectInPlace: vi.fn().mockResolvedValue('cannot switch'),
    });
    const manifest = { projects: [{ slug: 'next', root: 'D:/next', name: 'Next' }] };
    mocks.loadManifest.mockResolvedValueOnce(manifest).mockResolvedValueOnce(manifest);
    await expect(onProjectSelect(ctx as never, 'next', 'project')).resolves.toBe('cannot switch');
    expect(ctx.renderer.write).toHaveBeenCalledWith(expect.stringContaining('cannot switch'));

    mocks.loadManifest.mockRejectedValueOnce('manifest corrupt');
    await expect(onProjectSelect(ctx as never, 'next', 'project')).resolves.toBe(
      'manifest corrupt',
    );
    expect(ctx.renderer.write).toHaveBeenCalledWith(expect.stringContaining('manifest corrupt'));
  });
});
