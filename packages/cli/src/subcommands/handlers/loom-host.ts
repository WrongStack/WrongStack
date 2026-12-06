import * as path from 'node:path';
import { stripFrontmatter } from '@wrongstack/core/skills';
import { buildChildEnv } from '@wrongstack/core/utils';
import { assertNotPrivateHost } from '@wrongstack/core/utils/ip-guard';
import type { LoomEngine, LoomEvent, LoomLibrary, RunStore, SkillSource } from '@wrongstack/loom';
import type { SubcommandDeps } from '../contracts.js';
import { kanbanPort } from './loom-kanban.js';
import { scriptRunner } from './loom-script.js';

type LoomModule = typeof import('@wrongstack/loom');

let loaded: LoomModule | undefined;

/**
 * Loaded on first use: a workspace package imported statically would be hoisted
 * into the CLI bundle's eager imports (see subcommands/index.ts).
 */
export async function loadLoom(): Promise<LoomModule> {
  loaded ??= await import('@wrongstack/loom');
  return loaded;
}

function loom(): LoomModule {
  if (!loaded) throw new Error('Loom is not loaded; call loadLoom() first');
  return loaded;
}

/** Command-line misuse; reported like a Loom validation error (exit 2). */
export class UsageError extends Error {}

export interface LoomSetup {
  library: LoomLibrary;
  runs: RunStore;
  /** `<projectState>/loom`: runs, locks, trigger state. */
  stateRoot: string;
  userRoot: string;
  projectLibrary: string;
}

export type HostDeps = Pick<
  SubcommandDeps,
  'paths' | 'projectRoot' | 'skillLoader' | 'config' | 'toolRegistry'
>;

/**
 * `--allow fs.write,...`: capabilities the user grants script nodes on top of
 * the read-only default. Only ever from the command line, never the pipeline.
 */
export async function allowFlag(flags: Record<string, string | boolean>): Promise<string[]> {
  if (flags['allow'] === undefined) return [];
  const { parseCapabilityGrants } = await import('../../tool-gateway.js');
  try {
    return parseCapabilityGrants(flags['allow']);
  } catch (err) {
    throw new UsageError((err as Error).message);
  }
}

export function loomSetup(deps: Pick<SubcommandDeps, 'paths' | 'projectRoot'>): LoomSetup {
  const L = loom();
  const userRoot = path.join(deps.paths.globalRoot, 'loom');
  const projectLibrary = path.join(deps.projectRoot, '.wrongstack', 'loom');
  const stateRoot = path.join(deps.paths.projectDir, 'loom');
  const library = new L.LoomLibrary({
    userRoot,
    projectRoot: projectLibrary,
    revisionsRoot: {
      user: path.join(userRoot, '.revisions'),
      project: path.join(stateRoot, 'revisions'),
    },
  });
  const setup: LoomSetup = {
    library,
    runs: new L.RunStore(path.join(stateRoot, 'runs')),
    stateRoot,
    userRoot,
    projectLibrary,
  };
  // Every run-time read of a project-tier item needs the user's approval (design §9).
  library.setRunGuard(trustStore(deps, setup).guard());
  return setup;
}

/** Approvals of project-tier items, kept in the user's own state, never in the repo. */
export function trustStore(
  deps: Pick<SubcommandDeps, 'projectRoot'>,
  setup: Pick<LoomSetup, 'userRoot'>,
) {
  return new (loom().TrustStore)(path.join(setup.userRoot, 'trust.json'), deps.projectRoot);
}

/** Triggers the user armed, pinned to pipeline content. */
export function armedStore(setup: Pick<LoomSetup, 'userRoot'>) {
  return new (loom().ArmedStore)(path.join(setup.userRoot, 'armed.json'));
}

function skillSource(deps: HostDeps): SkillSource | undefined {
  const loader = deps.skillLoader;
  if (!loader) return undefined;
  return {
    load: async (names) => {
      const out: { name: string; body: string }[] = [];
      for (const name of names) {
        if (!(await loader.find(name))) continue;
        const body = stripFrontmatter(await loader.readBody(name)).trim();
        if (body) out.push({ name, body });
      }
      return out;
    },
  };
}

