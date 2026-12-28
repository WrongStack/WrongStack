/**
 * Publish a finished Goal as a pull request. It writes to a server that other
 * people read, so a person sees the exact remote, commit, title and text first
 * and only that is sent. Nothing here is offered to a model.
 *
 * @module goal/goal-pull-request
 */
import { constants } from 'node:fs';
import { access, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  buildChildEnv,
  buildWin32CmdShimInvocation,
  sanitizeTerminalText,
  toErrorMessage,
} from '@wrongstack/core/utils';
import { openProjectGit, type ProjectGit, reviewGoalDelivery } from './goal-delivery.js';
import { claimedGoalGraph } from './goal-run-lifecycle.js';
import { cutHead } from './phase-orchestrator-queries.js';
import type { PhaseStore } from './phase-store.js';
import type { PhaseGraph } from './types.js';
import { runCaptured } from './verify-command.js';

/** What a person sees before agreeing to publish. */
export interface GoalPullRequestPlan {
  goalId: string;
  remote: string;
  /** Where the branch is pushed, without credentials. */
  remoteUrl: string;
  /** `host/owner/name`, as `gh --repo` takes it. */
  repository: string;
  branch: string;
  base: string;
  /** Exactly this commit is pushed. */
  branchSha: string;
  commits: string[];
  files: number;
  title: string;
  body: string;
  /** An open pull request of this Goal: its branch is pushed, no second one is opened. */
  update?: string | undefined;
  unchecked?: string | undefined;
  /** Why it cannot be published now. */
  blockers: string[];
}

export type GoalPullRequestResult =
  | { ok: true; url: string; updated: boolean; note?: string | undefined }
  | { ok: false; reason: string };

type GhRunner = (args: string[]) => Promise<{ code: number; out: string; missing?: boolean }>;

