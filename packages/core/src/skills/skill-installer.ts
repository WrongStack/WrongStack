import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { ERROR_CODES, FsError, WrongStackError } from '@wrongstack/contracts/types/errors';
import type { SkillLoader } from '@wrongstack/contracts/types/skill';
import { withFileLock } from '../utils/atomic-write.js';
import { toErrorMessage } from '../utils/error.js';
import { expectDefined } from '../utils/expect-defined.js';
import { isValidSkillNameFormat, parseSkillFrontmatter } from './frontmatter.js';
import { downloadGitHubTarball, parseSkillRef } from './github-fetcher.js';
import { type InstalledSkillEntry, SkillManifestStore } from './manifest-store.js';
import { collectSkillFiles, entryIsDirectory, replaceSkillDirectories } from './skill-files.js';
import { assertSkillDestination, skillContentHash } from './skill-integrity.js';

/**
 * Containment check for an extracted archive entry.
 *
 * WS-053: the call sites used a bare `resolved.startsWith(path.resolve(destDir))`,
 * which also accepts a *sibling* whose name merely shares the prefix —
 * `skills/foo` would admit a write to `skills/foo-evil`. Appending the platform
 * separator (and allowing the directory itself) closes that.
 */
function isInside(resolved: string, destDir: string): boolean {
  const root = path.resolve(destDir);
  return resolved === root || resolved.startsWith(root + path.sep);
}

import { githubDirectAdapter } from './registry/github-direct-adapter.js';
import type {
  RegistrySearchOptions,
  RegistrySearchResult,
  RegistrySkillSummary,
  SkillRegistryAdapter,
} from './registry/registry-adapter.js';
import { createSkillsShAdapter } from './registry/skills-sh-adapter.js';

// Explicit registry IDs resolve locally. Do not opt default hosts into network searches.
const defaultInstallAdapters = [githubDirectAdapter, createSkillsShAdapter()];

export interface SkillInstallerOptions {
  /** Path to the profile manifest file (profiles/<name>/installed-skills.json) */
  manifestPath: string;
  /** Path to project-level skills dir (<project>/.wrongstack/skills/) */
  projectSkillsDir: string;
  /** Path to profile skills dir (~/.wrongstack/profiles/<name>/skills/) */
  globalSkillsDir: string;
  /** Current project hash (for manifest tracking) */
  projectHash: string;
  /** Skill loader — cache will be invalidated after mutations */
  skillLoader?: SkillLoader | undefined;
  /** Logger for status messages */
  log?: ((msg: string) => void) | undefined;
  /**
   * Skill registries used to resolve `<adapterId>:<registryId>` refs and to
   * serve /skill-search. By default, GitHub and skills.sh install refs are
   * supported, but marketplace search requires explicit configuration.
   */
  registryAdapters?: SkillRegistryAdapter[] | undefined;
}

export interface InstallResult {
  name: string;
  path: string;
  scope: 'project' | 'user';
  source: string;
  ref: string;
  skillCount: number;
}

export interface UpdateResult {
  updated: Array<{ name: string; oldRef: string; newRef: string }>;
  unchanged: string[];
  /** Local imports have no GitHub revision to compare. */
  unchecked?: Array<{ name: string; scope: InstalledSkillEntry['scope'] }>;
  errors: Array<{ name: string; error: string }>;
}

type InstallOptions = { global?: boolean | undefined; only?: readonly string[] | undefined };
type ImportOptions = { global?: boolean | undefined; link?: boolean | undefined };
type SkillPackage = { name: string; baseDir: string; files: string[]; folderOnly?: true };
type UpdateCheck = Omit<UpdateResult, 'updated'> & {
  available: Array<UpdateResult['updated'][number] & { scope: InstalledSkillEntry['scope'] }>;
};

export class SkillInstaller {
  private readonly opts: SkillInstallerOptions;
  private readonly manifest: SkillManifestStore;
  private readonly adapters: SkillRegistryAdapter[];

  constructor(opts: SkillInstallerOptions) {
    this.opts = opts;
    this.manifest = new SkillManifestStore(opts.manifestPath);
    this.adapters = opts.registryAdapters?.length ? opts.registryAdapters : [githubDirectAdapter];
  }

