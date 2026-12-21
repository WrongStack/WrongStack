import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

/**
 * Home owns machine state, trust and session discovery. Migrated projects
 * keep durable data under the canonical checkout's ignored .wrongstack/state.
 * An untrusted checkout must never be able to opt itself in.
 */

export interface WstackPaths {
  /** ~/.wrongstack — global root. */
  globalRoot: string;
  /** Active profile name resolved from the bootstrap config. */
  profileName: string;
  /** ~/.wrongstack/profiles/<activeProfile> — active user-profile root. */
  profileDir: string;
  /** Absolute project root. */
  projectRoot: string;
  /** Home directory (~) — base for foreign tool state (~/.codex, ~/.agents, …). */
  homeDir: string;
  /**
   * ~/.wrongstack/profiles/<activeProfile> — directory for profile-scoped
   * user state (mode.json, statusline.json, custom-context-modes.json, …).
   */
  configDir: string;
  /** ~/.wrongstack/config.json — bootstrap config (activeProfile + version). */
  globalConfig: string;
  /**
   * ~/.wrongstack/profiles — directory containing per-profile configs.
   * Each profile has its own subdirectory with a config.json.
   */
  profilesDir: string;
  /**
   * Resolve the config path for a named profile.
   * Returns ~/.wrongstack/profiles/<name>/config.json.
   */
  profileConfig: (name: string) => string;
  /** Resolve ~/.wrongstack/profiles/<name>/statusline.json */
  profileStatuslineConfig: (name: string) => string;
  /** Resolve ~/.wrongstack/profiles/<name>/mode.json */
  profileModeConfig: (name: string) => string;
  /** Resolve ~/.wrongstack/profiles/<name>/provider-status.json */
  profileProviderStatus: (name: string) => string;
  /** Resolve ~/.wrongstack/profiles/<name>/provider-status-audit.jsonl */
  profileProviderAudit: (name: string) => string;
  /** Resolve ~/.wrongstack/profiles/<name>/update-cache.json */
  profileUpdateCache: (name: string) => string;
  /** ~/.wrongstack/.key — 32 random bytes, mode 0600, AES-GCM key for the secret vault. */
  secretsKey: string;
  /** ~/.wrongstack/profiles/<activeProfile>/memory.md — profile memory. */
  globalMemory: string;
  /** ~/.wrongstack/profiles/<activeProfile>/skills — profile skills. */
  globalSkills: string;
  /** ~/.claude/skills — user-global skills from foreign coding agents (Claude Code, Codex, …). Read-only. */
  globalClaudeSkills: string;
  /** ~/.wrongstack/profiles/<activeProfile>/design-kits — profile Design Studio kits. */
  globalDesignKits: string;
  /** ~/.wrongstack/profiles/<activeProfile>/prompts — profile prompt library. */
  globalPrompts: string;
  /** ~/.wrongstack/profiles/<activeProfile>/instructions — profile instruction overrides. */
  globalInstructions: string;
  /** ~/.wrongstack/profiles/<activeProfile>/prompt-usage.json — prompt usage. */
  promptUsage: string;
  /** ~/.wrongstack/cache — fetched data (models.dev, etc.). */
  cacheDir: string;
  /** ~/.wrongstack/cache/models.dev.json */
  modelsCache: string;
  /** ~/.wrongstack/cache/models-overlay.json — cached curated overlay. */
  modelsOverlayCache: string;
  /**
   * SQLite symbol index in the project data directory. Main: `codebase-index`; a linked git
   * worktree gets its own `codebase-index-worktrees/<checkout>` beside it,
   * because the index holds absolute paths of exactly one checkout.
   */
  projectCodebaseIndex: string;
  /** ~/.wrongstack/profiles/<activeProfile>/history — REPL line history. */
  historyFile: string;
  /** ~/.wrongstack/logs/wrongstack.log */
  logFile: string;
  /** ~/.wrongstack/projects/<hash> */
  projectDir: string;
  /** <project data>/memory.md */
  projectMemory: string;
  /** ~/.wrongstack/projects/<hash>/sessions */
  projectSessions: string;
  /** ~/.wrongstack/projects/<hash>/trust.json */
  projectTrust: string;
  /** ~/.wrongstack/projects/<hash>/meta.json */
  projectMeta: string;
  /** ~/.wrongstack/projects/<hash>/config.local.json — optional override */
  projectLocalConfig: string;
  /** <project>/.wrongstack/config.json — per-project settings (safe fields only).
   *  This lives inside the project root so it can be gitignored or shared. */
  inProjectConfig: string;
  /** <project>/.wrongstack/AGENTS.md — committed project memory. */
  inProjectAgentsFile: string;
  /** <project>/.wrongstack/skills — committed project skills. */
  inProjectSkills: string;
  /** <project>/.claude/skills — project skills authored for foreign coding agents (Claude Code, …). Read-only. */
  inProjectClaudeSkills: string;
  /** <project>/.wrongstack/prompts — committed project prompt library. */
  inProjectPrompts: string;
  /** <project>/.wrongstack/instructions — committed project instruction overrides. */
  inProjectInstructions: string;
  /** <project>/.wrongstack/design-kits — committed project Design Studio kits. */
  inProjectDesignKits: string;
  /** <project>/.wrongstack/worktrees — git worktrees for per-phase isolation (gitignored). */
  inProjectWorktrees: string;
  /** Stable hash for the canonical project root (shared by linked Git worktrees). */
  projectHash: string;
  /** Human-readable canonical project slug, shared by linked Git worktrees. */
  projectSlug: string;
  /** ~/.wrongstack/projects/<hash>/goal.json — goal persistence */
  projectGoal: string;
  /** ~/.wrongstack/projects/<hash>/input-history.json — TUI prompt input history */
  projectInputHistory: string;
  /** <project data>/specs — SDD spec files */
  projectSpecs: string;
  /** <project data>/task-graphs — SDD task graphs */
  projectTaskGraphs: string;
  /** ~/.wrongstack/projects/<hash>/sdd-session.json — SDD session state */
  projectSddSession: string;
  /** <project data>/plan.json — plan persistence */
  projectPlan: string;
  /** <project data>/autophase — Goal phase-graph JSON files (dir name kept for backward compat) */
  projectAutophase: string;
  /** <project data>/sdd-boards — live SDD board snapshots + JSONL event logs */
  projectSddBoards: string;
  /** <project data>/requirement-intakes — requirement intake records */
  projectRequirementIntakes: string;
  /** ~/.wrongstack/profiles/<activeProfile>/sync.json — CloudSync configuration */
  syncConfig: string;
  /** ~/.wrongstack/config-history — timestamped backups on every config write */
  configHistoryDir: string;
  /** Function to get the status.json path for a validated project slug. */
  projectStatus: (projectSlug: string) => string;
}

