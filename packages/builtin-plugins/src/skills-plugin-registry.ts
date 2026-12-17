/** Registry-backed skill commands: `/skill-search`, `/skill-install`, `/skill-import`, `/skill-update`, `/skill-uninstall`. */

import * as os from 'node:os';
import * as path from 'node:path';
import type { SkillLoader } from '@wrongstack/contracts/types/skill';
import type { SlashCommand } from '@wrongstack/contracts/types/slash-command';
import type { Context } from '@wrongstack/core/agent';
import type { SkillRegistryAdapter } from '@wrongstack/core/skills';
import { FOREIGN_SKILL_TOOLS, SkillInstaller, securityScoreToTier } from '@wrongstack/core/skills';
import { color, resolveWstackPaths, toErrorMessage } from '@wrongstack/core/utils';

function makeInstaller(
  skillLoader: SkillLoader | undefined,
  projectRoot: string,
  registryAdapters?: SkillRegistryAdapter[],
): SkillInstaller {
  const paths = resolveWstackPaths({ projectRoot });
  return new SkillInstaller({
    manifestPath: path.join(paths.configDir, 'installed-skills.json'),
    projectSkillsDir: paths.inProjectSkills,
    globalSkillsDir: paths.globalSkills,
    projectHash: paths.projectHash,
    skillLoader,
    ...(registryAdapters ? { registryAdapters } : {}),
  });
}

export function buildSkillSearchCommand(
  _skillLoader: SkillLoader | undefined,
  registryAdapters: SkillRegistryAdapter[],
): SlashCommand {
  return {
    name: 'skill-search',
    description: 'Search the skill registry (skills.sh) for installable skills.',
    argsHint: '<query> [--page N] [--pageSize N]',
    help: [
      '╔═══ Skill Search ═══╗',
      '',
      'Search the skill registry for installable skills.',
      'Results show the install ref and any available author, installs and security score.',
      '',
      'Usage:',
      '  /skill-search react                 Search for "react" skills',
      '  /skill-search "code review" --page 2  Second page of results',
      '',
      `Registries: ${registryAdapters.map((a) => a.id).join(', ')}.`,
      'Use the full install ref shown, including any #skill selector.',
    ].join('\n'),
    async run(args: string) {
      const tokens = tokenizeRegistryArgs(args.trim());
      const queryParts: string[] = [];
      let page: number | undefined;
      let pageSize: number | undefined;
      for (let i = 0; i < tokens.length; i++) {
        const tok = tokens[i]!;
        if (!tok.quoted && (tok.value === '--page' || tok.value === '--pageSize')) {
          const next = tokens[i + 1];
          const raw = next && (next.quoted || !next.value.startsWith('--')) ? next.value : '';
          const parsed = parsePositiveInt(raw);
          if (parsed === undefined) {
            return {
              message: `Invalid ${tok.value} value "${raw}". --page and --pageSize must be positive integers.`,
            };
          }
          if (tok.value === '--page') page = parsed;
          else pageSize = parsed;
          i++;
          continue;
        }
        if (
          !tok.quoted &&
          (tok.value.startsWith('--page=') || tok.value.startsWith('--pageSize='))
        ) {
          const eq = tok.value.indexOf('=');
          const flag = tok.value.slice(0, eq);
          const raw = tok.value.slice(eq + 1);
          const parsed = parsePositiveInt(raw);
          if (parsed === undefined) {
            return {
              message: `Invalid ${flag} value "${raw}". --page and --pageSize must be positive integers.`,
            };
          }
          if (flag === '--page') page = parsed;
          else pageSize = parsed;
          continue;
        }
        if (!tok.quoted && tok.value.startsWith('--')) continue;
        queryParts.push(tok.value);
      }
      const query = queryParts.join(' ').trim();
      if (!query) return { message: 'Usage: /skill-search <query> [--page N]' };

      // Use a throwaway installer just to fan out across adapters (search()
      // doesn't touch the manifest or filesystem).
      const tmpInstaller = new SkillInstaller({
        manifestPath: ':memory:', // never written — search() is read-only
        projectSkillsDir: '/dev/null',
        globalSkillsDir: '/dev/null',
        projectHash: 'search',
        registryAdapters,
      });
      try {
        const perAdapter = await tmpInstaller.search(query, {
          ...(page !== undefined ? { page } : {}),
          ...(pageSize !== undefined ? { pageSize } : {}),
        });
        const total = perAdapter.reduce((n, b) => n + b.results.length, 0);
        if (total === 0) {
          return {
            message: `No skills found for "${query}" in ${registryAdapters.map((a) => a.id).join(', ')}.`,
          };
        }
        const lines: string[] = [`Found ${total} skill(s) for "${query}":`];
        for (const block of perAdapter) {
          if (block.results.length === 0) continue;
          lines.push(`\n${color.bold(block.adapterId)}:`);
          for (const r of block.results) {
            const tier = r.securityScore != null ? securityScoreToTier(r.securityScore) : undefined;
            const scoreMark =
              tier === 'low'
                ? ` ⚠${r.securityScore}`
                : r.securityScore != null
                  ? ` ✓${r.securityScore}`
                  : '';
            const installs = r.installs != null ? ` · ${formatCount(r.installs)} installs` : '';
            const author = r.author ? ` ${color.dim(r.author)}` : '';
            lines.push(`  ${color.bold(r.name)}${author}${scoreMark}${installs}`);
            if (r.description) lines.push(`    ${truncate(r.description, 90)}`);
            lines.push(`    ${color.dim('→ /skill-install ' + r.installRef)}`);
          }
        }
        return { message: lines.join('\n') };
      } catch (err) {
        return { message: `✗ Search failed: ${toErrorMessage(err)}` };
      }
    },
  };
}

