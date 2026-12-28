import { existsSync, promises as fsp } from 'node:fs';
import * as path from 'node:path';
import type { ItemKind, LoomEngine, RunOutcome } from '@wrongstack/loom';
import type { SubcommandDeps, SubcommandHandler } from '../contracts.js';
import {
  allowFlag,
  createEngine,
  describeEvent,
  fmtCost,
  type LoomSetup,
  loadLoom,
  loomSetup,
  UsageError,
} from './loom-host.js';
import { kindFlag, libraryCommands, targetTier } from './loom-library.js';
import { serveCommand } from './loom-serve.js';
import { trustCommands } from './loom-trust.js';
import { LOOM_USAGE as USAGE } from './loom-usage.js';

const KINDS: Record<string, ItemKind> = {
  pipelines: 'pipeline',
  pipeline: 'pipeline',
  profiles: 'profile',
  profile: 'profile',
  prompts: 'prompt',
  prompt: 'prompt',
};

/** `name=value` pairs; input coercion types them against the pipeline's inputs. */
function parseInputPairs(pairs: readonly string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const pair of pairs) {
    const eq = pair.indexOf('=');
    if (eq <= 0) throw new UsageError(`Inputs are name=value, got '${pair}'`);
    out[pair.slice(0, eq)] = pair.slice(eq + 1);
  }
  return out;
}

/** `--approval-seq <seq>`: answer only the approval carrying this journal seq. */
function approvalSeqFlag(value: string | boolean | undefined): number | undefined {
  if (value === undefined || value === false) return undefined;
  const seq = typeof value === 'string' ? Number(value) : NaN;
  if (!Number.isInteger(seq) || seq <= 0) {
    throw new UsageError('--approval-seq must be the journal seq of the approval');
  }
  return seq;
}

/** A `prune` retention flag. A missing or blank value must not read as 1 or 0: it deletes runs. */
function retentionFlag(name: string, value: string | boolean | undefined, fallback: number) {
  if (value === undefined) return fallback;
  const count = typeof value === 'string' && value.trim() ? Number(value) : Number.NaN;
  if (!Number.isInteger(count) || count < 0) {
    throw new UsageError(`--${name} must be a non-negative integer`);
  }
  return count;
}

async function pipelineSource(
  arg: string,
  cwd: string,
  projectLibrary: string,
): Promise<{ ref: string } | { text: string; label: string }> {
  if (/\.(ya?ml|json)$/i.test(arg)) {
    const file = path.resolve(cwd, arg);
    // A file inside the project library runs as that library item, so trust applies.
    const inLibrary = path.relative(path.join(projectLibrary, 'pipelines'), file);
    const libraryId = /^([a-z0-9][a-z0-9._-]*)\.loom\.yaml$/.exec(inLibrary)?.[1];
    if (libraryId) return { ref: 'project:' + libraryId };
    if (existsSync(file)) return { text: await fsp.readFile(file, 'utf8'), label: file };
  }
  return { ref: arg };
}

function exitCode(outcome: RunOutcome): number {
  switch (outcome.status) {
    case 'success':
      return 0;
    case 'waiting':
      return 3;
    case 'interrupted':
      return 130;
    default:
      return 1;
  }
}

async function drive(
  deps: SubcommandDeps,
  setup: LoomSetup,
  json: boolean,
  action: (engine: LoomEngine, signal: AbortSignal) => Promise<RunOutcome>,
): Promise<number> {
  const write = (line: string) => deps.renderer.write(`${line}\n`);
  const allow = await allowFlag(deps.flags ?? {});
  const engine = createEngine(deps, setup, {
    allow,
    onEvent: (runId, event) => {
      if (json) return;
      if (event.type === 'run.started') write(`Loom run ${runId}`);
      const line = describeEvent(event);
      if (line) write(line);
    },
    onNotice: (_runId, message) => {
      if (!json) write(`  … ${message}`);
    },
  });
  const ac = new AbortController();
  const onSigint = () => {
    if (!json) write('  … pausing; resume with `wstack loom resume <run-id>`');
    ac.abort();
  };
  process.once('SIGINT', onSigint);
  try {
    const outcome = await action(engine, ac.signal);
    if (json) {
      write(
        JSON.stringify({
          runId: outcome.runId,
          status: outcome.status,
          error: outcome.error ?? null,
          costUsd: outcome.state.costUsd,
          output: outcome.state.output ?? null,
          nodes: outcome.state.nodes,
          vars: outcome.state.vars,
        }),
      );
    } else if (outcome.status === 'interrupted') {
      write(`Paused. Resume with: wstack loom resume ${outcome.runId}`);
    } else if (outcome.status === 'waiting') {
      write('Waiting for approval. See: wstack loom pending');
    }
    return exitCode(outcome);
  } finally {
    process.removeListener('SIGINT', onSigint);
  }
}

