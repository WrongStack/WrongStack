import { beforeEach, describe, expect, it, vi } from 'vitest';
import semverBumpPlugin, { determineBump, parseConventional } from '../src/semver-bump';

const mockApi = {
  tools: {
    register: vi.fn(),
  },
  slashCommands: {
    register: vi.fn(),
  },
  config: { extensions: {} },
  log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  metrics: { counter: vi.fn(), histogram: vi.fn(), gauge: vi.fn() },
  events: {
    on: vi.fn(),
  },
};

describe('semver-bump plugin', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('should export a Plugin object', () => {
    expect(semverBumpPlugin).toBeDefined();
    expect(semverBumpPlugin.name).toBe('semver-bump');
    expect(semverBumpPlugin.apiVersion).toBe('^0.1.10');
  });

  it('should register three tools in setup', () => {
    semverBumpPlugin.setup(mockApi as any);
    expect(mockApi.tools.register).toHaveBeenCalledTimes(3);
  });

  it('should have semver_bump tool registered', () => {
    semverBumpPlugin.setup(mockApi as any);
    const registeredTools = mockApi.tools.register.mock.calls.map(([tool]: any[]) => tool.name);
    expect(registeredTools).toContain('semver_bump');
  });

  it('should have semver_current tool registered', () => {
    semverBumpPlugin.setup(mockApi as any);
    const registeredTools = mockApi.tools.register.mock.calls.map(([tool]: any[]) => tool.name);
    expect(registeredTools).toContain('semver_current');
  });

  it('should have semver_changelog tool registered', () => {
    semverBumpPlugin.setup(mockApi as any);
    const registeredTools = mockApi.tools.register.mock.calls.map(([tool]: any[]) => tool.name);
    expect(registeredTools).toContain('semver_changelog');
  });

  it('semver_bump should have correct properties', () => {
    semverBumpPlugin.setup(mockApi as any);
    const tool = mockApi.tools.register.mock.calls.find(
      ([tool]: any[]) => tool.name === 'semver_bump',
    )?.[0];

    expect(tool.description).toBe(
      'Determine the next version bump from conventional commits since the last tag, or force a specific bump. Writes the new version to the package manifests, commits them and creates a git tag (when auto-tag is on) unless dry_run is true.',
    );
    expect(tool.inputSchema.properties.dry_run.description).toContain('without writing');
    expect(tool.permission).toBe('confirm');
    expect(tool.mutating).toBe(true);
  });

  it('semver_current should have correct properties', () => {
    semverBumpPlugin.setup(mockApi as any);
    const tool = mockApi.tools.register.mock.calls.find(
      ([tool]: any[]) => tool.name === 'semver_current',
    )?.[0];

    expect(tool.description).toBe(
      'Return the current version from package.json and the latest git tag.',
    );
    expect(tool.permission).toBe('auto');
    expect(tool.mutating).toBe(false);
  });

  it('semver_changelog should have correct properties', () => {
    semverBumpPlugin.setup(mockApi as any);
    const tool = mockApi.tools.register.mock.calls.find(
      ([tool]: any[]) => tool.name === 'semver_changelog',
    )?.[0];

    expect(tool.description).toBe(
      'Generate a changelog (in markdown) between two version tags or from a tag to HEAD.',
    );
    expect(tool.permission).toBe('auto');
    expect(tool.mutating).toBe(false);
  });

  it('should register the /semver slash command', () => {
    semverBumpPlugin.setup(mockApi as any);
    expect(mockApi.slashCommands.register).toHaveBeenCalledTimes(1);
    const cmd = mockApi.slashCommands.register.mock.calls[0]?.[0];
    expect(cmd.name).toBe('semver');
    expect(cmd.argsHint).toContain('patch|minor|major|auto');
  });

  it('semver_bump should default to a patch bump when part is omitted (matches schema default)', async () => {
    semverBumpPlugin.setup(mockApi as any);
    const tool = mockApi.tools.register.mock.calls.find(
      ([tool]: any[]) => tool.name === 'semver_bump',
    )?.[0];
    expect(tool.inputSchema.properties.part.default).toBe('patch');

    // dry_run returns before any git/fs mutation; cwd = repo root has package.json
    const result = await tool.execute({ dry_run: true });
    expect(result.ok).toBe(true);
    expect(result.suggestedBump).toBe('patch');
  });

  it('rejects cwd outside the project directory', async () => {
    semverBumpPlugin.setup(mockApi as any);
    const tool = mockApi.tools.register.mock.calls.find(
      ([tool]: any[]) => tool.name === 'semver_bump',
    )?.[0];
    await expect(tool.execute({ cwd: '../escape', dry_run: true })).rejects.toThrow(
      /current project directory/,
    );
  });

  it('rejects cwd outside the project directory in /semver slash command', async () => {
    semverBumpPlugin.setup(mockApi as any);
    const cmd = mockApi.slashCommands.register.mock.calls[0]?.[0];
    const result = await cmd.run('patch', { cwd: '../escape' });
    expect(result.message).toMatch(/current project directory/);
  });

  it('/semver rejects unknown modes without mutating anything', async () => {
    semverBumpPlugin.setup(mockApi as any);
    const cmd = mockApi.slashCommands.register.mock.calls[0]?.[0];
    const result = await cmd.run('bogus');
    expect(result.message).toContain('Unknown mode');
  });
});