/**
 * Resolve the stable project identity root used by global WrongStack state.
 *
 * A linked Git worktree has its own checkout path and a `.git` *file* that
 * points into `<main>/.git/worktrees/<name>`. Its `commondir` points back to
 * the main checkout's `.git` directory. Treating the linked checkout path as
 * the project identity would split one repository into multiple session,
 * registry, and mailbox directories — agents in different worktrees would be
 * unable to see or message each other.
 *
 * Project-local paths still use the caller's actual checkout. Only global
 * state identity is canonicalized. Non-Git projects, normal checkouts, Git
 * submodules, and separate-git-dir layouts keep their existing identity.
 */
export function canonicalProjectRoot(absRoot: string): string {
  const target = typeof absRoot === 'string' && absRoot.trim().length > 0 ? absRoot : process.cwd();
  return onDiskCase(gitIdentityRoot(path.resolve(target)));
}

/**
 * The spelling the filesystem itself reports for `root`, when it differs from
 * `root` by letter case alone. NTFS (and default APFS) ignore case, but the
 * identity hash does not: `D:\Repo`, `d:\repo` and `D:\REPO` — cmd.exe keeps
 * whatever casing was typed for `cd` — were three projects with three session
 * stores. A difference beyond case (a symlink or junction) is left alone, so a
 * symlinked root keeps the identity it already has.
 */
