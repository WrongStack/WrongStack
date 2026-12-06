import { promises as fsp } from 'node:fs';
import * as path from 'node:path';
import type { ItemKind } from '@wrongstack/loom';
import type { SubcommandDeps } from '../contracts.js';
import { type LoomSetup, loadLoom, UsageError } from './loom-host.js';

const KIND_OF: Record<string, ItemKind> = {
  pipeline: 'pipeline',
  profile: 'profile',
  prompt: 'prompt',
};

export function kindFlag(flags: Record<string, string | boolean>): ItemKind {
  const raw = typeof flags['kind'] === 'string' ? flags['kind'] : 'pipeline';
  const kind = KIND_OF[raw];
  if (!kind) throw new UsageError('--kind is pipeline, profile or prompt');
  return kind;
}

/**
 * Which writable library a command targets: `--tier user` (default) or
 * `--tier project`. A value flag on purpose: the global parser gives any flag
 * that is not a registered boolean the next token, so a bare `--project`
 * would swallow the argument after it.
 */
export function targetTier(flags: Record<string, string | boolean>): 'user' | 'project' {
  const raw = flags['tier'];
  if (raw === undefined || raw === 'user') return 'user';
  if (raw === 'project') return 'project';
  throw new UsageError('--tier is user or project');
}

function stringFlag(flags: Record<string, string | boolean>, name: string): string | undefined {
  const value = flags[name];
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

/**
 * `save`, `delete`, `export`, `import`. Returns null for any other action so
 * the caller keeps dispatching. Hosts (the WebUI) call these as child
 * processes and pin each write to what the person saw: `--base` for save,
 * `--expect` for delete and import.
 */
export async function libraryCommands(
  action: string,
  args: string[],
  deps: SubcommandDeps,
  setup: LoomSetup,
): Promise<number | null> {
  const L = await loadLoom();
  const flags = deps.flags ?? {};
  const json = flags['json'] === true;
  const write = (text: string) => deps.renderer.write(text.endsWith('\n') ? text : `${text}\n`);
  const { library } = setup;

  switch (action) {
    case 'save': {
      const id = args[1];
      const file = stringFlag(flags, 'file');
      if (!id || !file) {
        throw new UsageError(
          'save <id> --file <path> [--kind profile|prompt] [--tier project] [--base <hash>|--base new]',
        );
      }
      const kind = kindFlag(flags);
      const tier = targetTier(flags);
      const text = await fsp.readFile(path.resolve(deps.cwd, file), 'utf8');
      const base = stringFlag(flags, 'base');
      if (base) {
        const current = await library.read(kind, `${tier}:${id}`).catch(() => null);
        if (base === 'new' ? current !== null : current?.hash !== base) {
          throw new L.LoomError(
            'validation',
            current
              ? `${tier}:${id} changed since it was opened (now ${current.hash}); reload it`
              : `${tier}:${id} no longer exists; save it as new`,
          );
        }
      }
      const item = await library.save(kind, tier, id, text);
      if (json) write(JSON.stringify({ ref: L.formatRef(item.ref), kind, hash: item.hash }));
      else write(`Saved ${L.formatRef(item.ref)} (${item.hash})`);
      return 0;
    }
    case 'delete': {
      const id = args[1];
      if (!id) {
        throw new UsageError('delete <id> [--kind ...] [--tier project] [--expect <hash>] [--yes]');
      }
      const kind = kindFlag(flags);
      const tier = targetTier(flags);
      if (flags['yes'] !== true) {
        const answer = deps.reader
          ? await deps.reader.readLine(`Delete ${kind} ${tier}:${id}? Revisions are kept. [y/N] `)
          : '';
        if (!/^y(es)?$/i.test(answer.trim())) {
          write('Not deleted. Re-run with --yes to delete without a prompt.');
          return 1;
        }
      }
      await library.remove(kind, tier, id, stringFlag(flags, 'expect'));
      write(`Deleted ${tier}:${id}; \`wstack loom history ${id}\` lists its revisions.`);
      return 0;
    }
    case 'export': {
      const ref = args[1];
      if (!ref) throw new UsageError('export <ref> [--out bundle.loom.json]');
      const bundle = await L.exportBundle(library, ref);
      const text = `${JSON.stringify(bundle, null, 2)}\n`;
      const out = stringFlag(flags, 'out');
      if (!out) {
        deps.renderer.write(text);
        return 0;
      }
      await fsp.writeFile(path.resolve(deps.cwd, out), text, 'utf8');
      write(`Exported ${bundle.items.length} item(s) to ${out} (${bundle.hash})`);
      return 0;
    }
    case 'import': {
      const file = args[1];
      if (!file) {
        throw new UsageError(
          'import <bundle.loom.json> [--tier project] [--expect <hash>] [--yes]',
        );
      }
      const tier = targetTier(flags);
      const bundle = L.readBundle(await fsp.readFile(path.resolve(deps.cwd, file), 'utf8'));
      const expect = stringFlag(flags, 'expect');
      if (expect && expect !== bundle.hash) {
        throw new L.LoomError(
          'validation',
          `The bundle is ${bundle.hash}, not the ${expect} that was reviewed`,
        );
      }
      const plan = await L.planImport(library, bundle, tier);
      write(`Bundle ${bundle.root} (${bundle.hash}) into the ${tier} library:`);
      for (const item of plan) {
        const state = item.same ? 'unchanged' : item.current === undefined ? 'new' : 'replaces';
        write(`  ${item.kind.padEnd(8)} ${item.id.padEnd(32)} ${state}`);
      }
      write('It can:');
      for (const line of L.describeBundle(library, bundle)) write(`  - ${line}`);
      if (flags['yes'] !== true) {
        const answer = deps.reader ? await deps.reader.readLine('Import these items? [y/N] ') : '';
        if (!/^y(es)?$/i.test(answer.trim())) {
          write('Not imported. Re-run with --yes to import without a prompt.');
          return 1;
        }
      }
      const written = await L.applyImport(library, bundle, tier);
      write(`Imported ${written.length} item(s).`);
      if (tier === 'project' && written.length) {
        write(`Project items run only after \`wstack loom trust ${bundle.root}\`.`);
      }
      return 0;
    }
    default:
      return null;
  }
}