const previewHint = '[--check | --dry-run]';
const previewHelp =
  '  --check or --dry-run           Preview only. No installed files or manifest changes.';

/** Validate the entire input before constructing an installer. A missing update target means all. */
function parseMutation(input: string, command: 'install' | 'import' | 'update' | 'uninstall') {
  const tokens = tokenizeRegistryArgs(input.trim());
  let target: string | undefined;
  let tool: string | undefined;
  let isGlobal = false;
  let link = false;
  let preview = false;
  const usage =
    'Usage: /skill-' +
    command +
    ' ' +
    {
      install: '<ref>',
      import: '(<src-dir> | --from <tool> | --from-claude) [--link]',
      update: '[name|ref]',
      uninstall: '[name]',
    }[command] +
    ' [--global] ' +
    previewHint;
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (!token) return { message: usage };
    const { value, quoted } = token;
    if (!quoted && value === '--global' && !isGlobal) isGlobal = true;
    else if (!quoted && (value === '--check' || value === '--dry-run')) preview = true;
    else if (command === 'import' && !quoted && value === '--link' && !link) link = true;
    else if (
      command === 'import' &&
      !quoted &&
      (value === '--from' || value.startsWith('--from=') || value === '--from-claude')
    ) {
      if (target || tool) return { message: usage };
      tool =
        value === '--from-claude'
          ? 'claude'
          : value === '--from'
            ? tokens[++i]?.value
            : value.slice(7);
      if (!tool?.trim() || tool.startsWith('-')) return { message: usage };
    } else {
      if (value.startsWith('-'))
        return { message: 'Unknown or repeated flag: ' + value + '\n' + usage };
      if (target || tool || !value.trim() || (!quoted && /^['"]/.test(value)))
        return { message: usage };
      target = value;
    }
  }
  if (!target && !tool && (command === 'install' || command === 'import'))
    return { message: usage };
  return { target, tool, isGlobal, link, preview };
}

export function buildSkillInstallCommand(
  skillLoader?: SkillLoader,
  registryAdapters?: SkillRegistryAdapter[],
): SlashCommand {
  return {
    name: 'skill-install',
    description: 'Install skills from a GitHub repository or a registry hit (skills.sh:<id>).',
    argsHint: '<user/repo[@ref] | skills.sh:<owner/repo>> [--global] ' + previewHint,
    help: [
      '╔═══ Skill Install ═══╗',
      previewHelp,
      '',
      'Install skills from GitHub (direct) or a registry (resolved to GitHub).',
      '',
      'Usage:',
      '  /skill-install <user/repo>              Install from default branch (main)',
      '  /skill-install <user/repo@ref>          Install specific tag/branch/commit',
      '  /skill-install <user/repo> --global     Install to user-global skills',
      '  /skill-install skills.sh:<owner/repo>   Resolve a skills.sh hit and install',
      '',
      'Supports single-skill repos (SKILL.md at root) and multi-skill repos (skills/).',
      'Use /skill-search to find skills, then install with the shown install ref.',
      '',
      'Private repos: set GITHUB_TOKEN (or GH_TOKEN) in your environment.',
    ].join('\n'),
    async run(args: string, ctx: Context) {
      const parsed = parseMutation(args, 'install');
      if ('message' in parsed) return parsed;
      const { target: ref, isGlobal, preview } = parsed;
      if (!ref) return { message: 'Usage: /skill-install <ref>' };

      const installer = makeInstaller(skillLoader, ctx.projectRoot, registryAdapters);

      try {
        const results = preview
          ? await installer.previewInstall(ref, { global: isGlobal })
          : await installer.install(ref, { global: isGlobal });
        if (results.length === 0) return { message: 'No skills found in the repository.' };

        const scope = isGlobal ? 'user-global' : 'project';
        const lines = [
          `${preview ? 'Would install' : 'Installed'} ${results.length} skill(s) [${scope}]:`,
        ];
        for (const r of results) {
          lines.push(`  ✓ ${r.name} (${r.source}@${r.ref})`);
          lines.push(`    → ${r.path}`);
        }
        return { message: lines.join('\n') };
      } catch (err) {
        const msg = toErrorMessage(err);
        return { message: `✗ Install failed: ${msg}` };
      }
    },
  };
}

/** Importable tool sources: Claude plus the other foreign agents. */
const IMPORT_SOURCE_TOOLS: ReadonlyArray<{ id: string; subdir: string }> = [
  { id: 'claude', subdir: 'skills' },
  ...FOREIGN_SKILL_TOOLS,
];

/**
 * Resolve a `--from <tool>` source directory for `/skill-import`. Returns the
 * project-level dir (`<project>/.<tool>/<subdir>`) or user-level (`~/.<tool>/<subdir>`
 * when `global`), or `undefined` for an unknown tool id. Exported for testing.
 */
export function resolveImportSourceDir(
  tool: string,
  opts: { global: boolean; projectRoot: string; homeDir?: string },
): string | undefined {
  const entry = IMPORT_SOURCE_TOOLS.find((t) => t.id === tool);
  if (!entry) return undefined;
  const base = opts.global ? (opts.homeDir ?? os.homedir()) : opts.projectRoot;
  return path.join(base, '.' + entry.id, entry.subdir);
}

export function buildSkillImportCommand(skillLoader?: SkillLoader): SlashCommand {
  return {
    name: 'skill-import',
    description: 'Import skills from a local directory or another agent into .wrongstack/skills.',
    argsHint: '[<src-dir> | --from <tool> | --from-claude] [--global] [--link] ' + previewHint,
    help: [
      '╔═══ Skill Import ═══╗',
      previewHelp,
      '',
      'Copy (or symlink) skills into .wrongstack/skills so you can edit and commit',
      'them. Foreign skills are already readable without importing — this takes ownership.',
      '',
      'Usage:',
      '  /skill-import --from cursor              Import project .cursor/skills',
      '  /skill-import --from codex --global      Import ~/.codex/skills',
      '  /skill-import --from claude              Import project .claude/skills (--from-claude alias)',
      '  /skill-import /path/to/skills            Import from any directory',
      '  /skill-import --from trae --link         Symlink instead of copy',
      '',
      `Known tools: ${IMPORT_SOURCE_TOOLS.map((t) => t.id).join(', ')}.`,
      'Each subdirectory with a valid SKILL.md is imported.',
    ].join('\n'),
    async run(args: string, ctx: Context) {
      const parsed = parseMutation(args, 'import');
      if ('message' in parsed) return parsed;
      const { target: positional, isGlobal, link, tool, preview } = parsed;
      let srcDir: string | undefined;
      if (tool) {
        srcDir = resolveImportSourceDir(tool, { global: isGlobal, projectRoot: ctx.projectRoot });
        if (!srcDir) {
          return {
            message: `Unknown tool "${tool}". Known: ${IMPORT_SOURCE_TOOLS.map((t) => t.id).join(', ')}`,
          };
        }
      } else if (positional) {
        srcDir = path.resolve(ctx.projectRoot, positional);
      } else {
        return {
          message:
            'Usage: /skill-import <src-dir> | --from <tool> | --from-claude [--global] [--link]',
        };
      }

      const installer = makeInstaller(skillLoader, ctx.projectRoot);
      try {
        const results = preview
          ? await installer.previewImport(srcDir, { global: isGlobal, link })
          : await installer.importFromDir(srcDir, { global: isGlobal, link });
        if (results.length === 0) {
          return { message: `No valid skills found in ${srcDir}.` };
        }
        const scope = isGlobal ? 'user-global' : 'project';
        const lines = [
          `${preview ? 'Would import' : 'Imported'} ${results.length} skill(s) [${scope}]${link ? ' (symlinked)' : ''}:`,
        ];
        for (const r of results) {
          lines.push(`  ✓ ${r.name}`);
          lines.push(`    → ${r.path}`);
        }
        return { message: lines.join('\n') };
      } catch (err) {
        return { message: `✗ Import failed: ${toErrorMessage(err)}` };
      }
    },
  };
}

export function buildSkillUpdateCommand(
  skillLoader?: SkillLoader,
  registryAdapters?: SkillRegistryAdapter[],
): SlashCommand {
  return {
    name: 'skill-update',
    description: 'Update installed skills from their GitHub source.',
    argsHint: '[name|ref] [--global] ' + previewHint,
    help: [
      '╔═══ Skill Update ═══╗',
      previewHelp,
      '',
      'Update installed skills from their GitHub source.',
      '',
      'Usage:',
      '  /skill-update                  Update GitHub skills in this project at their recorded refs',
      '  /skill-update <name>           Update a specific skill',
      '  /skill-update <user/repo@ref>  Update to a different ref',
      '  /skill-update <name> --global  Update a global skill',
    ].join('\n'),
    async run(args: string, ctx: Context) {
      const parsed = parseMutation(args, 'update');
      if ('message' in parsed) return parsed;
      const { target: nameOrRef, isGlobal, preview } = parsed;

      const installer = makeInstaller(skillLoader, ctx.projectRoot, registryAdapters);

      try {
        const result = preview
          ? await installer.checkForUpdates(nameOrRef, { global: isGlobal })
          : await installer.update(nameOrRef, { global: isGlobal });
        const lines: string[] = [];

        if ('available' in result) {
          lines.push('Read-only check (' + (isGlobal ? 'user' : 'project') + '). No changes made.');
          for (const item of result.available) {
            lines.push(
              'Update available: ' + item.name + ' (' + item.oldRef + ' → ' + item.newRef + ')',
            );
          }
        } else if (result.updated.length > 0) {
          lines.push(`Updated ${result.updated.length} skill(s):`);
          for (const u of result.updated) {
            lines.push(
              u.oldRef !== u.newRef
                ? `  ✓ ${u.name} (${u.oldRef} → ${u.newRef})`
                : `  ✓ ${u.name} (refreshed)`,
            );
          }
        }
        if (result.unchecked?.length) {
          lines.push(
            'Not checked (local imports): ' + result.unchecked.map((item) => item.name).join(', '),
          );
        }
        if (result.unchanged.length > 0) lines.push(`Up to date: ${result.unchanged.join(', ')}`);
        if (result.errors.length > 0) {
          for (const e of result.errors) lines.push(`  ✗ ${e.name}: ${e.error}`);
        }
        if (lines.length === (preview ? 1 : 0)) lines.push('No installed skills to update.');

        return { message: lines.join('\n') };
      } catch (err) {
        const msg = toErrorMessage(err);
        return { message: `✗ Update failed: ${msg}` };
      }
    },
  };
}

export function buildSkillUninstallCommand(skillLoader?: SkillLoader): SlashCommand {
  return {
    name: 'skill-uninstall',
    description: 'Remove an installed skill.',
    argsHint: '<name> [--global] ' + previewHint,
    help: [
      '╔═══ Skill Uninstall ═══╗',
      previewHelp,
      '',
      'Remove an installed skill and its files.',
      '',
      'Usage:',
      '  /skill-uninstall <name>             Remove from project skills',
      '  /skill-uninstall <name> --global    Remove from user-global skills',
    ].join('\n'),
    async run(args: string, ctx: Context) {
      const parsed = parseMutation(args, 'uninstall');
      if ('message' in parsed) return parsed;
      const { target: name, isGlobal, preview } = parsed;

      if (!name) {
        // List installed skills when no name given
        const installer = makeInstaller(skillLoader, ctx.projectRoot);
        const installed = await installer.listInstalled();
        if (installed.length === 0) return { message: 'No installed skills found.' };
        const scope = isGlobal ? 'user' : 'project';
        const filtered = installed.filter((s) => s.scope === scope);
        if (filtered.length === 0) {
          return { message: `No installed skills found (${scope} scope).` };
        }
        const lines = [`Installed skills (${scope}):`];
        for (const s of filtered) {
          lines.push(`  ${s.name}  ${s.source}@${s.ref}  (${s.installedAt.slice(0, 10)})`);
        }
        lines.push('', 'Use /skill-uninstall <name> to remove.');
        return { message: lines.join('\n') };
      }

      const installer = makeInstaller(skillLoader, ctx.projectRoot);

      try {
        if (preview) {
          const scope = isGlobal ? 'user' : 'project';
          const found = (await installer.listInstalled()).some(
            (s) => s.scope === scope && s.name === name,
          );
          return {
            message: found
              ? 'Would remove ' + name + ' (' + scope + ').'
              : 'Not installed: ' + name + ' (' + scope + ').',
          };
        }
        await installer.uninstall(name, { global: isGlobal });
        return { message: `✓ Skill "${name}" uninstalled.` };
      } catch (err) {
        const msg = toErrorMessage(err);
        return { message: `✗ Uninstall failed: ${msg}` };
      }
    },
  };
}

// ── Formatting helpers ────────────────────────────────────────────────────

function formatCount(n: number): string {
  // 999_950 is where one-decimal k rounds to 1000.0: carry to M instead.
  if (n >= 999_950) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}

function truncate(s: string, max: number): string {
  if (s.length <= max) return s;
  // Never end on the high half of a surrogate pair: a lone half prints as U+FFFD.
  let end = max - 1;
  const last = s.charCodeAt(end - 1);
  if (end > 0 && last >= 0xd800 && last <= 0xdbff) end -= 1;
  return `${s.slice(0, end)}…`;
}

interface ParsedRegistryToken {
  value: string;
  quoted: boolean;
}

function tokenizeRegistryArgs(input: string): ParsedRegistryToken[] {
  return (input.match(/"(?:\\.|[^"\\])*"|'[^']*'|\S+/g) ?? []).map((token) => {
    if (token.startsWith('"') && token.endsWith('"')) {
      return { value: token.slice(1, -1).replace(/\\(["\\])/g, '$1'), quoted: true };
    }
    if (token.startsWith("'") && token.endsWith("'")) {
      return { value: token.slice(1, -1), quoted: true };
    }
    return { value: token, quoted: false };
  });
}

function parsePositiveInt(raw: string): number | undefined {
  if (!/^[1-9]\d*$/.test(raw.trim())) return undefined;
  const n = Number(raw.trim());
  return Number.isSafeInteger(n) && n >= 1 ? n : undefined;
}