function onDiskCase(root: string): string {
  try {
    const real = fs.realpathSync.native(root);
    return real !== root && real.toLowerCase() === root.toLowerCase() ? real : root;
  } catch {
    const parent = path.dirname(root);
    if (parent !== root) {
      return path.join(onDiskCase(parent), path.basename(root));
    }
    return root;
  }
}

/**
 * Whether `<gitDir>/gitdir` (written by `git worktree add`, absolute or, with
 * `worktree.useRelativePaths`, relative to `gitDir`) names `checkoutRoot`'s own
 * `.git` file. Both sides are compared as real paths.
 */
function worktreeBacklinkMatches(gitDir: string, checkoutRoot: string): boolean {
  const recorded = fs.readFileSync(path.join(gitDir, 'gitdir'), 'utf8').trim();
  if (!recorded) return false;
  const target = fs.realpathSync.native(path.resolve(gitDir, recorded));
  const own = path.join(fs.realpathSync.native(checkoutRoot), '.git');
  return process.platform === 'win32' ? target.toLowerCase() === own.toLowerCase() : target === own;
}

function gitIdentityRoot(checkoutRoot: string): string {
  const dotGit = path.join(checkoutRoot, '.git');

  try {
    // lstat: the checkout's own `.git` entry, never a link to another
    // worktree's (which would make the back-link check below agree).
    if (!fs.lstatSync(dotGit).isFile()) return checkoutRoot;

    const gitDirLine = fs.readFileSync(dotGit, 'utf8').trim();
    const match = /^gitdir:\s*(.+)$/i.exec(gitDirLine);
    if (!match?.[1]) return checkoutRoot;

    const gitDir = path.resolve(checkoutRoot, match[1].trim());
    const commonDirFile = path.join(gitDir, 'commondir');
    if (!fs.statSync(commonDirFile).isFile()) return checkoutRoot;

    const commonDir = path.resolve(gitDir, fs.readFileSync(commonDirFile, 'utf8').trim());
    // Only linked worktrees live immediately below `<common>/.git/worktrees`.
    // Submodules use `<common>/.git/modules/...` and retain their own identity.
    const worktreesDir = path.dirname(gitDir);
    if (path.basename(worktreesDir).toLowerCase() !== 'worktrees') return checkoutRoot;
    const worktreesParentReal = fs.realpathSync.native(path.resolve(worktreesDir, '..'));
    const commonDirReal = fs.realpathSync.native(commonDir);
    const sameCommonDir =
      process.platform === 'win32'
        ? worktreesParentReal.toLowerCase() === commonDirReal.toLowerCase()
        : worktreesParentReal === commonDirReal;
    if (!sameCommonDir) return checkoutRoot;
    if (path.basename(commonDir).toLowerCase() !== '.git') return checkoutRoot;
    // Check the link from both sides, as Git does: the worktree entry records
    // this checkout's `.git` file in its `gitdir` file. A `.git` file planted
    // in an unrelated directory and naming another checkout's worktree entry
    // would otherwise share that project's identity (sessions, SAGE store).
    if (!worktreeBacklinkMatches(gitDir, checkoutRoot)) return checkoutRoot;
    return path.dirname(commonDir);
  } catch {
    // Missing/malformed administrative files must never make path resolution
    // fail. Falling back preserves the pre-canonicalization behavior.
    return checkoutRoot;
  }
}

/**
 * Directory for the codebase symbol index of one checkout.
 *
 * The index stores absolute file paths, so it cannot be shared the way session,
 * mail and presence state are: a linked worktree that indexed last would make
 * the main checkout's `codebase-search` return paths inside the worktree (and
 * vice versa). The main checkout keeps `<projectDir>/codebase-index`; every
 * linked worktree gets its own directory below the same project dir, keyed by
 * the worktree's own on-disk path.
 */
