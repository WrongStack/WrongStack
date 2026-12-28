import { connectLock, gemNodes, type LockNode } from './relationships.js';
/**
 * TechStack — Ruby/Bundler ecosystem adapter (Tier B).
 *
 * Parses Gemfile and Gemfile.lock for direct and transitive dependencies.
 * Partial support — no registry API; OSV-only advisory enrichment.
 *
 * @see docs/archive/specs/techstack-sdd.md §6 Tier B
 */

import { readFileSync } from 'node:fs';
import { buildPurl } from '../registry/purl.js';
import type {
  DependencyObservation,
  DependencyScope,
  EcosystemId,
  Evidence,
  Workspace,
} from '../types.js';
import type { EcosystemAdapter, InventoryOptions } from './interface.js';
import { stripInlineComment } from './parse-utils.js';
import { lockfileEvidence, manifestEvidence, resolveIn, workspaceRoot } from './paths.js';

/**
 * Parse Gemfile for direct `gem 'name'` and `gem 'name', 'version'` calls.
 */
function parseGemfile(content: string): Array<{
  name: string;
  version?: string | undefined;
  sourceType: 'registry' | 'git' | 'path';
  scope: DependencyScope;
}> {
  const gems: Array<{
    name: string;
    version?: string | undefined;
    sourceType: 'registry' | 'git' | 'path';
    scope: DependencyScope;
  }> = [];
  const gemRegex = /gem(?:\s+|\s*\(\s*)['"]([^'"]+)['"]([^\n]*)/g;
  // Bundler groups: `group :development, :test do … end` blocks (nesting adds
  // groups) and the inline `group:`/`groups:` option. A gem belongs to the
  // union; it is a development dependency only when every group it is in is
  // `development` or `test` — reporting those as runtime skewed triage.
  // `git '…' do` / `github '…' do` / `path '…' do` blocks also set the source
  // of every gem inside them — those gems never come from rubygems.org.
  const enclosing: Array<{ readonly groups: readonly string[]; readonly source?: 'git' | 'path' }> =
    [];
  // A Gemfile declares dependencies through LIVE `gem '…'` calls; commented-out
  // text is not a declaration. Scanning the raw file inventoried
  // `# gem 'nokogiri'` as a real dependency and let a trailing comment forge the
  // source type (`gem 'redis' # git: …` came out as a git dependency).
  // `stripInlineComment` already understands quotes and escapes, so a `#` inside
  // a name, version or repository URL survives.
  for (const line of logicalGemfileLines(content)) {
    if (/^\s*end\b/.test(line)) {
      enclosing.pop();
      continue;
    }
    // Every `end` closes one block, so statement blocks (`if … end`) count too.
    if (
      /\bdo\s*(?:\|[^|]*\|)?\s*$/.test(line) ||
      /^\s*(?:if|unless|case|begin|while|until|def)\b/.test(line)
    ) {
      const group = /^\s*group\b(.*)\bdo\b/.exec(line);
      const source = /^\s*(?:git|github)\b/.test(line)
        ? 'git'
        : /^\s*path\b/.test(line)
          ? 'path'
          : undefined;
      enclosing.push({
        groups: group ? gemGroupNames(group[1]!) : [],
        ...(source ? { source } : {}),
      });
      continue;
    }
    for (const match of line.matchAll(gemRegex)) {
      const name = match[1]!;
      // Preserve the existing `ruby` exclusion; Rails is an ordinary gem and
      // must remain visible to inventory and advisory enrichment.
      if (name === 'ruby') continue;
      const tail = match[2] ?? '';
      const version = /^\s*,\s*['"]([^'"]+)['"]/.exec(tail)?.[1];
      const blockSource = enclosing.reduce<'git' | 'path' | undefined>(
        (source, block) => block.source ?? source,
        undefined,
      );
      // Both hash spellings: `git: '…'` and `:git => '…'`.
      const sourceType = /\b(?:git|github):|:(?:git|github)\s*=>/.test(tail)
        ? 'git'
        : /\bpath:|:path\s*=>/.test(tail)
          ? 'path'
          : (blockSource ?? 'registry');
      const inline = /(?:\bgroups?:|:groups?\s*=>)\s*(\[[^\]]*\]|:\w+|['"]\w+['"])/.exec(tail)?.[1];
      const groups = [
        ...enclosing.flatMap((block) => block.groups),
        ...(inline ? gemGroupNames(inline) : []),
      ];
      const scope: DependencyScope =
        groups.length > 0 && groups.every((group) => group === 'development' || group === 'test')
          ? 'development'
          : 'runtime';
      gems.push({ name, version, sourceType, scope });
    }
  }
  return gems;
}

/**
 * Comment-stripped Gemfile lines, with a call continued after a trailing comma
 * (`gem 'devise',` ⏎ `  git: '…'`) joined into one line — read line by line,
 * the continuation's `git:`/`path:`/`group:` options and version were lost.
 */
function logicalGemfileLines(content: string): string[] {
  const lines: string[] = [];
  let pending = '';
  for (const raw of content.split('\n')) {
    const line = stripInlineComment(raw);
    pending = pending ? `${pending.trimEnd()} ${line.trim()}` : line;
    if (/,\s*$/.test(pending)) continue;
    lines.push(pending);
    pending = '';
  }
  if (pending) lines.push(pending);
  return lines;
}

/** `:development, :test` / `[:test]` / `'test'` → group names. */
function gemGroupNames(text: string): string[] {
  return [...text.matchAll(/:(\w+)|['"](\w+)['"]/g)].map((match) => match[1] ?? match[2]!);
}

/**
 * Parse Gemfile.lock `GEM` section for resolved versions.
 * Format: `    name (version)`.
 */
function parseGemfileLock(content: string): Map<string, string> {
  const versions = new Map<string, string>();
  const lines = content.split('\n');
  let inSpecs = false;
  for (const line of lines) {
    if (/^(?:GEM|GIT|PATH)$/.test(line.trim())) {
      inSpecs = false;
      continue;
    }
    if (/^\s{2}specs:\s*$/.test(line)) {
      inSpecs = true;
      continue;
    }
    if (inSpecs && /^[A-Z]/.test(line) && !line.startsWith(' ')) {
      inSpecs = false;
      continue;
    }
    if (!inSpecs) continue;
    // Bundler indents a spec line by EXACTLY four spaces and nests that spec's
    // own requirements one level deeper (six spaces): `      rack (>= 2.2.4)`.
    // The old `^\s{4,}` matched those nested lines too, recording the gem with
    // the constraint fragment as its version (`>==`, `=`, `~>`) — and because a
    // spec's requirements are written under a later, alphabetically-later gem,
    // the fragment OVERWROTE the resolved version. A word character cannot match
    // the fifth space, so anchoring on exactly four keeps them out.
    const match = /^ {4}([\w.-]+)\s+\(([^)]+)\)/.exec(line);
    if (match) {
      // A platform-specific spec is written `version-platform`
      // (`nokogiri (1.16.0-x86_64-linux)`). A RubyGems version never contains
      // `-`, so everything from it on is the platform, not part of the version.
      const version = (match[2]!.split(' ')[0] ?? match[2]!).replace(/-.*$/, '');
      versions.set(match[1]!, version);
    }
  }
  return versions;
}

export class RubyAdapter implements EcosystemAdapter {
  readonly ecosystem: EcosystemId = 'ruby';

  async inventory(
    workspace: Workspace,
    options: InventoryOptions,
  ): Promise<readonly DependencyObservation[]> {
    const observations: DependencyObservation[] = [];
    const gemfilePath = workspace.manifests.find((m) => m.includes('Gemfile'));
    if (!gemfilePath) return [];
    const root = workspaceRoot(workspace, options);
    const resolvedGemfilePath = resolveIn(root, gemfilePath);

    let content: string;
    try {
      content = readFileSync(resolvedGemfilePath, 'utf-8');
    } catch {
      options.signal?.throwIfAborted();
      return [];
    }

    const manifestEv = manifestEvidence(resolvedGemfilePath);
    const gems = parseGemfile(content);
    const seen = new Set<string>();

    // Parse lockfile
    const lockfilePath = workspace.lockfiles.find((l) => l.includes('Gemfile.lock'));
    let lockVersions = new Map<string, string>();
    let nodes: LockNode[] = [];
    let lockEv: Evidence | undefined;
    if (lockfilePath) {
      const resolvedLockfilePath = resolveIn(root, lockfilePath);
      try {
        const lockContent = readFileSync(resolvedLockfilePath, 'utf-8');
        lockVersions = parseGemfileLock(lockContent);
        if (options.includeTransitive) nodes = gemNodes(lockContent);
        lockEv = lockfileEvidence(resolvedLockfilePath);
      } catch {
        options.signal?.throwIfAborted();
        // No lockfile
      }
    }

    for (const gem of gems) {
      options.signal?.throwIfAborted();
      if (seen.has(gem.name)) continue;
      seen.add(gem.name);

      const locked = lockVersions.get(gem.name);
      // Without a lock pin only an exact version (`'1.5.6'`, `'= 1.5.6'`) is an
      // identity; a requirement (`'~> 7.1'`, `'>= 6.0'`) leaked into the purl
      // as `pkg:gem/rails@~> 7.1`. It stays visible as `requested`.
      const exact = gem.version?.replace(/^=\s*/, '');
      const version = locked ?? (exact && /^\d[\w.+-]*$/.test(exact) ? exact : undefined);
      const purl =
        gem.sourceType === 'registry' && version
          ? buildPurl({ type: 'gem', name: gem.name, version })
          : gem.sourceType === 'registry'
            ? buildPurl({ type: 'gem', name: gem.name })
            : undefined;

      const evidence: Evidence[] = [manifestEv];
      if (lockEv && locked) evidence.push(lockEv);

      observations.push({
        id: `dep-${workspace.id}-${gem.name}`,
        workspaceId: workspace.id,
        ...(purl ? { purl } : {}),
        ecosystem: 'ruby',
        name: gem.name,
        sourceType: gem.sourceType,
        direct: true,
        scope: gem.scope,
        ...(gem.version ? { requested: gem.version } : {}),
        ...(locked ? { locked } : {}),
        status:
          gem.sourceType === 'git'
            ? 'git_dependency'
            : gem.sourceType === 'path'
              ? 'local_path'
              : 'current',
        evidence,
      });
    }

    options.signal?.throwIfAborted();
    return options.includeTransitive && lockEv
      ? connectLock(observations, nodes, lockEv)
      : observations;
  }
}

export const rubyAdapter = new RubyAdapter();