export interface EngineHooks {
  onEvent?: ((runId: string, event: LoomEvent) => void) | undefined;
  onNotice?: ((runId: string, message: string) => void) | undefined;
  ownerId?: string | undefined;
  /** Script-node capability grants, from {@link allowFlag}. */
  allow?: string[] | undefined;
}

/** The one place the CLI builds a Loom engine, so every command gets the same ports. */
export function createEngine(
  deps: HostDeps,
  setup: LoomSetup,
  hooks: EngineHooks = {},
): LoomEngine {
  const L = loom();
  return new L.LoomEngine({
    library: setup.library,
    runs: setup.runs,
    projectRoot: deps.projectRoot,
    stateRoot: setup.stateRoot,
    ownerId: hooks.ownerId ?? `cli:${process.pid}`,
    ports: {
      agent: new L.ChildAgentRunner(),
      shell: new L.FileShellRunner(),
      baseEnv: () => buildChildEnv(),
      process: L.defaultProcessControl,
      skills: skillSource(deps),
      treeFingerprint: L.gitTreeFingerprint,
      http: new L.FetchHttpClient(assertNotPrivateHost),
      kanban: kanbanPort(deps.projectRoot),
      script: scriptRunner(deps, deps.projectRoot, hooks.allow ?? []),
      notifier: {
        notify: async (channel, text, info) => {
          if (channel !== 'run') {
            throw new L.LoomError(
              'unsupported',
              `notify channel '${channel}' is not available here; use 'run'`,
            );
          }
          hooks.onNotice?.(info.runId, `notify ${info.node}: ${text}`);
        },
      },
    },
    onEvent: hooks.onEvent,
    onNotice: hooks.onNotice,
  });
}

export function fmtCost(usd: number | undefined): string {
  return usd === undefined ? '' : ` $${usd.toFixed(4)}`;
}

function fmtMs(ms: number | undefined): string {
  if (ms === undefined) return '';
  return ms < 1000 ? ` ${ms}ms` : ` ${(ms / 1000).toFixed(1)}s`;
}

/** One human line per journal event (null = not worth a line). */
export function describeEvent(event: LoomEvent): string | null {
  switch (event.type) {
    case 'run.resumed':
      return '↻ resumed';
    case 'run.retried':
      return `↻ retry from ${event.node} (by ${event.by})`;
    case 'run.skipped':
      return `⤼ skip ${event.node} with a given result (by ${event.by})`;
    case 'node.started':
      return `▶ ${event.node}${event.attempt > 1 ? ` (attempt ${event.attempt})` : ''}`;
    case 'node.finished': {
      const r = event.result;
      const mark = r.ok ? '✓' : '✗';
      const detail = r.error ? ` ${r.error.kind}: ${r.error.message.split('\n')[0]}` : '';
      return `  ${mark} ${event.node}${fmtCost(r.usage?.costUsd)}${fmtMs(r.usage?.elapsedMs)}${detail}`;
    }
    case 'node.child':
      return `  ↳ ${event.node}[${event.index}] child run ${event.childRunId}`;
    case 'approval.requested':
      return `  ? ${event.request.node}: ${event.request.message} [${event.request.options.join('|')}]`;
    case 'approval.resolved':
      return `  ✓ ${event.node}: ${event.choice || '(no answer)'} by ${event.by}`;
    case 'edge.taken':
      if (event.reason === 'loop-exhausted') return `  ⟲ loop bound reached → ${event.to}`;
      if (event.reason === 'loop-stalled') return `  ⟲ no progress between rounds → ${event.to}`;
      if (event.traversals !== undefined)
        return `  ⟲ ${event.from} → ${event.to} (round ${event.traversals + 1})`;
      return null;
    case 'run.finished':
      return event.status === 'success'
        ? '■ success'
        : `■ ${event.status}${event.error ? `: ${event.error.kind}: ${event.error.message}` : ''}`;
    default:
      return null;
  }
}
