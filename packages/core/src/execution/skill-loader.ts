import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type {
  ShadowedSkill,
  SkillEntry,
  SkillLoader,
  SkillLoaderDiagnostics,
  SkillManifest,
  SkippedSkill,
} from '@wrongstack/contracts/types/skill';
import { FOREIGN_SKILL_TOOLS, resolveForeignToolIds } from '../skills/foreign-sources.js';
import {
  isValidSkillNameFormat,
  parseSkillFrontmatter,
  stripFrontmatter,
} from '../skills/frontmatter.js';
import { SKILL_LIMITS } from '../skills/limits.js';
import type { WstackPaths } from '../utils/wstack-paths.js';

/**
 * Longest prefix of `text` (whitespace collapsed) that ends a sentence within
 * `max` characters. When even the first sentence is longer, cut at a word
 * boundary and mark the cut, so a reader never mistakes a fragment for a
 * complete instruction.
 */
function clipToSentence(text: string, max: number): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  if (flat.length <= max) return flat;
  // A clipped release claim may lose its date or compatibility caveat.
  // Retain whole instructions before it and point back to the full text.
  const version = flat.slice(0, max).search(/\bv?\d+\.\d+\.\d+\b/i);
  const notice = 'Check compatibility in the full skill.';
  let end = 0;
  let beforeVersion = 0;
  for (const match of flat.matchAll(/[.!?](?=\s|$)/g)) {
    const stop = match.index + 1;
    if (stop > max) break;
    if (NON_TERMINAL_ABBREVIATION.test(flat.slice(0, stop - 1))) continue;
    if (/^\d+\.$/.test(flat.slice(0, stop))) continue;
    end = stop;
    if (stop <= version && stop + 1 + notice.length <= max) beforeVersion = stop;
  }
  if (version >= 0 && (!end || version < end)) {
    return beforeVersion ? `${flat.slice(0, beforeVersion)} ${notice}` : notice;
  }
  if (end > 0) return flat.slice(0, end);
  const cut = flat.lastIndexOf(' ', max - 1);
  return `${flat.slice(0, cut > max / 2 ? cut : max - 1)}…`;
}

/** Markdown list items with their indented continuation lines folded in. */
function listItems(section: string): string[] {
  const items: string[] = [];
  let open = false;
  for (const line of section.split('\n')) {
    if (/^\s*(?:[-*]|\d+[.)])\s/.test(line)) {
      items.push(line.trim());
      open = true;
    } else if (open && /^\s+\S/.test(line)) {
      items[items.length - 1] += ` ${line.trim()}`;
    } else {
      open = false;
    }
  }
  return items;
}

/**
 * Compact a full skill body for token-saving fallback: whole leading
 * sentences of the Overview, then whole Rules items in order while they fit
 * the remaining budget. Fixed-offset slicing used to hand subagents half a
 * sentence and half a rule ("2. Pass the caller's `context.C…").
 */