  /**
   * Install skills from a skill reference.
   *
   * Accepts two ref formats:
   *   - `user/repo[@ref]`               — direct GitHub install (original path)
   *   - `<adapterId>:<registryId>`      — registry-resolved (e.g.
   *                                       `skills.sh:owner/repo@v1`); the
   *                                       adapter resolves it to a `user/repo`
   *                                       ref and the install proceeds as above.
   *
   * Supports both single-skill repos (SKILL.md at root) and multi-skill repos
   * (skills/ subdirectory). The manifest records the GitHub source as
   * `github:owner/repo` (so `/skill-update` keeps working) plus the originating
   * registry in `registryFrom` when the install came through a registry.
   */
  async install(
    refInput: string,
    /** `only`: restrict to these skill names (update keeps the user's selection). */
    opts?: InstallOptions,
  ): Promise<InstallResult[]> {
    return this.installFromRef(refInput, opts, 'apply');
  }

  previewInstall(refInput: string, opts?: InstallOptions): Promise<InstallResult[]> {
    return this.installFromRef(refInput, opts, 'preview');
  }

  private async installFromRef(
    refInput: string,
    opts: InstallOptions | undefined,
    mode: 'preview' | 'apply',
  ): Promise<InstallResult[]> {
    const resolved = this.resolveRef(refInput);
    const parsed = parseSkillRef(resolved.installRef);
    const scope: 'project' | 'user' = opts?.global ? 'user' : 'project';
    const source = `github:${parsed.owner}/${parsed.repo}`;

    this.opts.log?.(
      resolved.fromRegistry
        ? `Resolving ${refInput} → ${resolved.installRef} (${resolved.adapterId}), downloading...`
        : `Downloading ${parsed.owner}/${parsed.repo}@${parsed.ref}...`,
    );

    const { tempDir } = await downloadGitHubTarball(parsed);

    try {
      // Detect skill structure
      const detected = await this.detectSkills(tempDir, parsed.skillName, parsed.folderOnly);
      if (parsed.folderOnly && !detected.length) {
        throw new Error('Expected a matching SKILL.md in skills/' + parsed.skillName);
      }
      const skills = detected.filter(
        (skill) =>
          (!parsed.skillName || skill.name === parsed.skillName) &&
          (!opts?.only || opts.only.includes(skill.name)),
      );

      if (skills.length === 0) {
        throw new WrongStackError({
          message:
            'No skills found in repository. Expected SKILL.md at root or skills/ subdirectory.',
          code: ERROR_CODES.VALIDATION_ERROR,
          subsystem: 'general',
          context: { owner: parsed.owner, repo: parsed.repo, ref: parsed.ref },
        });
      }

      const registryFrom = resolved.fromRegistry
        ? { adapterId: resolved.adapterId, registryId: resolved.registryId }
        : undefined;
      // Await before releasing the temporary download in finally.
      return await this.processPackages(skills, scope, source, parsed.ref, { registryFrom, mode });
    } finally {
      // Clean up temp directory
      await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
    }
  }

  /**
   * Import skills from a local directory (e.g. `.claude/skills`) into the
   * project or user skills dir, optionally as symlinks. Used by `/skill-import`
   * to take ownership of foreign skills so they can be edited/committed.
   * Each direct subdirectory containing a valid `SKILL.md` is copied verbatim.
   */
  async importFromDir(srcDir: string, opts?: ImportOptions): Promise<InstallResult[]> {
    return this.importDirectory(srcDir, opts, 'apply');
  }

  previewImport(srcDir: string, opts?: ImportOptions): Promise<InstallResult[]> {
    return this.importDirectory(srcDir, opts, 'preview');
  }

  private async importDirectory(
    srcDir: string,
    opts: ImportOptions | undefined,
    mode: 'preview' | 'apply',
  ): Promise<InstallResult[]> {
    const scope: 'project' | 'user' = opts?.global ? 'user' : 'project';
    const targetDir = scope === 'project' ? this.opts.projectSkillsDir : this.opts.globalSkillsDir;
    let entries: import('node:fs').Dirent[];
    try {
      entries = await fs.readdir(srcDir, { withFileTypes: true });
    } catch {
      throw new WrongStackError({
        message: `Source directory not found or not readable: ${srcDir}`,
        code: ERROR_CODES.VALIDATION_ERROR,
        subsystem: 'general',
        context: { srcDir },
      });
    }

    const skills: SkillPackage[] = [];
    for (const e of entries) {
      if (!(await entryIsDirectory(srcDir, e))) continue;
      const skillMdPath = path.join(srcDir, e.name, 'SKILL.md');
      let content: string;
      try {
        content = await fs.readFile(skillMdPath, 'utf8');
      } catch {
        continue; // subdirectory without a SKILL.md — not a skill
      }
      const fm = parseSkillFrontmatter(content);
      if (!fm.name || !fm.description || !isValidSkillNameFormat(fm.name)) continue;

      const srcSkillDir = path.join(srcDir, e.name);
      const files = await collectFiles(srcSkillDir, srcSkillDir);
      const destDir = path.join(targetDir, fm.name);
      if (path.resolve(destDir) === path.resolve(srcSkillDir))
        throw new Error('Cannot import a skill onto itself');
      skills.push({ name: fm.name, baseDir: srcSkillDir, files });
    }
    return this.processPackages(skills, scope, 'import:' + path.resolve(srcDir), '-', {
      link: opts?.link,
      mode,
    });
  }