async function main(args: string[], deps: SubcommandDeps): Promise<number> {
  const flags = deps.flags ?? {};
  const action = args[0] ?? 'help';
  const write = (text: string) => deps.renderer.write(text.endsWith('\n') ? text : `${text}\n`);
  if (flags['help'] || action === 'help') {
    write(USAGE);
    return 0;
  }
  const L = await loadLoom();
  const setup = loomSetup(deps);
  const { library, runs } = setup;
  const tier = () => targetTier(flags);
  const json = flags['json'] === true;
  const handled =
    (await trustCommands(action, args, deps, setup)) ??
    (await libraryCommands(action, args, deps, setup));
  if (handled !== null) return handled;

  switch (action) {
    case 'list': {
      const kind = args[1] ? KINDS[args[1]] : undefined;
      if (args[1] && !kind) throw new UsageError('list pipelines|profiles|prompts');
      const items = await library.list(kind);
      for (const item of items) {
        const title = item.title ? `  ${item.title}` : '';
        write(`${item.kind.padEnd(8)} ${L.formatRef(item.ref).padEnd(36)}${title}`);
      }
      if (!items.length) write('The library is empty.');
      return 0;
    }
    case 'show': {
      const ref = args[1];
      if (!ref) throw new UsageError('show <ref>');
      const kind = flags['kind'] ? kindFlag(flags) : 'pipeline';
      write((await library.read(kind, ref)).text);
      return 0;
    }
    case 'validate': {
      const arg = args[1];
      if (!arg) throw new UsageError('validate <ref|file>');
      const source = await pipelineSource(arg, deps.cwd, setup.projectLibrary);
      const { pipeline, issues } =
        'ref' in source
          ? await library.loadPipeline(source.ref)
          : library.parsePipelineText(source.text, source.label);
      write(issues.length ? L.formatIssues(issues) : `${pipeline.id}: valid`);
      return L.hasErrors(issues) ? 1 : 0;
    }
    case 'run': {
      const arg = args[1];
      if (!arg) throw new UsageError('run <ref|file> [name=value ...]');
      let inputs = parseInputPairs(args.slice(2));
      if (typeof flags['inputs-file'] === 'string') {
        const fromFile = JSON.parse(
          await fsp.readFile(path.resolve(deps.cwd, flags['inputs-file']), 'utf8'),
        );
        inputs = { ...fromFile, ...inputs };
      }
      // A reviewed launch must resolve as a library item, never a similarly named file.
      const expectedRevision = flags['expected-revision'];
      if (
        expectedRevision !== undefined &&
        (typeof expectedRevision !== 'string' || !expectedRevision)
      ) {
        throw new UsageError('--expected-revision needs the revision from loom_inspect');
      }
      const pipeline = expectedRevision
        ? { ref: arg, expectedRevision }
        : await pipelineSource(arg, deps.cwd, setup.projectLibrary);
      // --run-id: a host (the WebUI) names the run up front so it can follow it.
      const runId = typeof flags['run-id'] === 'string' ? flags['run-id'] : undefined;
      if (runId && !/^lr_[0-9]{14}_[0-9a-f]{6}$/.test(runId)) {
        throw new UsageError('--run-id looks like lr_<14 digits>_<6 hex>');
      }
      const detail = typeof flags['trigger-detail'] === 'string' ? flags['trigger-detail'] : 'cli';
      return drive(deps, setup, json, (engine, signal) =>
        engine.start(
          {
            pipeline,
            inputs,
            trigger: { kind: 'manual', detail },
            ...(runId ? { runId } : {}),
            limits: {
              maxCostUsd:
                flags['run-cost-usd'] === undefined
                  ? undefined
                  : Number(String(flags['run-cost-usd'])),
              maxWallMs:
                flags['run-wall-ms'] === undefined
                  ? undefined
                  : Number(String(flags['run-wall-ms'])),
            },
          },
          signal,
        ),
      );
    }
    case 'resume': {
      const runId = args[1];
      if (!runId) throw new UsageError('resume <run-id>');
      return drive(deps, setup, json, (engine, signal) => engine.drive(runId, signal));
    }
    case 'retry': {
      const runId = args[1];
      if (!runId) throw new UsageError('retry <run-id> [--node <id>]');
      const node = typeof flags['node'] === 'string' ? flags['node'] : undefined;
      const by = typeof flags['by'] === 'string' ? flags['by'] : 'cli';
      const from = await createEngine(deps, setup).retry(runId, node, by);
      if (!json) write(`Retrying ${runId} from '${from}'`);
      return drive(deps, setup, json, (engine, signal) => engine.drive(runId, signal));
    }
    case 'skip': {
      const runId = args[1];
      if (!runId) throw new UsageError('skip <run-id> [--node <id>] [--value <json>]');
      const node = typeof flags['node'] === 'string' ? flags['node'] : undefined;
      const by = typeof flags['by'] === 'string' ? flags['by'] : 'cli';
      let value: unknown = null;
      if (typeof flags['value'] === 'string') {
        try {
          value = JSON.parse(flags['value']);
        } catch {
          throw new UsageError('--value is JSON, e.g. --value \'{"verdict":"pass"}\'');
        }
      }
      const from = await createEngine(deps, setup).skip(runId, node, value, by);
      if (!json) write(`Skipping '${from}' in ${runId}`);
      return drive(deps, setup, json, (engine, signal) => engine.drive(runId, signal));
    }
    case 'pending': {
      const pending = await createEngine(deps, setup).pendingApprovals();
      for (const item of pending) {
        const expires = item.request.expiresAt
          ? `  (decides itself at ${item.request.expiresAt})`
          : '';
        write(`${item.runId}  ${item.pipelineId}/${item.request.node}: ${item.request.message}`);
        write(
          `    wstack loom approve ${item.runId} <${item.request.options.join('|')}>${expires}`,
        );
      }
      if (!pending.length) write('No approvals are waiting.');
      return 0;
    }
    case 'approve': {
      const [, runId, choice] = args;
      if (!runId || !choice) throw new UsageError('approve <run-id> <choice>');
      const by = typeof flags['by'] === 'string' ? flags['by'] : 'cli';
      const approvalSeq = approvalSeqFlag(flags['approval-seq']);
      const root = await createEngine(deps, setup).resolveApproval(
        runId,
        choice,
        by,
        approvalSeq === undefined ? {} : { approvalSeq },
      );
      if (!json) write(`Recorded '${choice}'. Continuing ${root}`);
      return drive(deps, setup, json, (engine, signal) => engine.drive(root, signal));
    }
    case 'cancel': {
      const runId = args[1];
      if (!runId) throw new UsageError('cancel <run-id>');
      const result = await createEngine(deps, setup).cancel(runId);
      if (result === 'requested') write(`Asked the process driving ${runId} to cancel it`);
      else if (result === 'not-running') write(`${runId} is not running`);
      else write(`Cancelled ${runId}`);
      return 0;
    }
    case 'pause': {
      const runId = args[1];
      if (!runId) throw new UsageError('pause <run-id>');
      const asked = await createEngine(deps, setup).requestPause(runId);
      write(
        asked
          ? `Asked the process driving ${runId} to pause it; resume with wstack loom resume ${runId}`
          : `Nothing is driving ${runId}`,
      );
      return asked ? 0 : 1;
    }
    case 'prune': {
      const days = retentionFlag('days', flags['days'], 30);
      // `--keep` is a switch for `wstack remote`, so the parser leaves the
      // number of `--keep <n>` behind as a positional.
      const [bareCount, ...extra] = args.slice(1);
      const keepIsBare = flags['keep'] === true;
      const keep = retentionFlag('keep', keepIsBare ? (bareCount ?? '') : flags['keep'], 20);
      if (extra.length > 0 || (bareCount !== undefined && !keepIsBare)) {
        throw new UsageError('prune [--days <n>] [--keep <n>] [--yes]');
      }
      const before = Date.now() - days * 86_400_000;
      const plan = await runs.prunePlan({ before, keep });
      const planned = plan.remove.map((meta) => meta.runId);
      if (flags['yes'] !== true) {
        if (json) {
          write(
            JSON.stringify({
              dryRun: true,
              before: new Date(before).toISOString(),
              keep,
              remove: planned,
              kept: plan.kept.map((meta) => meta.runId),
            }),
          );
          return 0;
        }
        for (const meta of plan.remove) {
          write(
            `remove  ${meta.runId}  ${meta.status.padEnd(11)} ${meta.pipelineId}  ${meta.updatedAt}`,
          );
        }
        if (!plan.remove.length) {
          write(`Nothing to prune (${plan.kept.length} run(s) kept).`);
        } else {
          write(
            `${plan.remove.length} run(s) would be removed; pass --yes to delete them ` +
              `(kept: ${plan.kept.length}, newest kept: ${keep}).`,
          );
        }
        return 0;
      }
      // Delete exactly the plan that was printed; `prune` revalidates each run.
      const result = await runs.prune({ before, keep }, planned);
      if (json) {
        write(
          JSON.stringify({
            dryRun: false,
            before: new Date(before).toISOString(),
            keep,
            removed: result.removed.map((meta) => meta.runId),
            failed: result.failed,
          }),
        );
      } else {
        for (const meta of result.removed) write(`removed ${meta.runId}`);
        for (const failure of result.failed) {
          write(`kept    ${failure.runId}: ${failure.reason}`);
        }
        write(
          `Pruned ${result.removed.length} run(s); ${result.failed.length} kept after a liveness check.`,
        );
      }
      return result.failed.length ? 1 : 0;
    }
    case 'runs': {
      const list = await runs.list();
      for (const meta of list.slice(0, 30)) {
        const cost = meta.totals ? fmtCost(meta.totals.costUsd) : '';
        const child = meta.parent ? `  ↳ ${meta.parent.runId}` : '';
        write(
          `${meta.runId}  ${meta.status.padEnd(11)} ${meta.pipelineId}${cost}  ${meta.createdAt}${child}`,
        );
      }
      if (!list.length) write('No Loom runs in this project yet.');
      return 0;
    }
    case 'logs': {
      const runId = args[1];
      if (!runId) throw new UsageError('logs <run-id>');
      const meta = await runs.readMeta(runId);
      write(`${meta.runId} ${meta.pipelineId} (${meta.status})`);
      for (const event of await runs.events(runId)) {
        const line = describeEvent(event);
        if (line) write(`${event.at.slice(11, 19)} ${line}`);
      }
      return 0;
    }
    case 'duplicate': {
      const [, from, newId] = args;
      if (!from || !newId) throw new UsageError('duplicate <ref> <new-id> [--tier project]');
      const item = await library.duplicate(
        flags['kind'] ? kindFlag(flags) : 'pipeline',
        from,
        tier(),
        newId,
      );
      write(`Saved ${L.formatRef(item.ref)} → ${item.file}`);
      return 0;
    }
    case 'history': {
      const id = args[1];
      if (!id) throw new UsageError('history <id> [--tier project] [--kind ...]');
      const list = await library.history(kindFlag(flags), tier(), id);
      for (const rev of list) write(`${rev.hash}  ${rev.savedAt}`);
      if (!list.length) write('No saved revisions.');
      return 0;
    }
    case 'restore': {
      const [, id, hash] = args;
      if (!id || !hash) throw new UsageError('restore <id> <hash> [--tier project] [--kind ...]');
      const item = await library.restore(kindFlag(flags), tier(), id, hash);
      write(`Restored ${L.formatRef(item.ref)} to ${hash}`);
      return 0;
    }
    case 'serve':
      return serveCommand(deps, setup);
    case 'where':
      write(`user library:    ${setup.userRoot}`);
      write(`project library: ${setup.projectLibrary}`);
      write(`run state:       ${setup.stateRoot}`);
      return 0;
    default:
      write(USAGE);
      return 2;
  }
}

export const loomCmd: SubcommandHandler = async (args, deps) => {
  const L = await loadLoom();
  try {
    return await main(args, deps);
  } catch (err) {
    if (err instanceof UsageError) {
      deps.renderer.write(`loom: ${err.message}\n`);
      return 2;
    }
    if (err instanceof L.LoomError) {
      deps.renderer.write(`loom: ${err.message}\n`);
      if (err.issues.length) deps.renderer.write(`${L.formatIssues(err.issues)}\n`);
      // A stale answer is a refused request, not a run failure: like a bad
      // choice it exits 2, which is also what tells a driving host to report it.
      return err.kind === 'validation' || err.kind === 'not-found' || err.kind === 'stale-approval'
        ? 2
        : 1;
    }
    throw err;
  }
};
