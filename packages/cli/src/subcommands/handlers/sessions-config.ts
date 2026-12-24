import * as path from 'node:path';
import { color, expectDefined } from '@wrongstack/core/utils';
import {
  backupCurrent,
  getHistoryEntry,
  listHistory,
  restoreFromHistory,
  restoreLast,
} from '../../config-history.js';
import { activeProfileConfigPath } from '../../profile-config-path.js';
import type { SubcommandDeps, SubcommandHandler } from '../contracts.js';
import { refuseJson, restoreFlags, wantsJson } from '../flags.js';
import { redactKeys } from './helpers.js';
import { sessionsFleetCmd } from './sessions-fleet.js';
export const sessionsCmd: SubcommandHandler = async (args, deps) => {
  // `parseArgs` strips these before the dispatcher calls us — see restoreFlags.
  // Without them `sessions fork abc --to 3` forked at the LATEST boundary and
  // still reported success.
  args = restoreFlags(args, deps, ['to', 'id', 'latest', 'l']);
  const sub = args[0];
  if (
    (sub === 'fork' || sub === 'move' || sub === 'fleet') &&
    refuseJson(`sessions ${sub}`, deps)
  ) {
    return 1;
  }
  // `wrongstack sessions fleet [runId]` — fleet run inspection
  if (sub === 'fleet') {
    return sessionsFleetCmd(args.slice(1), deps);
  }
  // Before the store guard: the doctor scans the journal directory directly, so
  // it stays useful in exactly the situation a store failed to construct.
  if (sub === 'doctor') {
    const { sessionsDoctorCmd } = await import('./sessions-doctor.js');
    return sessionsDoctorCmd(args.slice(1), deps);
  }
  if (!deps.sessionStore) {
    deps.renderer.writeError('No session store available.');
    return 1;
  }
  if (sub === 'fork') {
    if (!deps.sessionStore.fork) {
      deps.renderer.writeError('This session store does not support forking.\n');
      return 1;
    }
    const forkArgs = args.slice(1);
    const explicitId = forkArgs[0] && !forkArgs[0].startsWith('-') ? forkArgs[0] : undefined;
    const sourceId = explicitId ?? (await deps.sessionStore.list(1))[0]?.id;
    if (!sourceId) {
      deps.renderer.writeError('No source session found to fork.\n');
      return 1;
    }
    const checkpointRaw = extractArg(forkArgs, '--to');
    if (forkArgs.includes('--to') && checkpointRaw === null) {
      deps.renderer.writeError('--to requires a checkpoint index.\n');
      return 1;
    }
    let checkpointPromptIndex: number | undefined;
    if (checkpointRaw !== null) {
      // Digits only, as rewind's --to: Number('') is 0, so `--to=` forked at
      // checkpoint 0 and reported success (F2990).
      const trimmed = checkpointRaw.trim();
      checkpointPromptIndex = /^\d+$/.test(trimmed) ? Number(trimmed) : Number.NaN;
      if (!Number.isInteger(checkpointPromptIndex) || checkpointPromptIndex < 0) {
        deps.renderer.writeError('--to must be a non-negative checkpoint index.\n');
        return 1;
      }
    }
    try {
      const forked = await deps.sessionStore.fork(sourceId, { checkpointPromptIndex });
      deps.renderer.write(
        [
          `Forked ${sourceId}${checkpointPromptIndex !== undefined ? ` at checkpoint ${checkpointPromptIndex}` : ' at latest persisted boundary'}.`,
          `  Child: ${forked.id}`,
          `  Checkpoint hash: ${forked.checkpointHash}`,
          '  Workspace: shared-current (journal history is isolated; files are not copied)',
          ...(forked.workspaceCheckpoint
            ? [
                `  Workspace checkpoint: ${forked.workspaceCheckpoint.manifestHash}`,
                `    Base HEAD: ${forked.workspaceCheckpoint.baseHead}; paths: ${forked.workspaceCheckpoint.entryCount}; unresolved: ${forked.workspaceCheckpoint.unresolvedCount}`,
              ]
            : ['  Workspace checkpoint: unavailable for this boundary']),
          `Resume with: wstack resume ${forked.id}`,
          '',
        ].join('\n'),
      );
      return 0;
    } catch (err) {
      deps.renderer.writeError(
        `Fork failed: ${err instanceof Error ? err.message : String(err)}\n`,
      );
      return 1;
    }
  }
  if (sub === 'move') {
    const moveArgs = args.slice(1);
    const sessionId = moveArgs[0] && !moveArgs[0].startsWith('-') ? moveArgs[0] : undefined;
    const targetPath = extractArg(moveArgs, '--to');
    if (!sessionId || !targetPath) {
      deps.renderer.writeError(
        'Usage: wstack sessions move <id> --to <project or worktree path>\n',
      );
      return 1;
    }
    try {
      const { moveSessionTo, describeSessionMove } = await import('../../session-move.js');
      const result = await moveSessionTo({
        store: deps.sessionStore,
        sessionId,
        targetPath: path.resolve(deps.cwd, targetPath),
        globalRoot: deps.paths.globalRoot,
      });
      deps.renderer.write(`${describeSessionMove(result)}\n`);
      return 0;
    } catch (err) {
      deps.renderer.writeError(
        `Move failed: ${err instanceof Error ? err.message : String(err)}\n`,
      );
      return 1;
    }
  }
  // Listing for an action that does not exist made `sessions delete <id>`
  // look like it had worked.
  if (sub !== undefined && sub !== 'list' && !sub.startsWith('-')) {
    deps.renderer.writeError(
      sub === 'resume'
        ? `"sessions resume" is not a command. Use: wstack resume ${args[1] ?? '<id>'}\n`
        : `Unknown sessions subcommand: ${sub}. Use list, fork, move, doctor or fleet.\n`,
    );
    return 1;
  }
  const list = await deps.sessionStore.list(20);
  if (wantsJson(deps)) {
    deps.renderer.write(`${JSON.stringify({ sessions: list }, null, 2)}\n`);
    return 0;
  }
  if (list.length === 0) {
    deps.renderer.write('No sessions found.\n');
    return 0;
  }
  for (const s of list) {
    const branchBadge =
      (s.branchCount ?? 0) > 1
        ? `  ${color.magenta(`⎇ ${s.branchCount} branches${s.activeBranchName ? ` · active: ${s.activeBranchName}` : ''}`)}`
        : '';
    deps.renderer.write(
      `  ${s.id}  ${color.dim(s.startedAt)}  ${color.dim(`${s.tokenTotal} tok`)}${branchBadge}  ${s.name ? `${color.cyan(s.name)}  ${color.dim(s.title)}` : s.title}\n`,
    );
  }
  return 0;
};

