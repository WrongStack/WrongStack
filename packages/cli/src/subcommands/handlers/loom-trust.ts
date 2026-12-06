import type { ItemKind, LibraryItem } from '@wrongstack/loom';
import type { SubcommandDeps } from '../contracts.js';
import { armedStore, type LoomSetup, loadLoom, trustStore, UsageError } from './loom-host.js';

const KIND_OF: Record<string, ItemKind> = {
  pipeline: 'pipeline',
  profile: 'profile',
  prompt: 'prompt',
};

function kindOf(flags: Record<string, string | boolean>): ItemKind {
  const raw = typeof flags['kind'] === 'string' ? flags['kind'] : 'pipeline';
  const kind = KIND_OF[raw];
  if (!kind) throw new UsageError('--kind is pipeline, profile or prompt');
  return kind;
}

async function confirm(deps: SubcommandDeps, question: string): Promise<boolean> {
  if (deps.flags?.['yes'] === true) return true;
  if (!deps.reader) return false;
  const answer = await deps.reader.readLine(`${question} [y/N] `);
  return /^y(es)?$/i.test(answer.trim());
}

function triggerIndex(flags: Record<string, string | boolean>): number | undefined {
  const raw = flags['trigger'];
  if (raw === undefined) return undefined;
  const n = Number(raw);
  if (typeof raw !== 'string' || !Number.isInteger(n) || n < 0) {
    throw new UsageError('--trigger is the index of a trigger in the pipeline (0, 1, …)');
  }
  return n;
}

/**
 * `trust`, `untrust`, `trusted`, `arm`, `disarm`, `armed`. Returns null for any
 * other action so the caller keeps dispatching.
 */
export async function trustCommands(
  action: string,
  args: string[],
  deps: SubcommandDeps,
  setup: LoomSetup,
): Promise<number | null> {
  const L = await loadLoom();
  const flags = deps.flags ?? {};
  const write = (text: string) => deps.renderer.write(text.endsWith('\n') ? text : `${text}\n`);
  const trust = trustStore(deps, setup);
  const armed = armedStore(setup);

  switch (action) {
    case 'trust': {
      const ref = args[1];
      if (!ref) throw new UsageError('trust <ref> [--kind profile|prompt] [--yes]');
      const kind = kindOf(flags);
      const item = await setup.library.read(kind, ref, 'project');
      if (item.ref.tier !== 'project') {
        write(`${L.formatRef(item.ref)} is not a project item; only project items need approval.`);
        return 0;
      }
      let items: LibraryItem[] = [item];
      const expect = typeof flags['expect'] === 'string' ? flags['expect'] : undefined;
      let reviewed = item.hash;
      if (kind === 'pipeline') {
        const review = await L.reviewPipeline(setup.library, item);
        items = review.items;
        reviewed = review.hash;
        write(`Project pipeline ${L.formatRef(item.ref)} can:`);
        for (const line of review.capabilities) write(`  - ${line}`);
        for (const line of review.dynamic)
          write(`  - chosen at run time (approve separately if it is a project item): ${line}`);
      } else {
        write(item.text);
      }
      if (expect && expect !== reviewed) {
        throw new L.LoomError(
          'validation',
          `${L.formatRef(item.ref)} changed since it was reviewed (${reviewed}, not ${expect}); review it again`,
        );
      }
      write('Items to approve (pinned to their current content):');
      for (const each of items)
        write(`  ${each.kind.padEnd(8)} ${L.formatRef(each.ref).padEnd(32)} ${each.hash}`);
      if (!(await confirm(deps, `Trust ${items.length} item(s) in this project?`))) {
        write('Not approved. Re-run with --yes to approve without a prompt.');
        return 1;
      }
      await trust.approve(items);
      write(`Approved ${items.length} item(s).`);
      return 0;
    }
    case 'untrust': {
      const ref = args[1];
      if (!ref) throw new UsageError('untrust <id> [--kind profile|prompt]');
      const id = L.parseRef(ref).id;
      const removed = await trust.revoke(kindOf(flags), id);
      write(removed ? `Revoked approval of project:${id}.` : `project:${id} was not approved.`);
      return 0;
    }
    case 'trusted': {
      const list = await trust.list();
      for (const entry of list)
        write(
          `${entry.kind.padEnd(8)} project:${entry.id.padEnd(28)} ${entry.hash}  ${entry.approvedAt}`,
        );
      if (!list.length) write('No project items are approved in this project.');
      return 0;
    }
    case 'arm': {
      const ref = args[1];
      if (!ref) throw new UsageError('arm <ref> [--trigger <index>]');
      const item = await setup.library.read('pipeline', ref, undefined, { forRun: true });
      const { pipeline } = setup.library.parsePipelineText(item.text, L.formatRef(item.ref));
      const wanted = triggerIndex(flags);
      const indexes = pipeline.triggers
        .map((t, i) => ({ t, i }))
        .filter(({ t, i }) => t.kind !== 'manual' && (wanted === undefined || wanted === i));
      if (!indexes.length) {
        throw new UsageError(
          wanted === undefined
            ? `${L.formatRef(item.ref)} declares no automatic trigger`
            : `${L.formatRef(item.ref)} has no automatic trigger at index ${wanted}`,
        );
      }
      for (const { t, i } of indexes) {
        await armed.arm(deps.projectRoot, item, i);
        write(
          `Armed ${L.formatRef(item.ref)} trigger ${i} (${t.kind}). It fires while \`wstack loom serve\` runs.`,
        );
      }
      return 0;
    }
    case 'disarm': {
      const ref = args[1];
      if (!ref) throw new UsageError('disarm <ref> [--trigger <index>]');
      const item = await setup.library.read('pipeline', ref);
      const n = await armed.disarm(deps.projectRoot, L.formatRef(item.ref), triggerIndex(flags));
      write(`Disarmed ${n} trigger(s).`);
      return 0;
    }
    case 'armed': {
      const list = await armed.list(deps.projectRoot);
      for (const entry of list) {
        const current = await setup.library.read('pipeline', entry.ref).catch(() => null);
        const state = !current
          ? 'missing'
          : current.hash === entry.hash
            ? 'armed'
            : 'paused: pipeline changed, arm again';
        write(`${entry.ref} trigger ${entry.trigger}  ${state}  since ${entry.armedAt}`);
      }
      if (!list.length) write('No triggers are armed in this project.');
      return 0;
    }
    default:
      return null;
  }
}