describe('parseConventional', () => {
  it('parses type, scope and message with correct groups', () => {
    expect(parseConventional('feat(api): add endpoint')).toEqual({
      type: 'feat',
      scope: 'api',
      message: 'add endpoint',
      breaking: false,
    });
  });

  it('detects breaking via ! before and after the scope', () => {
    expect(parseConventional('feat!: drop legacy').breaking).toBe(true);
    expect(parseConventional('feat(api)!: drop legacy').breaking).toBe(true);
  });

  it('falls back to chore for non-conventional subjects', () => {
    expect(parseConventional('just a message')).toEqual({
      type: 'chore',
      scope: undefined,
      message: 'just a message',
      breaking: false,
    });
  });
});

describe('determineBump', () => {
  it('ignores “without any breaking changes” but still honors later announcements', () => {
    const bump = (body: string) =>
      determineBump([{ hash: 'abc', ...parseConventional('fix: parser', body) }]);
    const denial = 'Fixed without any breaking changes.';
    expect(bump('Introduces breaking changes.')).toBe('major');
    expect(bump(`${denial} Another module introduces breaking changes.`)).toBe('major');
    expect(bump(denial)).toBe('patch');
    expect(bump('Without any breaking changes.')).toBe('patch');
  });

  const c = (type: string, breaking = false) => ({
    hash: 'x',
    type,
    message: 'm',
    breaking,
    scope: undefined,
  });

  it('returns major only for breaking commits', () => {
    expect(determineBump([c('fix'), c('feat', true)])).toBe('major');
  });

  it('returns minor when a feat commit is present', () => {
    expect(determineBump([c('fix'), c('feat')])).toBe('minor');
  });

  it('treats the commit type case-insensitively, as commit-validator does', () => {
    const parsed = parseConventional('Feat(API): add endpoint');
    expect(parsed.type).toBe('feat');
    expect(determineBump([{ hash: 'h1', ...parsed }])).toBe('minor');
  });

  it('returns patch otherwise (refactor/fix/chore do not bump minor)', () => {
    expect(determineBump([c('fix'), c('refactor'), c('chore')])).toBe('patch');
    expect(determineBump([])).toBe('patch');
  });
});

describe('parseConventional breaking detection', () => {
  it('detects the spec footer forms', () => {
    expect(parseConventional('fix: x', 'BREAKING CHANGE: dropped callback API').breaking).toBe(
      true,
    );
    expect(parseConventional('fix: x', 'BREAKING-CHANGE: dropped callback API').breaking).toBe(
      true,
    );
  });

  it('detects prose mentions without the footer colon', () => {
    // Regression: prose like this used to fold a breaking commit into a
    // minor bump because only `BREAKING CHANGE:` (with colon) matched.
    expect(
      parseConventional('fix: rewrite api', 'This is a BREAKING CHANGE for consumers').breaking,
    ).toBe(true);
    expect(
      parseConventional('fix: rewrite api', 'breaking change mentioned in lowercase').breaking,
    ).toBe(true);
    expect(
      parseConventional('fix: rewrite api', 'see the BREAKING CHANGES section before upgrading')
        .breaking,
    ).toBe(true);
  });

  it('does not flag unrelated text', () => {
    expect(parseConventional('fix: tweak', 'no breaking news here').breaking).toBe(false);
    expect(parseConventional('fix: tweak', 'added BREAKINGCHANGE token handling').breaking).toBe(
      false,
    );
    expect(parseConventional('fix: tweak').breaking).toBe(false);
  });

  it('getPackageJson strips UTF-8 BOM from package.json', async () => {
    const fs = await import('node:fs/promises');
    const os = await import('node:os');
    const path = await import('node:path');
    const { getPackageJson } = await import('../src/semver-bump/semver-operations.js');
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'semver-bom-'));
    try {
      await fs.writeFile(
        path.join(dir, 'package.json'),
        `\uFEFF${JSON.stringify({ name: 'demo', version: '1.2.3' })}`,
        'utf8',
      );
      expect((await getPackageJson(dir))?.version).toBe('1.2.3');
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});