  private async processPackages(
    skills: readonly SkillPackage[],
    scope: InstalledSkillEntry['scope'],
    source: string,
    ref: string,
    options: {
      link?: boolean | undefined;
      registryFrom?: InstalledSkillEntry['registryFrom'];
      mode: 'apply' | 'preview';
      expected?: InstalledSkillEntry;
    },
  ): Promise<InstallResult[]> {
    if (!skills.length) return [];
    const root = scope === 'project' ? this.opts.projectSkillsDir : this.opts.globalSkillsDir;
    const targets = new Set<string>();
    for (const { name } of skills) {
      const target = path.join(root, name);
      if (targets.has(target)) throw new Error('Duplicate skill name: ' + name);
      targets.add(target);
    }
    // Preview uses the same checks, but creates neither directories nor lock files.
    const preview = options.mode === 'preview';
    if (!preview) await fs.mkdir(root, { recursive: true });
    // Apply acquires every destination in stable order before the shared manifest lock.
    const locks = preview ? [] : [...targets].sort();
    const publishLocked = async (index: number): Promise<void> => {
      const lock = locks[index];
      if (lock) return withFileLock(lock, () => publishLocked(index + 1));
      const installed = new Map(
        (await this.listInstalled()).filter((e) => e.scope === scope).map((e) => [e.name, e]),
      );
      const replacements = skills.map((skill) => {
        const current = installed.get(skill.name);
        const expected = options.expected;
        if (
          expected &&
          (!current ||
            current.ref !== expected.ref ||
            current.folderOnly !== expected.folderOnly ||
            current.contentHash !== expected.contentHash ||
            current.source !== expected.source)
        ) {
          throw new Error('Local installation changed during update: ' + skill.name);
        }
        return {
          source: skill.baseDir,
          target: path.join(root, skill.name),
          files: skill.files,
          link: options.link,
          verify: (dir: string) => assertSkillDestination(dir, source, current),
        };
      });
      for (const item of replacements) await item.verify(item.target);
      if (preview) return;
      for (const { name } of skills) {
        if (installed.has(name))
          this.opts.log?.('Overwriting existing skill "' + name + '" (' + scope + ')...');
      }
      await replaceSkillDirectories(replacements, (hashes) =>
        this.manifest.addEntries(
          skills.map((skill, i) => ({
            name: skill.name,
            scope,
            source,
            ref,
            files: skill.files,
            folderOnly: skill.folderOnly,
            contentHash: hashes[i],
            installedAt: new Date().toISOString(),
            projectHash: scope === 'project' ? this.opts.projectHash : undefined,
            registryFrom: options.registryFrom ?? installed.get(skill.name)?.registryFrom,
          })),
        ),
      );
    };
    await publishLocked(0);
    if (!preview) this.invalidateLoaderCache();
    return skills.map(({ name }) => ({
      name,
      path: path.join(root, name),
      scope,
      source,
      ref,
      skillCount: 1,
    }));
  }

  /** Compare installed packages against a temporary download. Never publish from this path. */
  async checkForUpdates(
    nameOrRef?: string,
    opts?: { global?: boolean | undefined },
  ): Promise<UpdateCheck> {
    const result: UpdateCheck = { available: [], unchanged: [], errors: [] };
    await this.visitUpdates(nameOrRef, opts?.global, result, async (entry, _skill, ref) => {
      result.available.push({
        name: entry.name,
        scope: entry.scope,
        oldRef: entry.ref,
        newRef: ref,
      });
    });
    return result;
  }

