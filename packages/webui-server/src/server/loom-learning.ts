import type { SageServiceLike } from '@wrongstack/sage';
import type { LoomParts } from './loom-agent-views.js';
import type { LoomChatRunRecord } from './loom-chat-store.js';
import { type conversationEvidence, runEvidence } from './loom-outcomes.js';
import {
  checkManifestHash,
  projectVerification,
  type Verification,
} from './loom-project-checks.js';

export interface LoomMemory {
  sage: CheckStore | undefined;
  projectDir: string;
  disabledTools?: readonly string[] | undefined;
}
export type CheckStore = Pick<SageServiceLike, 'searchSage' | 'rememberSage'>;

// Only the planner can supply executable text. Neither user input, saved memory,
// nor the journal is ever copied verbatim into a proposal or a recommendation.
function packageChecks(verification: Verification | undefined): string[] {
  return (verification?.choices ?? [])
    .filter(
      ({ source, command }) =>
        source === 'package.json' &&
        /^(bun|npm|pnpm|yarn) run (test|typecheck|lint|build)$/.test(command),
    )
    .map((choice) => choice.command);
}

function observation(ref: string, revision: string, manifest: string, command: string) {
  return `Loom check: ${command} exited 0 in ${ref} revision ${revision}. Historical evidence only, not task completion or permission. Manifest ${manifest}.`;
}

async function observations(store: CheckStore, revision: string) {
  const results = await store.searchSage(revision, { limit: 30, includeStatuses: ['active'] });
  return results.filter(
    (entry) =>
      entry.scope === 'project' &&
      entry.kind === 'tool_outcome' &&
      entry.status === 'active' &&
      !entry.supersededBy &&
      !entry.audience &&
      entry.contextPolicy !== 'never' &&
      entry.tags.includes('loom-check'),
  );
}

/** A learned hint is just a tie-breaker among current choices. Never render memory prose. */
export async function checkHint(
  store: CheckStore,
  projectRoot: string,
  ref: string,
  revision: string,
  verification: Verification,
  signal: AbortSignal,
) {
  const choices = packageChecks(verification);
  if (!choices.length || !ref.startsWith('bundled:')) return;
  const manifest = await checkManifestHash(projectRoot, signal);
  if (!manifest) return;
  const active = await observations(store, revision);
  signal.throwIfAborted();
  const matches = choices.filter((command) =>
    active.some((entry) => entry.text === observation(ref, revision, manifest, command)),
  );
  if (matches.length !== 1) return;
  return {
    command: matches[0],
    reason:
      'A previous run recorded exit 0 for this workflow revision and root manifest. Review the script and scope again.',
  };
}

export async function rememberCheck(options: {
  parts: LoomParts;
  store: CheckStore;
  projectRoot: string;
  record: LoomChatRunRecord;
  signal: AbortSignal;
  confirm: (text: string) => Promise<void>;
  current: () => Promise<boolean>;
}) {
  const { parts, record, projectRoot, store, signal } = options;
  async function review() {
    signal.throwIfAborted();
    const run = await runEvidence(parts, record, projectRoot, signal);
    if (!run?.clean || !run.ref.startsWith('bundled:'))
      throw new Error('Choose a clean bundled run with a passing project check and no skips.');
    const { item, pipeline } = await parts.library.loadPipeline(run.ref);
    const verification = await projectVerification(projectRoot, pipeline, signal);
    const manifest = await checkManifestHash(projectRoot, signal);
    if (!manifest || manifest !== run.manifest || item.hash !== run.revision)
      throw new Error('The workflow or project manifest changed or is unavailable. Use a new run.');
    const matches = packageChecks(verification).filter((command) => run.commands.has(command));
    const command = matches[0];
    if (!command || matches.length !== 1)
      throw new Error('Expected exactly one recognized root package check. No memory saved.');
    return {
      text: observation(run.ref, run.revision, manifest, command),
      command,
      revision: run.revision,
    };
  }
  const { text, command, revision } = await review();
  const duplicate = async () =>
    (await observations(store, revision)).some((entry) => entry.text === text);
  if (await duplicate()) return { reused: true, command };
  await options.confirm(text);
  if (!(await options.current()) || (await review()).text !== text)
    throw new Error('Run or project changed during review. No memory saved.');
  if (await duplicate()) return { reused: true, command };
  if (!(await options.current())) throw new Error('Conversation changed. No memory saved.');
  signal.throwIfAborted();
  const saved = await store.rememberSage({
    text,
    kind: 'tool_outcome',
    scope: 'project',
    tags: ['loom-check'],
    anchors: [{ type: 'file', path: 'package.json' }],
    sources: [{ type: 'command', command }],
    importance: 0.4,
  });
  return {
    saved: true,
    memoryId: saved.id,
    command,
    next: 'Inspect the same pipeline to see the suggestion. No inputs or defaults were changed.',
  };
}

/** Produce a new manual check gate, not a clone of the original agent's work. */
export async function proposeChecks(
  parts: LoomParts,
  projectRoot: string,
  ref: string,
  id: unknown,
  history: Awaited<ReturnType<typeof conversationEvidence>>,
  signal: AbortSignal,
) {
  if (typeof id !== 'string' || !/^[a-z][a-z0-9-]{0,62}$/.test(id))
    throw new Error(
      'Choose a new id using lowercase letters, digits and hyphens, starting with a letter.',
    );
  if ((await parts.library.list('pipeline')).some((item) => item.ref.id === id))
    throw new Error('That pipeline id already exists. Choose a new name.');
  const { item, pipeline } = await parts.library.loadPipeline(ref);
  const group = history.groups.get(`${ref}@${item.hash}`) ?? [];
  const manifest = await checkManifestHash(projectRoot, signal);
  const verification = await projectVerification(projectRoot, pipeline, signal);
  const commands = packageChecks(verification).filter(
    (command) =>
      manifest &&
      group.filter((run) => run.manifest === manifest && run.commands.has(command)).length >= 2,
  );
  if (!commands.length)
    throw new Error(
      'Need two separate clean runs of this revision with the same recognized root package check and unchanged manifest.',
    );
  const nodes: Record<string, unknown> = {
    review: {
      type: 'approval',
      message: `Run these project scripts in order? ${commands.join(', ')}`,
      options: ['stop', 'run'],
    },
  };
  const edges = [
    { from: 'review', to: 'check1', when: "review.output.choice == 'run'" },
    { from: 'review', to: 'end.failure', when: 'else' },
  ];
  for (const [index, command] of commands.entries()) {
    const step = `check${index + 1}`;
    nodes[step] = { type: 'check', title: command, run: command };
    edges.push(
      {
        from: step,
        to: index === commands.length - 1 ? 'end.success' : `check${index + 2}`,
        when: `${step}.ok`,
      },
      { from: step, to: 'end.failure', when: 'else' },
    );
  }
  const draft = JSON.stringify(
    { loom: 1, id, title: `Project checks: ${id}`, entry: 'review', nodes, edges },
    null,
    2,
  );
  const { issues } = parts.library.parsePipelineText(draft, id);
  if (parts.L.hasErrors(issues))
    throw new Error(`Draft validation failed: ${parts.L.formatIssues(issues)}`);
  return {
    saved: false,
    ref,
    revision: item.hash,
    commands,
    draft,
    next: 'Show the draft and review each package script with the user. Scripts can change files or use the network. Nothing was saved, trusted or started.',
  };
}
