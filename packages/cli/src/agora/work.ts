import { realpath } from 'node:fs/promises';
import * as path from 'node:path';
import type { Tool } from '@wrongstack/contracts/types';
import type { AgoraLedger } from './ledger.js';
import { advanceCleanMain, exportTree, retireExport } from './private-export.js';
import { prepareSharedCommit, pushSharedCommit } from './shared-git.js';

type MeshCall = (
  name: string,
  input: Record<string, unknown>,
  signal: AbortSignal,
) => Promise<unknown>;

interface WorkInput {
  action:
    | 'export'
    | 'status'
    | 'claim'
    | 'lease'
    | 'prepare'
    | 'review'
    | 'push'
    | 'complete'
    | 'release'
    | 'handoff';
  cardId?: string;
  path?: string;
  message?: string;
  sha?: string;
  to?: string;
}

const actions = [
  'export',
  'status',
  'claim',
  'lease',
  'prepare',
  'review',
  'push',
  'complete',
  'release',
  'handoff',
];

function isWorkInput(input: unknown): input is WorkInput {
  return (
    input !== null &&
    typeof input === 'object' &&
    'action' in input &&
    typeof input.action === 'string' &&
    actions.includes(input.action) &&
    Object.entries(input).every(
      ([key, value]) =>
        ['action', 'cardId', 'path', 'message', 'sha', 'to'].includes(key) &&
        typeof value === 'string',
    )
  );
}

const riskyPath =
  /(?:^|[/._-])(?:auth\w*|permissions?\w*|approv\w*|mesh|agora|network\w*|transports?\w*|hot[-_]?path|schema\w*|migrations?)(?:$|[/._-])/i;

function nonempty(value: string | undefined, what: string): string {
  if (!value?.trim()) throw new Error(`${what} is required.`);
  return value.trim();
}

function hasOwnLease(leases: Record<string, string>, file: string): boolean {
  return Object.hasOwn(leases, file) && Boolean(leases[file]);
}

async function projectPath(cwd: string, input: string): Promise<string> {
  const root = await realpath(cwd);
  const target = path.resolve(root, input);
  const rel = path.relative(root, target).split(path.sep).join('/');
  if (
    !rel ||
    rel === '..' ||
    rel.startsWith('../') ||
    path.isAbsolute(rel) ||
    rel.split('/').some((part) => /^\.git$/i.test(part)) ||
    /[\r\n\0]/.test(rel)
  ) {
    throw new Error('Use a repository-relative file path, not a directory or Git metadata.');
  }
  // New files may be nested below a directory not yet created.
  for (let ancestor = target; ; ancestor = path.dirname(ancestor)) {
    try {
      const resolved = await realpath(ancestor);
      if (path.relative(ancestor, resolved) !== '')
        throw new Error('Symlinked paths cannot be leased.');
      return rel;
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error;
      if (ancestor === root) throw error;
    }
  }
}

export class AgoraWork {
  private readonly candidates = new Map<
    string,
    { paths: string[]; patchPath: string; requested?: string; approved?: true }
  >();
  private source: Awaited<ReturnType<typeof exportTree>> | undefined;
  private stopped = false;
  private queue = Promise.resolve();

  hasExport() {
    return Boolean(this.source);
  }

  inExport<T>(paths: string[], run: (root: string) => Promise<T>): Promise<T> {
    return this.serial(async () => {
      if (this.stopped || !this.source)
        throw new Error(
          'Editing stopped. Claim and export with agora_work first. Never edit the shared folder.',
        );
      const { root } = this.source;
      if (path.relative(await realpath(root), root) !== '')
        throw new Error('Private export moved. Editing stopped.');
      for (const file of paths) await projectPath(root, file);
      return run(root);
    });
  }

  constructor(
    private readonly cwd: string,
    private readonly ledger: AgoraLedger,
    private readonly mesh: MeshCall,
    private readonly getLeader: () => string | undefined = () => undefined,
    private readonly refreshLeader?: (signal: AbortSignal) => Promise<void>,
  ) {}