  /** Explicit apply, e.g. /skill-update. Recheck ownership at publication time. */
  async update(nameOrRef?: string, opts?: { global?: boolean | undefined }): Promise<UpdateResult> {
    const result: UpdateResult = { updated: [], unchanged: [], errors: [] };
    await this.visitUpdates(nameOrRef, opts?.global, result, async (entry, skill, ref) => {
      await this.processPackages([skill], entry.scope, entry.source, ref, {
        expected: entry,
        mode: 'apply',
      });
      result.updated.push({ name: entry.name, oldRef: entry.ref, newRef: ref });
    });
    return result;
  }

  private async visitUpdates(
    nameOrRef: string | undefined,
    global: boolean | undefined,
    result: Pick<UpdateResult, 'unchanged' | 'unchecked' | 'errors'>,
    onChange: (entry: InstalledSkillEntry, skill: SkillPackage, ref: string) => Promise<void>,
  ): Promise<void> {
    const allEntries = await this.listInstalled();
    const scopedEntries =
      global === undefined
        ? allEntries
        : allEntries.filter((e) => e.scope === (global ? 'user' : 'project'));
    let newRef: string | undefined;
    let folderOnly = false;

    let targets: InstalledSkillEntry[];
    if (nameOrRef) {
      // Check if it's a name or a ref (user/repo@ref)
      const byName = scopedEntries.filter((e) => e.name === nameOrRef);
      if (byName.length > 0) {
        targets = byName;
      } else {
        // Treat as a new ref — find matching source (and optional #skillName selector)
        try {
          const resolved = this.resolveRef(nameOrRef);
          const parsed = parseSkillRef(resolved.installRef);
          newRef = parsed.ref;
          folderOnly = parsed.folderOnly === true;
          const source = `github:${parsed.owner}/${parsed.repo}`;
          targets = scopedEntries.filter(
            (e) => e.source === source && (!parsed.skillName || e.name === parsed.skillName),
          );
          if (targets.length === 0) {
            result.errors.push({
              name: nameOrRef,
              error: `No installed skills found matching "${nameOrRef}"`,
            });
            return;
          }
        } catch {
          result.errors.push({
            name: nameOrRef,
            error: `Invalid reference: ${nameOrRef}`,
          });
          return;
        }
      }
    } else {
      targets = scopedEntries;
    }

    // Each group shares one download. Only selected, already installed names
    // participate, even when upstream has added or removed siblings.
    const groups = new Map<string, InstalledSkillEntry[]>();
    for (const entry of targets) {
      if (!entry.source.startsWith('github:')) {
        result.unchecked ??= [];
        result.unchecked.push({ name: entry.name, scope: entry.scope });
        continue;
      }
      const key = JSON.stringify([entry.source, newRef ?? entry.ref]);
      const group = groups.get(key) ?? [];
      group.push(entry);
      groups.set(key, group);
    }
    for (const entries of groups.values()) {
      const first = expectDefined(entries[0]);
      const ref = newRef ?? first.ref;
      let tempDir: string | undefined;
      try {
        const parsed = parseSkillRef(first.source.slice('github:'.length) + '@' + ref);
        ({ tempDir } = await downloadGitHubTarball(parsed));
        // A shared download may contain both name selections and exact folder links.
        const byName = entries.filter((entry) => !folderOnly && !entry.folderOnly);
        const skills = byName.length
          ? await this.detectSkills(tempDir, byName.length === 1 ? byName[0]?.name : undefined)
          : [];
        for (const entry of entries) {
          try {
            const skill =
              folderOnly || entry.folderOnly
                ? (await this.detectSkills(tempDir, entry.name, true))[0]
                : skills.find((item) => item.name === entry.name);
            if (!skill) throw new Error('Skill not found upstream: ' + entry.name);
            const root =
              entry.scope === 'project' ? this.opts.projectSkillsDir : this.opts.globalSkillsDir;
            await assertSkillDestination(path.join(root, skill.name), entry.source, entry);
            if (
              ref === entry.ref &&
              skill.folderOnly === entry.folderOnly &&
              (await skillContentHash(skill.baseDir, skill.files)) === entry.contentHash
            ) {
              result.unchanged.push(entry.name);
            } else {
              await onChange(entry, skill, ref);
            }
          } catch (error) {
            result.errors.push({ name: entry.name, error: toErrorMessage(error) });
          }
        }
      } catch (error) {
        for (const entry of entries)
          result.errors.push({ name: entry.name, error: toErrorMessage(error) });
      } finally {
        if (tempDir) await fs.rm(tempDir, { recursive: true, force: true });
      }
    }
  }