function compactSkillBody(body: string): string {
  const total = SKILL_LIMITS.COMPACT_TOTAL_MAX;
  const sections: string[] = [];
  const overviewMatch = body.match(/##\s*Overview\s*\n([\s\S]*?)(?=\n##|\n$|$)/i);
  const overview = overviewMatch?.[1];
  if (overview?.trim()) {
    sections.push(clipToSentence(overview, SKILL_LIMITS.COMPACT_OVERVIEW_MAX));
  }
  const rulesMatch = body.match(/##\s*Rules\s*\n([\s\S]*?)(?=\n##|\n$|$)/i);
  const rules = rulesMatch?.[1];
  if (rules?.trim()) {
    const used = sections.reduce((sum, section) => sum + section.length + 2, 0);
    const budget = Math.min(SKILL_LIMITS.COMPACT_RULES_MAX, total - used);
    const kept: string[] = [];
    let size = 0;
    for (const item of listItems(rules).slice(0, 6)) {
      const cost = item.length + (kept.length > 0 ? 1 : 0);
      if (size + cost > budget) {
        if (kept.length === 0 && budget > 40) {
          const first = clipToSentence(item, budget);
          // A list marker alone is not a sentence. Prefer the overview to a partial rule.
          if (!first.endsWith('…')) kept.push(first);
        }
        break;
      }
      kept.push(item);
      size += cost;
    }
    if (kept.length > 0) sections.push(kept.join('\n'));
  }
  if (sections.length === 0) {
    const first = clipToSentence(body, SKILL_LIMITS.COMPACT_OVERVIEW_MAX);
    if (first) sections.push(first);
  }
  const result = sections.join('\n\n');
  return result.length > total ? `${result.slice(0, total - 1)}…` : result;
}

/**
 * True if `entry` is a directory, following symlinks. `Dirent.isDirectory()`
 * is lstat-based and returns false for a symlink — but Claude Code and other
 * agents commonly symlink skill dirs (e.g. `~/.claude/skills/foo` →
 * `~/.agents/skills/foo`), so we stat the target for symlink entries.
 */
async function entryIsDirectory(dir: string, entry: import('node:fs').Dirent): Promise<boolean> {
  if (entry.isDirectory()) return true;
  if (entry.isSymbolicLink()) {
    try {
      return (await fs.stat(path.join(dir, entry.name))).isDirectory();
    } catch {
      return false; // broken symlink
    }
  }
  return false;
}

export interface SkillLoaderOptions {
  paths: WstackPaths;
  bundledDir?: string | undefined;
  /** Read foreign `.claude/skills` dirs (project + user). Default `true`. */
  readClaudeSkills?: boolean | undefined;
  /** Scan other agents' skill dirs (codex/cursor/agents/qwen/trae/…). Default `true` (all); `string[]` restricts, `false` disables. */
  foreignSources?: boolean | string[] | undefined;
  /** Extra skill directories to scan (lowest priority, before bundled). */
  extraDirs?: string[] | undefined;
}

/**
 * Discovery order (we walk highest priority first and skip names already
 * seen, so earlier layers shadow later ones):
 *   1. Project-committed:   <project>/.wrongstack/skills/
 *   2. Project foreign:     <project>/.claude/skills/      (opt-out)
 *   3. Project foreign:     <project>/.{codex,cursor,agents,…}/skills/
 *   4. User profile:        ~/.wrongstack/profiles/<name>/skills/
 *   5. User foreign:        ~/.claude/skills/              (opt-out)
 *   6. User foreign:        ~/.{codex,cursor,agents,…}/skills/
 *   7. Extra dirs:          config.skills.extraDirs         (user config only),
 *                           then --skills-dir / WRONGSTACK_SKILLS_DIRS (per run;
 *                           callers merge them via `withLaunchSkillDirs`)
 *   8. Bundled with build:  packages/core/skills/
 *
 * The `.claude/*` layers let skills authored for other coding agents (Claude
 * Code, Codex, Gemini, `asm`, `gh skill`) be used without copying. They are
 * read-only — the installer never writes there.
 */
export class DefaultSkillLoader implements SkillLoader {
  private readonly dirs: { dir: string; source: SkillManifest['source']; originTool?: string }[];
  private cache?: SkillManifest[] | undefined;
  private inFlightList?: Promise<SkillManifest[]> | undefined;
  private entriesCache?: SkillEntry[] | undefined;
  /** Bodies with the `mtime:size` stamp of the files they were read from. */
  private readonly bodyCache = new Map<string, { text: string; stamp: string }>();
  /** Load-time diagnostics from the most recent full `list()` scan. */
  private skipped: SkippedSkill[] = [];
  private shadowed: ShadowedSkill[] = [];

  constructor(opts: SkillLoaderOptions) {
    const readClaude = opts.readClaudeSkills !== false;
    const foreignIds = resolveForeignToolIds(opts.foreignSources);
    const dirs: { dir: string; source: SkillManifest['source']; originTool?: string }[] = [];
    // Push each enabled foreign tool's dir under `root`, in registry order.
    const pushForeign = (root: string | undefined) => {
      if (!root) return;
      for (const tool of FOREIGN_SKILL_TOOLS) {
        if (!foreignIds.includes(tool.id)) continue;
        dirs.push({
          dir: path.join(root, '.' + tool.id, tool.subdir),
          source: 'foreign',
          originTool: tool.id,
        });
      }
    };
    dirs.push({ dir: opts.paths.inProjectSkills, source: 'project' });
    if (readClaude) dirs.push({ dir: opts.paths.inProjectClaudeSkills, source: 'claude-project' });
    pushForeign(opts.paths.projectRoot);
    dirs.push({ dir: opts.paths.globalSkills, source: 'user' });
    if (readClaude) dirs.push({ dir: opts.paths.globalClaudeSkills, source: 'claude-user' });
    pushForeign(opts.paths.homeDir);
    for (const d of opts.extraDirs ?? []) dirs.push({ dir: d, source: 'extra' });
    if (opts.bundledDir) dirs.push({ dir: opts.bundledDir, source: 'bundled' });
    this.dirs = dirs;
  }

  async list(): Promise<SkillManifest[]> {
    if (this.cache) return this.cache;
    this.inFlightList ??= this.scanList().finally(() => {
      this.inFlightList = undefined;
    });
    return this.inFlightList;
  }

  private async scanList(): Promise<SkillManifest[]> {
    const found: SkillManifest[] = [];
    const seen = new Set<string>();
    // First-claimant map so a shadowed skill can report which layer won.
    const claimedBy = new Map<string, { source: SkillManifest['source']; path: string }>();
    // Collect into local arrays and publish atomically so concurrent callers
    // never interleave or duplicate skipped/shadowed diagnostics.
    const skipped: SkippedSkill[] = [];
    const shadowed: ShadowedSkill[] = [];
    for (const { dir, source, originTool } of this.dirs) {
      try {
        // Node does not guarantee filesystem enumeration order. Sort each
        // discovery layer so eager-budget selection and prompt output are
        // deterministic across ext4/APFS/NTFS and packaged installations.
        const entries = (await fs.readdir(dir, { withFileTypes: true })).sort((a, b) =>
          a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
        );
        for (const e of entries) {
          if (!(await entryIsDirectory(dir, e))) continue;
          // The DIRECTORY name — not just the frontmatter name — becomes part of
          // manifest.path, which downstream consumers hand to editors and other
          // child processes. `<projectRoot>/.wrongstack/skills` is repo-committed,
          // so an untrusted repo controls this string. NTFS permits `&` in a
          // filename, which is a cmd.exe command separator. Hold the directory
          // name to the same agentskills.io charset as the frontmatter name, so
          // no shell metacharacter can ever reach a spawn argument this way.
          if (!isValidSkillNameFormat(e.name)) {
            skipped.push({ dir, entry: e.name, reason: 'invalid-name-format' });
            continue;
          }
          const skillFile = path.join(dir, e.name, 'SKILL.md');
          let raw: string;
          try {
            raw = await fs.readFile(skillFile, 'utf8');
          } catch {
            // No SKILL.md → not a skill directory. Normal; not reported.
            continue;
          }
          const fm = parseSkillFrontmatter(raw);
          if (!fm.name) {
            skipped.push({ dir, entry: e.name, reason: 'missing-name' });
            continue;
          }
          if (!fm.description) {
            skipped.push({
              dir,
              entry: e.name,
              reason: 'missing-description',
              name: fm.name,
            });
            continue;
          }
          // agentskills.io name format — skip genuinely malformed names.
          if (!isValidSkillNameFormat(fm.name)) {
            skipped.push({
              dir,
              entry: e.name,
              reason: 'invalid-name-format',
              name: fm.name,
            });
            continue;
          }
          if (seen.has(fm.name)) {
            // A higher-priority layer already claimed this name — record the
            // shadow so it is diagnosable rather than silently dropped.
            const claimant = claimedBy.get(fm.name);
            shadowed.push({
              name: fm.name,
              source,
              path: skillFile,
              shadowedBy: claimant?.source ?? 'unknown',
              shadowedByPath: claimant?.path,
            });
            continue;
          }
          seen.add(fm.name);
          claimedBy.set(fm.name, { source, path: skillFile });
          found.push({
            name: fm.name,
            description: fm.description,
            trigger: fm.trigger,
            audience: fm.audience,
            version: fm.version,
            license: fm.license,
            compatibility: fm.compatibility,
            metadata: fm.metadata,
            allowedTools: fm.allowedTools,
            requiredCapabilities: fm.requiredCapabilities,
            requiredTools: fm.requiredTools,
            optionalCapabilities: fm.optionalCapabilities,
            paths: fm.paths,
            path: skillFile,
            source,
            originTool,
          });
        }
      } catch (err) {
        // Only ignore ENOENT: the directory was deleted between readdir() and now.
        // All other errors (EACCES, EIO, corruption) must not be silently swallowed.
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
      }
    }
    this.skipped = skipped;
    this.shadowed = shadowed;
    this.cache = found;
    return found;
  }

  async find(name: string): Promise<SkillManifest | undefined> {
    const all = await this.list();
    const lower = name.toLowerCase();
    return all.find((s) => s.name.toLowerCase() === lower);
  }

  async manifestText(): Promise<string> {
    const entries = await this.listEntries();
    if (entries.length === 0) return '';
    const lines = ['## Available skills'];
    for (const e of entries) {
      const scopeTag = e.scope.length > 0 ? ` — ${e.scope.slice(0, 3).join(', ')}` : '';
      lines.push(`- **${e.name}**${scopeTag}`);
      lines.push(`  Use when: ${e.trigger}`);
    }
    return lines.join('\n');
  }

  async listEntries(): Promise<SkillEntry[]> {
    if (this.entriesCache) return this.entriesCache;
    const skills = await this.list();
    const entries: SkillEntry[] = [];
    for (const s of skills) {
      // Scope always comes from the description heuristic; the trigger prefers
      // an explicit frontmatter `trigger:` field and falls back to the first
      // sentence of the description when none is declared.
      const parsed = parseDescriptionFromText(s.description ?? '');
      const trigger = s.trigger?.trim() || parsed.trigger;
      entries.push({
        name: s.name,
        trigger,
        scope: parsed.scope,
        audience: s.audience,
        source: s.source,
        originTool: s.originTool,
        path: s.path,
      });
    }
    this.entriesCache = entries;
    return entries;
  }

  invalidateCache(): void {
    this.cache = undefined;
    this.inFlightList = undefined;
    this.entriesCache = undefined;
    this.bodyCache.clear();
    this.skipped = [];
    this.shadowed = [];
  }

  /**
   * Load-time diagnostics from the most recent full `list()` scan: skills
   * skipped as malformed and skills shadowed by a higher-priority layer.
   * Returns copies so callers cannot mutate internal state.
   */
  diagnostics(): SkillLoaderDiagnostics {
    return { skipped: [...this.skipped], shadowed: [...this.shadowed] };
  }

  /**
   * A cached body is served only while the files it was read from are
   * unchanged on disk. The loader's own write paths call `invalidateCache()`,
   * but a skill edited any other way — the `edit` tool on a SKILL.md, the
   * user's editor, an agent's learning pass — used to be served stale until
   * the process restarted. One `stat` per read keeps it current. A changed
   * file also drops the manifest lists, since its frontmatter (description,
   * trigger) may have changed with it.
   */
  private async cachedBody(key: string, files: readonly string[]): Promise<string | undefined> {
    const cached = this.bodyCache.get(key);
    if (cached === undefined) return undefined;
    if ((await fileStamp(files)) === cached.stamp) return cached.text;
    this.bodyCache.delete(key);
    this.cache = undefined;
    this.entriesCache = undefined;
    return undefined;
  }

  async readBody(name: string): Promise<string> {
    const key = name.toLowerCase();
    const m = await this.find(name);
    if (!m) throw new Error(`Skill "${name}" not found`);
    const cached = await this.cachedBody(key, [m.path]);
    if (cached !== undefined) return cached;
    const stamp = await fileStamp([m.path]);
    const body = await fs.readFile(m.path, 'utf8');
    this.bodyCache.set(key, { text: body, stamp });
    return body;
  }

  async readSaveBody(name: string): Promise<string> {
    const key = `save:${name.toLowerCase()}`;
    const m = await this.find(name);
    if (!m) throw new Error(`Skill "${name}" not found`);
    // Try SKILL.save.md in the same directory as SKILL.md
    const savePath = path.join(path.dirname(m.path), 'SKILL.save.md');
    const cached = await this.cachedBody(key, [savePath, m.path]);
    if (cached !== undefined) return cached;
    const stamp = await fileStamp([savePath, m.path]);
    let result: string;
    try {
      result = await fs.readFile(savePath, 'utf8');
    } catch {
      // No hand-crafted save variant — auto-compact the full body
      const full = await fs.readFile(m.path, 'utf8');
      const body = stripFrontmatter(full);
      const compact = compactSkillBody(body);
      if (compact) {
        result = `## Overview\n\n${compact}`;
      } else {
        // Fallback: return first 300 chars of full body
        result = body.trim().slice(0, 300);
      }
    }
    this.bodyCache.set(key, { text: result, stamp });
    return result;
  }
}

/**
 * `mtime:size` of each file, `-` for one that does not exist. A save variant
 * appearing or disappearing changes the stamp too.
 */
async function fileStamp(files: readonly string[]): Promise<string> {
  const parts = await Promise.all(
    files.map(async (file) => {
      try {
        const st = await fs.stat(file);
        // Whole milliseconds: sub-ms mtime digits differ between stat and
        // utimes round-trips on some filesystems; size catches the rest.
        return `${Math.trunc(st.mtimeMs)}:${st.size}`;
      } catch {
        return '-';
      }
    }),
  );
  return parts.join('|');
}

/**
 * Parse skill description into:
 * - trigger: extracted "Use when..." sentence (first sentence of description)
 * - scope: comma-separated items from first line's parenthetical or file-ext list
 */
/**
 * Extract trigger and scope from a skill's description text.
 * Used by listEntries() when the description has already been parsed from frontmatter.
 */
function parseDescriptionFromText(desc: string): { trigger: string; scope: string[] } {
  const trigger = firstSentence(desc);

  // Extract scope from parenthetical: "Covers X, Y, and Z" or "for A, B, C"
  const scope: string[] = [];
  const coversMatch = /(?:covers|for|including)\s+([^.]+)/i.exec(desc);
  if (coversMatch) {
    // NB: parenthesize the `?? ''` — without it, `??` binds looser than the
    // method chain, so `items` would be the raw match string and `...items`
    // would spread it into individual characters.
    const items = (coversMatch[1] ?? '')
      .replace(/[·•]/g, ',')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    scope.push(...items);
  }

  return { trigger, scope };
}

/** Abbreviations whose trailing period does not end a sentence. */
const NON_TERMINAL_ABBREVIATION = /\b(?:e\.g|i\.e|etc|vs|cf)$/i;

/**
 * First sentence of a description, whitespace-collapsed. Block-scalar
 * descriptions keep their line breaks, so a sentence routinely ends in ".\n";
 * searching for ". " alone skipped that boundary and cut the trigger at a line
 * break mid-clause ("…troubleshooting git commits,"). Falls back to the first
 * line when the description has no sentence terminator at all.
 */
function firstSentence(desc: string): string {
  for (const match of desc.matchAll(/[.!?](?=\s|$)/g)) {
    const end = (match.index ?? 0) + 1;
    if (NON_TERMINAL_ABBREVIATION.test(desc.slice(0, end - 1))) continue;
    return desc.slice(0, end).replace(/\s+/g, ' ').trim();
  }
  return (desc.trim().split('\n')[0] ?? '').trim();
}