export const configCmd: SubcommandHandler = async (args, deps) => {
  args = restoreFlags(args, deps, ['id', 'latest', 'l']);
  const sub = args[0];
  if (!sub || sub === 'show') {
    deps.renderer.write(JSON.stringify(redactKeys(deps.config), null, 2) + '\n');
    return 0;
  }
  if (sub === 'edit') {
    const editor = process.env['EDITOR'] ?? 'vi';
    deps.renderer.write(`Run: ${editor} ${activeProfileConfigPath(deps.paths, deps.config)}\n`);
    return 0;
  }
  if (sub === 'backup') {
    const profileConfigPath = activeProfileConfigPath(deps.paths, deps.config);
    await backupCurrent(undefined, profileConfigPath);
    deps.renderer.write(`Backed up active profile config: ${profileConfigPath}.last\n`);
    return 0;
  }
  if (sub === 'history') {
    if (refuseJson('config history', deps)) return 1;
    return runHistory(args.slice(1), deps);
  }
  if (sub === 'restore') {
    return runRestore(args.slice(1), deps);
  }
  deps.renderer.writeError(`Unknown config subcommand: ${sub}\n`);
  return 1;
};

function extractArg(args: string[], key: string): string | null {
  const idx = args.indexOf(key);
  if (idx !== -1 && args[idx + 1] !== undefined) return expectDefined(args[idx + 1]);
  const eq = key.startsWith('--') ? args.find((a) => a.startsWith(`${key}=`)) : null;
  if (eq) return eq.slice(eq.indexOf('=') + 1);
  return null;
}

async function runHistory(args: string[], deps: SubcommandDeps): Promise<number> {
  const profileConfigPath = activeProfileConfigPath(deps.paths, deps.config);
  const idFlag = extractArg(args, '--id');
  if (idFlag) {
    const entry = await getHistoryEntry(idFlag, undefined, profileConfigPath);
    if (!entry) {
      deps.renderer.writeError(`History entry '${idFlag}' not found.\n`);
      return 1;
    }
    deps.renderer.write(
      [
        `ID:      ${entry.id}`,
        `Time:    ${new Date(entry.timestamp).toLocaleString()}`,
        `Change:  ${entry.description}`,
        `Diff:    ${entry.diffSummary}`,
        '',
        'Snapshot (secrets masked):',
        JSON.stringify(entry.snapshotMasked, null, 2),
      ].join('\n') + '\n',
    );
    return 0;
  }

  const entries = await listHistory(undefined, profileConfigPath);
  if (entries.length === 0) {
    deps.renderer.write('No config history yet.\n');
    return 0;
  }

  deps.renderer.write(
    [
      color.bold('Config History'),
      '',
      ...entries.map((e, i) => {
        const ts = new Date(e.timestamp).toLocaleString();
        const desc = e.description.length > 60 ? e.description.slice(0, 60) + '…' : e.description;
        return `  [${i + 1}] ${e.id}  ${color.dim(ts)}\n     ${desc}`;
      }),
      '',
      '  Run `wrongstack config history --id <id>` for details.',
      '  Run `wrongstack config restore <id>` to restore.',
    ].join('\n') + '\n',
  );
  return 0;
}

async function runRestore(args: string[], deps: SubcommandDeps): Promise<number> {
  const profileConfigPath = activeProfileConfigPath(deps.paths, deps.config);
  const latest = args.includes('--latest') || args.includes('-l');
  const id = extractArg(args, '--id') ?? (args[0] && !args[0]?.startsWith('-') ? args[0] : null);

  if (latest) {
    const result = await restoreLast(undefined, profileConfigPath);
    if (!result.ok) {
      deps.renderer.writeError(`Restore failed: ${result.error}\n`);
      return 1;
    }
    deps.renderer.write('Restored from config.json.last.\n');
    return 0;
  }

  if (!id) {
    deps.renderer.write('Usage: wrongstack config restore <id> | --latest\n');
    return 1;
  }

  const result = await restoreFromHistory(id, undefined, profileConfigPath);
  if (!result.ok) {
    deps.renderer.writeError(`Restore failed: ${result.error}\n`);
    return 1;
  }

  deps.renderer.write(`Restored to history entry '${id}'. Backup created.\n`);
  return 0;
}