  /**
   * Uninstall a skill by name.
   */
  async uninstall(name: string, opts?: { global?: boolean | undefined }): Promise<void> {
    const scope: 'project' | 'user' = opts?.global ? 'user' : 'project';
    const skillDir = this.uninstallTarget(name, scope);
    // Use the same lock order as publish: destination, then manifest. Re-read
    // ownership inside the lock, not while another process is swapping files.
    await withFileLock(skillDir, async () => {
      const entry = (await this.listInstalled()).find((e) => e.name === name && e.scope === scope);
      if (!entry) {
        throw new WrongStackError({
          message: `Skill "${name}" is not installed${scope === 'user' ? ' (global)' : ''}.`,
          code: ERROR_CODES.VALIDATION_ERROR,
          subsystem: 'general',
          context: { skillName: name, scope },
        });
      }

      // A same-volume rename preserves local additions and links for rollback.
      // A missing directory still permits removing a stale manifest record.
      const backup = path.join(path.dirname(skillDir), '.skill-remove-' + randomUUID());
      let moved = false;
      try {
        await fs.rename(skillDir, backup);
        moved = true;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      }
      try {
        const removed = await this.manifest.removeEntry(name, scope, entry.projectHash);
        if (!removed) throw new Error('Installation changed during uninstall: ' + name);
      } catch (error) {
        if (moved) {
          try {
            await fs.rename(backup, skillDir);
          } catch (restoreError) {
            this.invalidateLoaderCache();
            throw new AggregateError(
              [error, restoreError],
              `Could not restore skill "${name}". Recover the original files from ${backup}.`,
            );
          }
        }
        throw error;
      }
      this.invalidateLoaderCache();
      // The removal is committed. A locked leftover is not a failed uninstall.
      if (moved) {
        try {
          await fs.rm(backup, { recursive: true, force: true });
        } catch (error) {
          const warning = `Uninstalled "${name}", but could not clean up ${backup}: ${toErrorMessage(error)}`;
          if (this.opts.log) this.opts.log(warning);
          else process.emitWarning(warning);
        }
      }
    });
  }

  /**
   * List all installed skills from the manifest.
   */
  async listInstalled(): Promise<InstalledSkillEntry[]> {
    this.manifest.invalidateCache();
    return (await this.manifest.listAll()).filter((entry) => this.belongsToCurrentProject(entry));
  }

  /**
   * Search across all configured registry adapters. Results from each adapter
   * are merged (deduplicated by `installRef`, adapters earlier in the list win
   * conflicts). Adapters that don't support search (e.g. github-direct)
   * contribute nothing.
   */
  async search(query: string, opts?: RegistrySearchOptions): Promise<RegistrySearchResult[]> {
    const settled = await Promise.allSettled(this.adapters.map((a) => a.search(query, opts)));
    const perAdapter: RegistrySearchResult[] = [];
    const errors: string[] = [];
    settled.forEach((s, i) => {
      if (s.status === 'fulfilled') perAdapter.push(s.value);
      else {
        const id = this.adapters[i]?.id ?? '?';
        errors.push(`${id}: ${toErrorMessage(s.reason)}`);
      }
    });
    // Surface adapter errors via the log so a single broken registry doesn't
    // silently hide results — but don't throw, since other adapters may have
    // returned useful results.
    if (errors.length > 0) {
      this.opts.log?.(`Some registries failed during search: ${errors.join('; ')}`);
      if (!perAdapter.some((block) => block.results.length > 0))
        throw new Error(`Skill registry search failed: ${errors.join('; ')}`);
    }
    return dedupeSearchResults(perAdapter);
  }

  private belongsToCurrentProject(entry: InstalledSkillEntry): boolean {
    return entry.scope === 'user' || entry.projectHash === this.opts.projectHash;
  }

  // ── Private helpers ──────────────────────────────────────────────