  observeLeaderReply(sender: string, text: string): void {
    if (!sender || sender !== this.getLeader()) return;
    const sha = /^approve ([a-f0-9]{40,64})$/i.exec(text.trim())?.[1]?.toLowerCase();
    const candidate = sha ? this.candidates.get(sha) : undefined;
    if (candidate?.requested === sender) candidate.approved = true;
  }

  // Model calls often arrive in a parallel tool batch. Don't let a release/push
  // race another approved mutation or two successive claims.
  private serial<T>(run: () => Promise<T>): Promise<T> {
    const result = this.queue.then(run);
    this.queue = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  edit<T>(paths: string[], run: () => Promise<T>, signal: AbortSignal): Promise<T> {
    return this.serial(async () => {
      signal.throwIfAborted();
      const state = await this.ledger.read();
      if (!state.cardId) throw new Error('Claim an Agora card before editing shared files.');
      if (this.source) throw new Error('Edit the private export, not the shared folder.');
      const files = await Promise.all(paths.map((file) => projectPath(this.cwd, file)));
      if (files.length === 0 || files.some((file) => !hasOwnLease(state.leases, file))) {
        throw new Error('Every edit path needs a held Agora lease (agora_work action=lease).');
      }
      // Record before executing: a failed file tool can still have written bytes.
      await this.ledger.update((next) => {
        next.files = [...new Set([...next.files, ...files])];
      });
      for (const [sha, candidate] of this.candidates) {
        if (candidate.paths.some((file) => files.includes(file))) this.candidates.delete(sha);
      }
      signal.throwIfAborted();
      return run();
    });
  }

  tool(): Tool {
    return {
      name: 'agora_work',
      category: 'Agora',
      permission: 'confirm',
      mutating: true,
      subjectKey: 'action',
      subjectFields: ['cardId', 'path', 'sha', 'to'],
      capabilities: ['mcp.proxy', 'net.outbound', 'fs.write', 'shell.exec'],
      timeoutMs: 180_000,
      description:
        'Manage the current Agora card, acquire individual path leases, prepare a temp-index commit, or push and verify that exact commit on origin/main. Use export after claim for a private tree. Edit there, then lease only changed paths for prepare. Use status to reconstruct ownership.',
      inputSchema: {
        type: 'object',
        additionalProperties: false,
        required: ['action'],
        properties: {
          action: {
            type: 'string',
            enum: [
              'export',
              'status',
              'claim',
              'lease',
              'prepare',
              'review',
              'push',
              'complete',
              'release',
              'handoff',
            ],
          },
          cardId: { type: 'string' },
          path: { type: 'string' },
          message: { type: 'string' },
          sha: { type: 'string' },
          to: { type: 'string' },
        },
      },
      execute: (input, _ctx, { signal }) => {
        if (!isWorkInput(input)) throw new Error('Invalid Agora work input.');
        return this.serial(async () => {
          try {
            if (this.refreshLeader && ['prepare', 'lease'].includes(input.action) && !this.source)
              throw new Error('Create a private export before leasing or preparing files.');
            const result = await this.execute(input, signal);
            if (input.action === 'export') this.stopped = false;
            return result;
          } catch (error) {
            this.stopped = true;
            throw error;
          }
        });
      },
    };
  }

  private async execute(input: WorkInput, signal: AbortSignal): Promise<unknown> {
    signal.throwIfAborted();
    const state = await this.ledger.read();
    if (input.action === 'status') return this.ledger.rebuildOwnership();
    if (input.action === 'claim') {
      const cardId = nonempty(input.cardId, 'Card ID');
      if (state.cardId === cardId) return { cardId, alreadyClaimed: true };
      if (state.cardId || Object.keys(state.leases).length)
        throw new Error('Finish or hand off the existing claim first.');
      const result = await this.mesh('task_claim', { task_id: cardId }, signal);
      await this.ledger.update((next) => {
        next.cardId = cardId;
        next.cardPushedCommits = [];
      });
      return result;
    }
    const cardId = state.cardId;
    if (!cardId) throw new Error('Claim an Agora card first.');
    switch (input.action) {
      case 'export': {
        // Recovery reuses the process-owned tree, never a new tree over existing leases.
        if (this.source) {
          const { root } = this.source;
          if (path.relative(await realpath(root), root) !== '')
            throw new Error('Private export moved. Editing stopped.');
          return this.source;
        }
        if (state.files.length || Object.keys(state.leases).length)
          throw new Error('Export before taking shared leases.');
        this.source = await exportTree(this.cwd, signal);
        return this.source;
      }
      case 'lease': {
        const file = await projectPath(this.cwd, nonempty(input.path, 'Path'));
        if (hasOwnLease(state.leases, file)) return { path: file, alreadyHeld: true };
        const { unconfirmedPaths } = await this.ledger.rebuildOwnership();
        if (unconfirmedPaths.includes(file))
          throw new Error(
            'This path has unconfirmed edits. Ask the leader who owns it; do not overwrite or adopt it.',
          );
        const result = await this.mesh(
          'lease_acquire',
          { paths: [file], ttl_s: 3600, reason: `Work on Agora card ${cardId}` },
          signal,
        );
        if (
          !result ||
          typeof result !== 'object' ||
          !('lease_id' in result) ||
          typeof result.lease_id !== 'string' ||
          !result.lease_id
        ) {
          throw new Error('Mesh did not confirm a lease ID; no write is authorized.');
        }
        const leaseId = result.lease_id;
        await this.ledger.update((next) => {
          next.leases[file] = leaseId;
        });
        return { path: file, leaseId };
      }
      case 'prepare': {
        const { ownPaths } = await this.ledger.rebuildOwnership();
        const paths = this.source
          ? Object.keys(state.leases)
          : ownPaths.filter((file) => hasOwnLease(state.leases, file));
        if (this.source) {
          for (const file of paths) await projectPath(this.source.root, file);
        }
        const candidate = await prepareSharedCommit({
          cwd: this.cwd,
          paths,
          ...(this.source ? { source: this.source } : {}),
          message: nonempty(input.message, 'Commit message'),
          ownCommits: state.localCommits,
          branch: 'main',
          signal,
        });
        await this.ledger.update((next) => {
          next.localCommits.push(candidate.sha);
        });
        this.candidates.set(candidate.sha, { paths, patchPath: candidate.patchPath });
        return {
          sha: candidate.sha,
          patchPath: candidate.patchPath,
          reviewRequired: paths.some((file) => riskyPath.test(file)),
        };
      }
      case 'review': {
        const sha = nonempty(input.sha, 'Prepared SHA');
        const candidate = this.candidates.get(sha);
        if (!candidate) throw new Error('Prepare an exact patch before requesting review.');
        await this.refreshLeader?.(signal);
        const leader = nonempty(
          this.getLeader(),
          'A unique Agora lead from team_status or workspace_status',
        );
        delete candidate.approved;
        candidate.requested = leader;
        try {
          return await this.mesh(
            'send_message',
            {
              to: leader,
              body: `Review card ${cardId}, patch ${candidate.patchPath} (commit ${sha}). Reply exactly approve ${sha} to approve this patch.`,
            },
            signal,
          );
        } catch (error) {
          delete candidate.requested;
          delete candidate.approved;
          throw error;
        }
      }
      case 'push': {
        const sha = nonempty(input.sha, 'Prepared SHA');
        const candidate = this.candidates.get(sha);
        if (
          !candidate ||
          (!state.pushedCommits.includes(sha) &&
            !candidate.paths.every((file) => hasOwnLease(state.leases, file)))
        ) {
          throw new Error(
            'Prepare the candidate in this process and keep all path leases until verified.',
          );
        }
        if (candidate.approved) await this.refreshLeader?.(signal);
        if (
          candidate.paths.some((file) => riskyPath.test(file)) &&
          (!candidate.approved || candidate.requested !== this.getLeader())
        ) {
          throw new Error(
            'Send this exact patch to the leader with action=review and wait for approval before pushing.',
          );
        }
        const verified = await pushSharedCommit({
          cwd: this.cwd,
          sha,
          ownCommits: state.localCommits,
          signal,
        }).catch(async (error: unknown) => {
          if (!this.source || signal.aborted) throw error;
          this.stopped = true;
          let delivered = false;
          try {
            await this.refreshLeader?.(signal);
            const to = nonempty(this.getLeader(), 'Current lead');
            await this.mesh(
              'send_message',
              { to, body: `Push unverified for ${sha}. Patch: ${candidate.patchPath}` },
              signal,
            );
            delivered = true;
          } catch {
            // Preserve a local handoff when the mesh itself is unavailable.
          }
          throw new Error(
            `Editing stopped. Push unverified; ${delivered ? 'sent to lead' : 'handoff required'}: ${candidate.patchPath}`,
            { cause: error },
          );
        });
        await this.ledger.update((next) => {
          if (!next.pushedCommits.includes(sha)) next.pushedCommits.push(sha);
          next.cardPushedCommits = [...new Set([...(next.cardPushedCommits ?? []), sha])];
        });
        // If a release RPC fails, the verified push and outstanding lease remain
        // recoverable. A retry of push only re-verifies the immutable commit.
        const outstanding: string[] = [];
        for (const file of candidate.paths) {
          try {
            await this.releaseLease(file, state.leases[file], signal);
          } catch {
            outstanding.push(file);
          }
        }
        if (outstanding.length === 0) this.candidates.delete(sha);
        if (this.source) {
          const retired = await retireExport(this.cwd, this.source.root, sha, signal).catch(
            () => false,
          );
          this.source = undefined;
          if (outstanding.length === 0) {
            this.candidates.clear();
          } else {
            for (const key of this.candidates.keys()) {
              if (key !== sha) this.candidates.delete(key);
            }
          }
          const advanced = await advanceCleanMain(this.cwd, sha, signal).catch(() => false);
          return {
            branch: verified.branch,
            sha,
            pushed: true,
            outstandingLeases: outstanding,
            advanced,
            retired,
          };
        }
        return { branch: verified.branch, sha, pushed: true, outstandingLeases: outstanding };
      }
      case 'complete':
      case 'release':
      case 'handoff': {
        const handoff = input.action === 'handoff';
        const complete = input.action === 'complete';
        const message = nonempty(input.message, complete ? 'Short completion summary' : 'Reason');
        if (!handoff && state.files.some((file) => hasOwnLease(state.leases, file))) {
          throw new Error(
            'There is unpublished work with held leases. Publish it or hand it off explicitly.',
          );
        }
        if (!handoff) {
          for (const [file, lease] of Object.entries(state.leases))
            await this.releaseLease(file, lease, signal);
        }
        const checked = complete ? (await this.ledger.resume()).state : undefined;
        const refs =
          checked?.cardPushedCommits?.filter((sha) => checked.pushedCommits.includes(sha)) ?? [];
        const result = complete
          ? await this.mesh('task_complete', { task_id: cardId, summary: message, refs }, signal)
          : handoff
            ? await this.mesh(
                'handoff',
                { task_id: cardId, to: nonempty(input.to, 'Recipient'), summary: message },
                signal,
              )
            : await this.mesh('task_release', { task_id: cardId, reason: message }, signal);
        const outstanding: string[] = [];
        if (handoff) {
          for (const [file, lease] of Object.entries(state.leases)) {
            try {
              await this.releaseLease(file, lease, signal);
            } catch {
              outstanding.push(file);
            }
          }
        }
        await this.ledger.update((next) => {
          delete next.cardId;
          next.files = [];
          delete next.cardPushedCommits;
          if (handoff) next.leases = {};
        });
        this.source = undefined;
        this.candidates.clear();
        if (
          outstanding.length > 0 &&
          result !== null &&
          typeof result === 'object' &&
          !Array.isArray(result)
        ) {
          return { ...result, outstandingLeases: outstanding };
        }
        return result;
      }
    }
  }

  releaseIdle(signal: AbortSignal): Promise<void> {
    return this.serial(async () => {
      const state = await this.ledger.read();
      const failed: string[] = [];
      for (const [file, lease] of Object.entries(state.leases)) {
        try {
          await this.releaseLease(file, lease, signal);
        } catch {
          failed.push(file);
        }
      }
      if (failed.length) throw new Error('Outstanding idle leases');
    });
  }

  private async releaseLease(
    file: string,
    lease: string | undefined,
    signal: AbortSignal,
  ): Promise<void> {
    if (!lease) return;
    await this.mesh('lease_release', { lease_id: lease }, signal);
    await this.ledger.update((next) => {
      delete next.leases[file];
    });
  }
}
