import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type { SyncCategory } from '@wrongstack/contracts/types/config';
import { describe, expect, it, vi } from 'vitest';
import { CloudSync } from '../../src/storage/cloud-sync.js';
import type { WstackPaths } from '../../src/utils/wstack-paths.js';
import { mockSyncConfig, withTempDir } from './cloud-sync-fixture.js';

describe('CloudSync', () => {
  describe('directory traversal safety', () => {
    it('does not upload a category whose root is a symlink', async ({ skip }) => {
      await withTempDir(async (dir, mockPaths) => {
        const outsidePrompts = path.join(dir, 'outside-prompts');
        const promptsLink = path.join(dir, 'prompts-link');
        await fs.mkdir(outsidePrompts, { recursive: true });
        await fs.writeFile(path.join(outsidePrompts, 'secret.txt'), 'secret outside the profile');
        try {
          await fs.symlink(outsidePrompts, promptsLink, 'junction');
        } catch (err) {
          if ((err as NodeJS.ErrnoException).code === 'EPERM') {
            skip('symlink creation is not permitted on this platform');
            return;
          }
          throw err;
        }
        const paths = { ...mockPaths, configDir: dir, globalPrompts: promptsLink } as WstackPaths;
        const sync = new CloudSync(
          paths,
          () => ({ ...mockSyncConfig, repo: 'testuser/testrepo', categories: ['prompts'] }),
          vi.fn(),
        );

        const tree = await (
          sync as unknown as {
            buildLocalTree(categories: SyncCategory[]): Promise<{
              treeEntries: Array<{ path: string; content: string; mode: string }>;
            }>;
          }
        ).buildLocalTree(['prompts']);

        expect(tree.treeEntries).toEqual([]);
      });
    });

    it('does not upload files reached through symlinks', async ({ skip }) => {
      await withTempDir(async (dir, mockPaths) => {
        const promptsPath = path.join(dir, 'prompts');
        const outsidePath = path.join(dir, 'outside.txt');
        await fs.mkdir(promptsPath, { recursive: true });
        await fs.writeFile(outsidePath, 'secret outside the profile');
        try {
          await fs.symlink(outsidePath, path.join(promptsPath, 'outside-link.txt'));
        } catch (err) {
          if ((err as NodeJS.ErrnoException).code === 'EPERM') {
            skip('symlink creation is not permitted on this platform');
            return;
          }
          throw err;
        }
        const paths = { ...mockPaths, configDir: dir, globalPrompts: promptsPath } as WstackPaths;
        const sync = new CloudSync(
          paths,
          () => ({ ...mockSyncConfig, repo: 'testuser/testrepo', categories: ['prompts'] }),
          vi.fn(),
        );

        const tree = await (
          sync as unknown as {
            buildLocalTree(categories: SyncCategory[]): Promise<{
              treeEntries: Array<{ path: string; content: string; mode: string }>;
            }>;
          }
        ).buildLocalTree(['prompts']);

        expect(tree.treeEntries).toEqual([]);
      });
    });
  });

  describe('pull() path safety', () => {
    it('rejects a symlinked category root before downloading the blob', async ({ skip }) => {
      await withTempDir(async (dir, mockPaths) => {
        const outsideSkills = path.join(dir, 'outside-skills');
        const skillsLink = path.join(dir, 'skills-link');
        await fs.mkdir(outsideSkills, { recursive: true });
        try {
          await fs.symlink(outsideSkills, skillsLink, 'junction');
        } catch (err) {
          if ((err as NodeJS.ErrnoException).code === 'EPERM') {
            skip('symlink creation is not permitted on this platform');
            return;
          }
          throw err;
        }
        const sync = new CloudSync(
          { ...mockPaths, globalRoot: dir, globalSkills: skillsLink } as WstackPaths,
          () => ({ ...mockSyncConfig, repo: 'testuser/testrepo', categories: ['skills'] }),
          vi.fn(),
        );
        vi.spyOn(sync, 'getRef' as keyof CloudSync).mockResolvedValue({
          object: { sha: 'commit' },
        } as never);
        vi.spyOn(sync, 'getCommit' as keyof CloudSync).mockResolvedValue({
          tree: { sha: 'tree' },
        } as never);
        vi.spyOn(sync, 'getTreeEntries' as keyof CloudSync).mockResolvedValue([
          { path: 'data/skills/a.txt', sha: 'blob', type: 'blob' },
        ] as never);
        const getBlob = vi
          .spyOn(sync, 'getBlob' as keyof CloudSync)
          .mockResolvedValue(Buffer.from('owned').toString('base64') as never);

        await expect(sync.pull('fake-token')).rejects.toThrow(/symlink/i);
        expect(getBlob).not.toHaveBeenCalled();
        await expect(fs.readFile(path.join(outsideSkills, 'a.txt'), 'utf8')).rejects.toThrow();
      });
    });

    it('rejects an existing symlink destination before downloading the blob', async ({ skip }) => {
      await withTempDir(async (dir, mockPaths) => {
        const skillsPath = path.join(dir, 'skills');
        const outsideFile = path.join(dir, 'outside.txt');
        await fs.mkdir(skillsPath, { recursive: true });
        await fs.writeFile(outsideFile, 'safe');
        try {
          await fs.symlink(outsideFile, path.join(skillsPath, 'a.txt'));
        } catch (err) {
          if ((err as NodeJS.ErrnoException).code === 'EPERM') {
            skip('symlink creation is not permitted on this platform');
            return;
          }
          throw err;
        }
        const sync = new CloudSync(
          { ...mockPaths, globalRoot: dir, globalSkills: skillsPath } as WstackPaths,
          () => ({ ...mockSyncConfig, repo: 'testuser/testrepo', categories: ['skills'] }),
          vi.fn(),
        );
        vi.spyOn(sync, 'getRef' as keyof CloudSync).mockResolvedValue({
          object: { sha: 'commit' },
        } as never);
        vi.spyOn(sync, 'getCommit' as keyof CloudSync).mockResolvedValue({
          tree: { sha: 'tree' },
        } as never);
        vi.spyOn(sync, 'getTreeEntries' as keyof CloudSync).mockResolvedValue([
          { path: 'data/skills/a.txt', sha: 'blob', type: 'blob' },
        ] as never);
        const getBlob = vi
          .spyOn(sync, 'getBlob' as keyof CloudSync)
          .mockResolvedValue(Buffer.from('owned').toString('base64') as never);

        await expect(sync.pull('fake-token')).rejects.toThrow(/symlink/i);
        expect(getBlob).not.toHaveBeenCalled();
        expect(await fs.readFile(outsideFile, 'utf8')).toBe('safe');
      });
    });

    it('rejects backslash traversal that reaches the final containment guard', async () => {
      await withTempDir(async (dir, mockPaths) => {
        const paths: WstackPaths = {
          ...mockPaths,
          globalRoot: dir,
          globalSkills: path.join(dir, 'skills'),
        };
        const sync = new CloudSync(
          paths,
          () => ({ ...mockSyncConfig, repo: 'testuser/testrepo', categories: ['skills'] }),
          vi.fn(),
        );

        vi.spyOn(sync, 'getRef' as keyof CloudSync).mockResolvedValue({
          object: { sha: 'commit' },
        } as never);
        vi.spyOn(sync, 'getCommit' as keyof CloudSync).mockResolvedValue({
          tree: { sha: 'tree' },
        } as never);
        vi.spyOn(sync, 'getTreeEntries' as keyof CloudSync).mockResolvedValue([
          { path: 'data/skills/..\\escape.txt', sha: 'blob', type: 'blob' },
        ] as never);

        await expect(sync.pull('fake-token')).rejects.toThrow(
          /outside category root|path traversal/i,
        );
      });
    });

    it('rejects remote tree paths that escape a directory-backed category root', async () => {
      await withTempDir(async (dir, mockPaths) => {
        const paths: WstackPaths = {
          ...mockPaths,
          globalRoot: dir,
          globalConfig: path.join(dir, 'config.json'),
          globalSkills: path.join(dir, 'skills'),
        };
        const sync = new CloudSync(
          paths,
          () => ({ ...mockSyncConfig, repo: 'testuser/testrepo', categories: ['skills'] }),
          vi.fn(),
        );

        vi.spyOn(sync, 'getRef' as keyof CloudSync).mockResolvedValue({
          object: { sha: 'commit' },
        } as never);
        vi.spyOn(sync, 'getCommit' as keyof CloudSync).mockResolvedValue({
          tree: { sha: 'tree' },
        } as never);
        vi.spyOn(sync, 'getTreeEntries' as keyof CloudSync).mockResolvedValue([
          { path: 'data/skills/../../config.json', sha: 'blob', type: 'blob' },
        ] as never);
        vi.spyOn(sync, 'getBlob' as keyof CloudSync).mockResolvedValue(
          Buffer.from('owned').toString('base64') as never,
        );

        await expect(sync.pull('fake-token')).rejects.toThrow(/path traversal/i);
        await expect(fs.readFile(path.join(dir, 'config.json'), 'utf8')).rejects.toThrow();
      });
    });

    it('rejects nested remote paths for file-backed categories', async () => {
      await withTempDir(async (dir, mockPaths) => {
        const paths: WstackPaths = {
          ...mockPaths,
          globalRoot: dir,
          globalConfig: path.join(dir, 'config.json'),
        };
        const sync = new CloudSync(
          paths,
          () => ({ ...mockSyncConfig, repo: 'testuser/testrepo', categories: ['settings'] }),
          vi.fn(),
        );

        vi.spyOn(sync, 'getRef' as keyof CloudSync).mockResolvedValue({
          object: { sha: 'commit' },
        } as never);
        vi.spyOn(sync, 'getCommit' as keyof CloudSync).mockResolvedValue({
          tree: { sha: 'tree' },
        } as never);
        vi.spyOn(sync, 'getTreeEntries' as keyof CloudSync).mockResolvedValue([
          { path: 'data/settings/nested/config.json', sha: 'blob', type: 'blob' },
        ] as never);

        await expect(sync.pull('fake-token')).rejects.toThrow(/file category/i);
      });
    });
  });

  describe('history push', () => {
    it('drops prompt-history lines that carry a recognisable credential', async () => {
      // The history file is pushed verbatim to the sync repo; a pasted key in
      // it (written before the REPL filtered its own file) used to leave the
      // machine.
      await withTempDir(async (dir, mockPaths) => {
        const historyFile = path.join(dir, 'history');
        await fs.writeFile(
          historyFile,
          [
            'fix the token refresh bug',
            'export OPENAI_API_KEY=sk-live-4f9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c',
            'add an API key field to settings',
          ].join('\n'),
        );
        const sync = new CloudSync(
          { ...mockPaths, globalRoot: dir, configDir: dir, historyFile },
          () => null,
          vi.fn(),
        ) as unknown as {
          buildLocalTree(
            categories: SyncCategory[],
          ): Promise<{ treeEntries: Array<{ path: string; content: string }> }>;
        };
        const { treeEntries } = await sync.buildLocalTree(['history']);
        const pushed = treeEntries.find((entry) => entry.path === 'data/history')?.content;
        expect(pushed).toBe('fix the token refresh bug\nadd an API key field to settings');
      });
    });

    it('strips UTF-8 BOM in CloudSync.loadState (F494)', async () => {
      await withTempDir(async (dir, mockPaths) => {
        await fs.writeFile(
          path.join(dir, 'sync-state.json'),
          `\uFEFF${JSON.stringify({ lastSyncedAt: new Date().toISOString(), localRev: 'r1', remoteRev: 'r1', gistId: 'g1' })}`,
          'utf8',
        );
        const sync = new CloudSync(
          { ...mockPaths, globalRoot: dir, configDir: dir },
          () => ({
            enabled: true,
            repo: 'owner/repo',
            githubToken: 'test-token',
            categories: ['prompts'],
          }),
          vi.fn(),
        );
        await sync.loadState();
        expect(await sync.status()).not.toContain('never');
      });
    });
  });
});