  /**
   * Detect skills in an extracted repository.
   * Returns an array of detected skills with their files.
   */
  private async detectSkills(
    baseDir: string,
    selectedName?: string,
    folderOnly = false,
  ): Promise<SkillPackage[]> {
    const results: SkillPackage[] = [];

    const readSkill = async (dir: string): Promise<void> => {
      const content = await fs.readFile(path.join(dir, 'SKILL.md'), 'utf8').catch((error) => {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
        throw error;
      });
      if (content === undefined) return;
      const fm = parseSkillFrontmatter(content);
      if (!fm.name || !fm.description || !isValidSkillNameFormat(fm.name)) return;
      if (selectedName && fm.name !== selectedName) return;
      results.push({
        name: fm.name,
        baseDir: dir,
        files: await collectFiles(dir, dir),
        ...(folderOnly ? { folderOnly: true as const } : {}),
      });
    };
    if (!folderOnly) await readSkill(baseDir);
    if (results.length) return results;
    const skillsDir = path.join(baseDir, 'skills');
    const entries = await fs.readdir(skillsDir, { withFileTypes: true }).catch((error) => {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw error;
    });
    for (const entry of entries)
      if (entry.isDirectory() && (!folderOnly || entry.name === selectedName))
        await readSkill(path.join(skillsDir, entry.name));

    return results;
  }

  /** Validate the destination before taking a lock or moving any files (WS-097). */
  private uninstallTarget(name: string, scope: 'project' | 'user'): string {
    const root = path.resolve(
      scope === 'project' ? this.opts.projectSkillsDir : this.opts.globalSkillsDir,
    );
    const skillDir = path.resolve(root, name);
    if (!isValidSkillNameFormat(name) || skillDir === root || !isInside(skillDir, root)) {
      throw new FsError({
        message: `Refusing to delete skill files outside the skills directory: ${name}`,
        code: ERROR_CODES.FS_DELETE_FAILED,
        path: skillDir,
        context: { reason: 'path_traversal', skillName: name, scope },
      });
    }
    return skillDir;
  }

  /**
   * Invalidate the skill loader's cache so newly installed skills appear.
   */
  private invalidateLoaderCache(): void {
    // The SkillLoader interface has a cache internally.
    // We access it via the 'any' cast to call invalidateCache if available.
    const loader = this.opts.skillLoader as never as { invalidateCache?: () => void };
    if (loader && typeof loader.invalidateCache === 'function') {
      loader.invalidateCache();
    }
  }

  /**
   * Resolve an install ref, dispatching registry-prefixed refs to the matching
   * adapter. Returns the concrete `user/repo[@ref]` install ref plus provenance
   * (which adapter resolved it, if any).
   */
  private resolveRef(refInput: string): {
    installRef: string;
    fromRegistry: boolean;
    adapterId: string;
    registryId: string;
  } {
    const trimmed = refInput.trim();
    const colonIdx = trimmed.indexOf(':');
    // A colon prefix matches `<adapterId>:<registryId>`. We require the segment
    // before the colon to be a known adapter id so plain `user/repo` refs (and
    // Windows-style `C:\...` paths that should never reach here) aren't
    // misread as registry refs.
    if (colonIdx > 0) {
      const maybeAdapterId = trimmed.slice(0, colonIdx);
      const adapters =
        this.opts.registryAdapters === undefined ? defaultInstallAdapters : this.adapters;
      const adapter = adapters.find((a) => a.id === maybeAdapterId);
      if (adapter) {
        const registryId = trimmed.slice(colonIdx + 1);
        const installRef = adapter.resolveInstallRef(registryId);
        return { installRef, fromRegistry: true, adapterId: adapter.id, registryId };
      }
    }
    return { installRef: trimmed, fromRegistry: false, adapterId: '', registryId: '' };
  }
}

// ── Utilities ──────────────────────────────────────────────────────

/**
 * Recursively collect all files in a directory (relative paths).
 */
async function collectFiles(_dir: string, baseDir: string): Promise<string[]> {
  return collectSkillFiles(baseDir);
}

/**
 * Merge per-adapter search results, deduplicating by `installRef`.
 *
 * Two adapters may index the same GitHub repo (e.g. skills.sh and a future
 * internal hub both list `obra/superpowers`). When they do, the first adapter
 * in the configured order wins — its metadata (security score, install count)
 * is the one shown, and the dedup key is the concrete `user/repo[@ref]` so a
 * ref difference still surfaces both. Per-adapter result boundaries are
 * preserved (the caller renders them grouped by adapter).
 */
function dedupeSearchResults(perAdapter: RegistrySearchResult[]): RegistrySearchResult[] {
  const seen = new Set<string>();
  const out: RegistrySearchResult[] = [];
  for (const block of perAdapter) {
    const kept: RegistrySkillSummary[] = [];
    for (const r of block.results) {
      const key = r.installRef;
      if (seen.has(key)) continue;
      seen.add(key);
      kept.push(r);
    }
    if (kept.length > 0 || block.results.length > 0) {
      out.push({ ...block, results: kept });
    }
  }
  return out;
}