function codebaseIndexDir(projectDir: string, checkoutRoot: string): string {
  const own = onDiskCase(path.resolve(checkoutRoot));
  if (own === canonicalProjectRoot(own)) return path.join(projectDir, 'codebase-index');
  const key = `${slugify(path.basename(own))}-${createHash('sha256').update(own).digest('hex').slice(0, 6)}`;
  return path.join(projectDir, 'codebase-index-worktrees', key);
}

export function projectHash(absRoot: string): string {
  return createHash('sha256').update(canonicalProjectRoot(absRoot)).digest('hex').slice(0, 12);
}

/**
 * Human-readable project directory name: slugified folder name + short hash
 * suffix for uniqueness.  e.g. `wrongstack-a1b2c3` instead of `3024e5e6fa58`.
 */
export function projectSlug(absRoot: string): string {
  const identityRoot = canonicalProjectRoot(absRoot);
  const base = slugify(path.basename(identityRoot));
  const hash = createHash('sha256').update(identityRoot).digest('hex').slice(0, 6);
  return `${base}-${hash}`;
}

/** Turn a folder name into a filesystem-safe lowercase slug. */
function slugify(name: string): string {
  if (typeof name !== 'string') return 'project';
  return (
    name
      .toLowerCase()
      // Collapse any run of non-alphanumeric chars into a single hyphen.
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40)
      .replace(/-+$/g, '') || 'project'
  );
}

export interface WstackPathOptions {
  userHome?: string | undefined;
  projectRoot: string;
  /** Override the global root (e.g. for tests). Default: `${userHome}/.wrongstack`. */
  globalRoot?: string | undefined;
  /** Explicit profile override. Otherwise read from the root bootstrap config. */
  profileName?: string | undefined;
}

// Win32 also treats superscript 1, 2 and 3 as COM/LPT device-number digits.
const WINDOWS_RESERVED_PROFILE_RE =
  /^(?:con|prn|aux|nul|(?:com|lpt)[1-9\u00b9\u00b2\u00b3])(?:\..*)?$/i;