const NETWORK_MS = 60_000;
/** A pre-push hook may run the project's tests. */
const PUSH_MS = 15 * 60_000;
const MAX_PHASES = 20;
const QUIET = { GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' };
const PULL_URL_RE = /https?:\/\/[^\s/]+\/[^\s/]+\/[^\s/]+\/pull\/\d+/;

const withoutCredentials = (text: string) => text.replace(/(\w+:\/\/)[^\s/@]*@/g, '$1');

/** `host/owner/name` of a hosted repository; undefined for a path or another form. */
export function hostedRepository(url: string): string | undefined {
  const match =
    /^(?:(?:https?|ssh|git):\/\/(?:[^/@]*@)?([^/:]+)(?::\d+)?\/|(?:[^/@:]+@)([^/:]+):)([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/i.exec(
      url.trim(),
    );
  const host = match?.[1] ?? match?.[2];
  if (!host || [match?.[3], match?.[4]].some((part) => /^\.*$/.test(part ?? ''))) return undefined;
  return `${host.toLowerCase()}/${match?.[3]}/${match?.[4]}`;
}

/** What `gh` takes its login from. It is the only program that gets these. */
const GH_LOGIN_KEYS = [
  'GH_TOKEN',
  'GITHUB_TOKEN',
  'GH_ENTERPRISE_TOKEN',
  'GITHUB_ENTERPRISE_TOKEN',
  'GH_HOST',
  'GH_CONFIG_DIR',
];

/**
 * The full path of `gh` on PATH. It gets the user's token, so a program inside
 * the project does not count: a repository can bring its own `gh`.
 */
async function findGh(projectRoot: string): Promise<string | undefined> {
  const names = process.platform === 'win32' ? ['gh.exe', 'gh.cmd', 'gh.bat'] : ['gh'];
  const project = await realpath(projectRoot);
  for (const entry of (process.env['PATH'] ?? '').split(path.delimiter)) {
    const dir = entry.trim().replace(/^"|"$/g, '');
    if (!path.isAbsolute(dir)) continue;
    for (const name of names) {
      const file = path.join(dir, name);
      const real = await access(file, constants.X_OK).then(
        () => realpath(file),
        () => undefined,
      );
      const inside = real && path.relative(project, real);
      if (inside && (inside.startsWith('..') || path.isAbsolute(inside))) return file;
    }
  }
  return undefined;
}

/** `gh` outside any repository: every call names the repository itself. */
function ghFor(projectRoot: string): GhRunner {
  return async (args) => {
    const file = await findGh(projectRoot);
    if (!file) return { code: 1, out: '', missing: true };
    const login = Object.fromEntries(
      GH_LOGIN_KEYS.flatMap((key) => (process.env[key] ? [[key, process.env[key]]] : [])),
    ) as Record<string, string>;
    const extra = { ...login, GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1', NO_COLOR: '1' };
    const invocation = /\.(cmd|bat)$/i.test(file)
      ? buildWin32CmdShimInvocation(file, args)
      : { command: file, args, windowsVerbatimArguments: false };
    const result = await runCaptured(invocation.command, invocation.args, {
      cwd: os.homedir(),
      windowsVerbatimArguments: invocation.windowsVerbatimArguments,
      env: buildChildEnv({ checkout: true, extra }),
      timeoutMs: NETWORK_MS,
    });
    let { out } = result;
    for (const [key, value] of Object.entries(login))
      if (key.endsWith('_TOKEN')) out = out.replaceAll(value, '***');
    return { code: result.code, out };
  };
}

const optional = (work: Promise<string>) => work.catch(() => '');

async function pushTarget(git: ProjectGit, base: string) {
  const remotes = (await git(['remote'])).split('\n').filter(Boolean);
  const configured = await optional(git(['config', `branch.${base}.remote`]));
  const remote =
    [configured, 'origin'].find((name) => remotes.includes(name)) ??
    (remotes.length === 1 ? remotes[0] : undefined);
  if (!remote)
    return { problem: remotes.length ? 'Several remotes; none is "origin".' : 'No git remote.' };
  const urlOf = (...flags: string[]) => git(['remote', 'get-url', ...flags, '--', remote]);
  const [push, fetch, raw] = await Promise.all([
    urlOf('--push', '--all'),
    urlOf(),
    optional(git(['config', `remote.${remote}.url`])),
  ]);
  // A mirror set up with `insteadOf` can turn the address into a path.
  const named = (url: string) => hostedRepository(url) ?? hostedRepository(raw);
  const repository = named(push);
  const remoteUrl = withoutCredentials(push);
  if (push.includes('\n') || !repository || repository !== named(fetch))
    return {
      problem: `"${remote}" is not one hosted repository (${remoteUrl.replaceAll('\n', ', ')}).`,
    };
  return { remote, remoteUrl, repository };
}

/** Why the remote branches do not fit. Nothing is fetched or written. */
async function remoteBlockers(
  git: ProjectGit,
  remote: string,
  { branch, base, branchSha, baseSha }: Record<'branch' | 'base' | 'branchSha' | 'baseSha', string>,
): Promise<string[]> {
  const refs = [`refs/heads/${base}`, `refs/heads/${branch}`];
  const listed = await git(['ls-remote', '--', remote, ...refs], {
    env: QUIET,
    timeoutMs: NETWORK_MS,
  });
  const tips = new Map(
    listed.split('\n').map((line) => line.split('\t').reverse() as [string, string]),
  );
  const contains = (tip: string, commit: string) =>
    git(['merge-base', '--is-ancestor', commit, tip]).then(
      () => true,
      () => false,
    );
  const known = (sha: string) =>
    git(['cat-file', '-e', `${sha}^{commit}`]).then(
      () => true,
      () => false,
    );
  const blockers: string[] = [];
  const baseTip = tips.get(refs[0] ?? '');
  const branchTip = tips.get(refs[1] ?? '');
  if (!baseTip) blockers.push(`"${remote}" has no branch "${base}".`);
  else if (!(await known(baseTip)))
    blockers.push(`"${remote}/${base}" has commits that are not here. Run git fetch ${remote}.`);
  else {
    const start = await git(['merge-base', baseSha, branchSha]);
    const extra = Number(await git(['rev-list', '--count', `${baseTip}..${start}`]));
    if (extra)
      blockers.push(
        `The pull request would also publish ${extra} commit(s) of "${base}" that "${remote}" does not have. Push "${base}" first, if they are meant to be public.`,
      );
  }
  if (branchTip && branchTip !== branchSha && !(await contains(branchSha, branchTip)))
    blockers.push(`"${remote}/${branch}" has other commits. They are not overwritten.`);
  return blockers;
}

function describe(graph: PhaseGraph, unchecked: boolean): { title: string; body: string } {
  // The names come from a model: nothing in them may redraw or hide what is agreed to.
  const line = (text: string) => sanitizeTerminalText(text).replace(/\s+/g, ' ').trim();
  // In code marks, so that a name cannot mention people or close issues.
  const names = [...graph.phases.values()].map((phase) => phase.name);
  const phases = names
    .slice(0, MAX_PHASES)
    .map((name) => `- \`${cutHead(line(name).replaceAll('`', "'"), 100)}\``);
  if (names.length > MAX_PHASES) phases.push(`- and ${names.length - MAX_PHASES} more`);
  const tests = graph.finalVerification?.tests;
  const check = unchecked
    ? 'The final check did not cover this result.'
    : tests === 'passed'
      ? "The final check passed, with the project's tests."
      : "The final check passed. The project's tests did not run.";
  return {
    title: cutHead(line(graph.title), 72) || 'Goal',
    body: [...(phases.length ? ['Phases:', '', ...phases, ''] : []), check, ''].join('\n'),
  };
}

/** What `/goal pr` would publish. Reads only. */
export async function previewGoalPullRequest(
  projectRoot: string,
  graph: PhaseGraph,
  ownerId: string | null = null,
  gh: GhRunner = ghFor(projectRoot),
): Promise<GoalPullRequestPlan> {
  const review = await reviewGoalDelivery(projectRoot, graph, ownerId);
  const { branch, base, branchSha, unchecked } = review;
  const plan: GoalPullRequestPlan = {
    goalId: graph.id,
    remote: '',
    remoteUrl: '',
    repository: '',
    branch,
    base,
    branchSha,
    commits: review.commits,
    files: review.files.length,
    ...describe(graph, Boolean(unchecked)),
    ...(unchecked ? { unchecked } : {}),
    blockers: [...review.goalBlockers],
  };
  if (plan.blockers.length) return plan;
  const git = await openProjectGit(projectRoot);
  const target = await pushTarget(git, base);
  if ('problem' in target) return { ...plan, blockers: [target.problem ?? ''] };
  Object.assign(plan, target);
  const host = target.repository.split('/')[0] ?? '';
  const status = ['auth', 'status', '--hostname', host];
  // A second account with a bad login fails the plain form; an old gh lacks the flag.
  let login = await gh([...status, '--active']);
  if (login.code !== 0 && login.out.includes('unknown flag')) login = await gh(status);
  if (login.missing) return { ...plan, blockers: ['The GitHub CLI "gh" is not installed.'] };
  if (login.code !== 0)
    return {
      ...plan,
      blockers: [
        `"gh" is not signed in to ${host}. Run gh auth login --hostname ${host}. ${login.out.trim()}`.trim(),
      ],
    };
  try {
    plan.blockers.push(...(await remoteBlockers(git, target.remote, review)));
  } catch (err) {
    plan.blockers.push(
      `"${target.remote}" cannot be read: ${withoutCredentials(toErrorMessage(err))}`,
    );
  }
  const last = graph.delivery?.kind === 'pr' ? graph.delivery : undefined;
  if (last) {
    const state = await gh(['pr', 'view', last.url, '--json', 'state', '--jq', '.state']);
    if (state.code === 0 && state.out.trim() === 'OPEN') {
      plan.update = last.url;
      if (last.sha === branchSha) plan.blockers.push(`Already published: ${last.url}`);
    }
  }
  return plan;
}

/**
 * Push the commit that the person saw and open the pull request. Safe to call
 * again after a failure: a pushed branch and an open pull request are reused.
 */
export async function openGoalPullRequest(options: {
  projectRoot: string;
  store: PhaseStore;
  graph: PhaseGraph;
  /** The plan a person agreed to. */
  plan: GoalPullRequestPlan;
  gh?: GhRunner | undefined;
}): Promise<GoalPullRequestResult> {
  const { projectRoot, store, graph, plan, gh = ghFor(projectRoot) } = options;
  let release: (() => Promise<void>) | undefined;
  let folder: string | undefined;
  let pushed = false;
  try {
    release = await store.acquireGoalRunLease(graph.id, `pr:${process.pid}:${graph.id}`);
    const current = await claimedGoalGraph(store, graph);
    const now = await previewGoalPullRequest(projectRoot, current, null, gh);
    if (now.blockers.length) return { ok: false, reason: now.blockers.join(' ') };
    if (JSON.stringify(now) !== JSON.stringify(plan))
      return { ok: false, reason: 'Something changed since you looked. Start again.' };
    const git = await openProjectGit(projectRoot);
    const refspec = `${plan.branchSha}:refs/heads/${plan.branch}`;
    await git(['push', '--no-follow-tags', '--', plan.remote, refspec], {
      env: QUIET,
      timeoutMs: PUSH_MS,
    });
    pushed = true;
    let url = plan.update;
    if (!url) {
      folder = await mkdtemp(path.join(os.tmpdir(), 'wstack-goal-pr-'));
      const bodyFile = path.join(folder, 'body.md');
      await writeFile(bodyFile, plan.body);
      const created = await gh([
        'pr',
        'create',
        `--repo=${plan.repository}`,
        `--head=${plan.branch}`,
        `--base=${plan.base}`,
        `--title=${plan.title}`,
        `--body-file=${bodyFile}`,
      ]);
      url = PULL_URL_RE.exec(created.out)?.[0];
      if (!url || (created.code !== 0 && !created.out.includes('already exists')))
        throw new Error(created.out.trim() || `gh exited ${created.code}`);
    }
    current.delivery = {
      kind: 'pr',
      at: Date.now(),
      base: plan.base,
      sha: plan.branchSha,
      url,
    };
    current.updatedAt = current.delivery.at;
    let note: string | undefined;
    try {
      await store.save(current);
    } catch (err) {
      note = `The pull request is there, but was not recorded: ${toErrorMessage(err)}`;
    }
    return { ok: true, url, updated: plan.update !== undefined, ...(note ? { note } : {}) };
  } catch (err) {
    const reason = withoutCredentials(toErrorMessage(err));
    return {
      ok: false,
      reason: pushed
        ? `The branch is on "${plan.remote}", but the pull request was not opened: ${reason}`
        : reason,
    };
  } finally {
    if (folder) await rm(folder, { recursive: true, force: true }).catch(() => {});
    await release?.();
  }
}