/** Make an untrusted profile name safe for use as one path segment. */
export function safeProfileName(name: string | undefined): string {
  if (typeof name !== 'string') return 'default';
  const trimmed = name.replace(/\0/g, '').replace(/^[.\s]+|[.\s]+$/g, '');
  if (!trimmed) return 'default';
  const safe = trimmed
    .replace(/[\x01-\x1f\x7f/\\:<>"|?*]/g, '_')
    .replace(/\.{2,}/g, '_')
    .replace(/^[.\s]+|[.\s]+$/g, '');
  if (!safe || /^_+$/.test(safe) || WINDOWS_RESERVED_PROFILE_RE.test(safe)) return 'default';
  return safe;
}

/**
 * Resolve the selected profile from ~/.wrongstack/config.json. The root file
 * is bootstrap metadata only; a missing/corrupt bootstrap selects `default`.
 *
 * Named for its SOURCE, not its meaning. This used to be `activeProfileName`,
 * the same name `cli/src/profile-config-path.ts` exports for a function that
 * reads the LIVE `Config` object instead of the bootstrap file on disk. Two
 * functions, one name, two sources that can disagree — the settings menu
 * writes `activeProfile` into the profile's own config, while `/profile use`
 * writes the bootstrap and demands a restart. A caller autocompleting the
 * wrong one gets a plausible answer about a different profile.
 */
export function bootstrapProfileName(globalRoot: string): string {
  try {
    const raw = fs.readFileSync(path.join(globalRoot, 'config.json'), 'utf8');
    // The config loader drops a UTF-8 BOM (PowerShell 5.1 writes one); failing
    // here instead answered "default" while the settings came from the real profile.
    const parsed = JSON.parse(raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw) as {
      activeProfile?: unknown;
    };
    return safeProfileName(
      typeof parsed.activeProfile === 'string' ? parsed.activeProfile : undefined,
    );
  } catch {
    return 'default';
  }
}

/**
 * The global `~/.wrongstack` root, honoring the `WRONGSTACK_HOME` env
 * override. The override exists so tests (and sandboxed runs) can redirect
 * ALL global state — config, secrets, logs, projects/, mailboxes — away from
 * the real user home. Before it existed, `pnpm test` booted runtimes against
 * the real `~/.wrongstack`: it read the user's real config.json (starting a
 * second live Telegram poller), appended to the real wrongstack.log, and left
 * ~20k orphaned fixture dirs under projects/.
 *
 * Every code path that wants the global dir must come through here (or
 * through `resolveWstackPaths`) instead of `path.join(os.homedir(), '.wrongstack')`.
 */
export function wstackGlobalRoot(): string {
  const fromEnv = process.env['WRONGSTACK_HOME'];
  if (fromEnv && fromEnv.trim().length > 0) return path.resolve(fromEnv);
  return path.join(os.homedir(), '.wrongstack');
}

/** Relative filename shared by the daemon and the offline migration inventory. */
export const SQLITE_MAILBOX_FILE = '_mailbox.sqlite';

/** Only the offline migrator creates this marker, never a project checkout.
 * Daemons know the home project directory even when they don't have a cwd.
 * Fail closed on broken activation rather than reopening stale home databases.
 */
export function projectDataDir(projectDir: string): string {
  const marker = path.join(projectDir, 'local-state-v1.json');
  const stat = fs.lstatSync(marker, { throwIfNoEntry: false });
  if (!stat) return projectDir;
  if (!stat.isFile() || stat.size > 32768 || fs.lstatSync(projectDir).isSymbolicLink()) {
    throw new Error('Invalid project state marker');
  }
  const { root } = JSON.parse(fs.readFileSync(marker, 'utf8'));
  if (
    typeof root !== 'string' ||
    !path.isAbsolute(root) ||
    canonicalProjectRoot(root) !== root ||
    projectSlug(root) !== path.basename(projectDir)
  ) {
    throw new Error('Invalid local state project identity');
  }
  const local = path.join(root, '.wrongstack');
  const state = path.join(local, 'state');
  if (!fs.lstatSync(local).isDirectory() || !fs.lstatSync(state).isDirectory()) {
    throw new Error('Missing or redirected local project data');
  }
  return state;
}

export function resolveWstackPaths(opts: WstackPathOptions): WstackPaths {
  // Precedence: explicit globalRoot > explicit userHome (callers/tests that
  // pass one expect paths under it) > WRONGSTACK_HOME env > real home dir.
  const explicitGlobalRoot =
    typeof opts.globalRoot === 'string' && opts.globalRoot.trim().length > 0
      ? path.resolve(opts.globalRoot.trim())
      : undefined;
  const explicitUserHome =
    typeof opts.userHome === 'string' && opts.userHome.trim().length > 0
      ? path.resolve(opts.userHome.trim())
      : undefined;
  const globalRoot =
    explicitGlobalRoot ??
    (explicitUserHome ? path.join(explicitUserHome, '.wrongstack') : wstackGlobalRoot());
  // Home dir for FOREIGN tool state (Claude Code's ~/.claude). Independent of
  // WRONGSTACK_HOME, which redirects only WrongStack state: a real user's
  // Claude skills live in their real home, but tests pass `userHome` to keep
  // both `.wrongstack` and `.claude` under a temp dir.
  const homeDir = explicitUserHome ?? os.homedir();
  const rawProjectRoot =
    typeof opts.projectRoot === 'string' && opts.projectRoot.trim().length > 0
      ? opts.projectRoot.trim()
      : process.cwd();
  const projectRoot = path.resolve(rawProjectRoot);
  const profileName = safeProfileName(opts.profileName ?? bootstrapProfileName(globalRoot));
  const profileDir = path.join(globalRoot, 'profiles', profileName);
  const hash = projectHash(projectRoot);
  const slug = projectSlug(projectRoot);
  const projectDir = path.join(globalRoot, 'projects', slug);
  const dataDir = projectDataDir(projectDir);
  return {
    globalRoot,
    profileName,
    profileDir,
    projectRoot,
    homeDir,
    configDir: profileDir,
    globalConfig: path.join(globalRoot, 'config.json'),
    profilesDir: path.join(globalRoot, 'profiles'),
    profileConfig: (name: string) => {
      return path.join(globalRoot, 'profiles', safeProfileName(name), 'config.json');
    },
    profileStatuslineConfig: (name: string) => {
      return path.join(globalRoot, 'profiles', safeProfileName(name), 'statusline.json');
    },
    profileModeConfig: (name: string) => {
      return path.join(globalRoot, 'profiles', safeProfileName(name), 'mode.json');
    },
    profileProviderStatus: (name: string) => {
      return path.join(globalRoot, 'profiles', safeProfileName(name), 'provider-status.json');
    },
    profileProviderAudit: (name: string) => {
      return path.join(
        globalRoot,
        'profiles',
        safeProfileName(name),
        'provider-status-audit.jsonl',
      );
    },
    profileUpdateCache: (name: string) => {
      return path.join(globalRoot, 'profiles', safeProfileName(name), 'update-cache.json');
    },
    secretsKey: path.join(globalRoot, '.key'),
    globalMemory: path.join(profileDir, 'memory.md'),
    globalSkills: path.join(profileDir, 'skills'),
    globalClaudeSkills: path.join(homeDir, '.claude', 'skills'),
    globalDesignKits: path.join(profileDir, 'design-kits'),
    globalPrompts: path.join(profileDir, 'prompts'),
    globalInstructions: path.join(profileDir, 'instructions'),
    promptUsage: path.join(profileDir, 'prompt-usage.json'),
    cacheDir: path.join(globalRoot, 'cache'),
    modelsCache: path.join(globalRoot, 'cache', 'models.dev.json'),
    modelsOverlayCache: path.join(globalRoot, 'cache', 'models-overlay.json'),
    historyFile: path.join(profileDir, 'history'),
    logFile: path.join(globalRoot, 'logs', 'wrongstack.log'),
    projectDir,
    projectCodebaseIndex: codebaseIndexDir(dataDir, projectRoot),
    projectMemory: path.join(dataDir, 'memory.md'),
    projectSessions: path.join(projectDir, 'sessions'),
    projectTrust: path.join(projectDir, 'trust.json'),
    projectMeta: path.join(projectDir, 'meta.json'),
    projectLocalConfig: path.join(projectDir, 'config.local.json'),
    inProjectConfig: path.join(projectRoot, '.wrongstack', 'config.json'),
    inProjectAgentsFile: path.join(projectRoot, '.wrongstack', 'AGENTS.md'),
    inProjectSkills: path.join(projectRoot, '.wrongstack', 'skills'),
    inProjectClaudeSkills: path.join(projectRoot, '.claude', 'skills'),
    inProjectPrompts: path.join(projectRoot, '.wrongstack', 'prompts'),
    inProjectInstructions: path.join(projectRoot, '.wrongstack', 'instructions'),
    inProjectDesignKits: path.join(projectRoot, '.wrongstack', 'design-kits'),
    inProjectWorktrees: path.join(projectRoot, '.wrongstack', 'worktrees'),
    projectHash: hash,
    projectSlug: slug,
    projectGoal: path.join(projectDir, 'goal.json'),
    projectInputHistory: path.join(projectDir, 'input-history.json'),
    projectSpecs: path.join(dataDir, 'specs'),
    projectTaskGraphs: path.join(dataDir, 'task-graphs'),
    projectSddSession: path.join(projectDir, 'sdd-session.json'),
    projectPlan: path.join(dataDir, 'plan.json'),
    projectAutophase: path.join(dataDir, 'autophase'),
    projectSddBoards: path.join(dataDir, 'sdd-boards'),
    projectRequirementIntakes: path.join(dataDir, 'requirement-intakes'),
    syncConfig: path.join(profileDir, 'sync.json'),
    configHistoryDir: path.join(globalRoot, 'config-history'),
    projectStatus: (statusProjectSlug: string) => {
      if (!/^[a-z0-9](?:[a-z0-9-]{0,39})-[a-f0-9]{6}$/.test(statusProjectSlug)) {
        throw new Error(`Invalid project slug: ${statusProjectSlug}`);
      }
      return path.join(globalRoot, 'projects', statusProjectSlug, 'status.json');
    },
  };
}
