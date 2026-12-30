import {
  DefaultSessionRewinder,
  DefaultSessionStore,
  type MaintenanceLease,
  SessionCatalogProjectClient,
} from '@wrongstack/core/storage';
import { color, expectDefined, resolveWstackPaths, toErrorMessage } from '@wrongstack/core/utils';
import type { SubcommandHandler } from '../contracts.js';
import { restoreFlags } from '../flags.js';

interface RewindFlags {
  all?: boolean | undefined;
  last?: string | undefined;
  to?: string | undefined;
  list?: boolean | undefined;
  resume?: boolean | undefined;
}

function parseRewindFlags(args: string[]): RewindFlags {
  const flags: RewindFlags = {};
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--all') flags.all = true;
    else if (a === '--last') flags.last = args[++i] ?? '1';
    else if (a === '--to') flags.to = args[++i] ?? '';
    else if (a === '--list') flags.list = true;
    else if (a === '--resume') flags.resume = true;
  }
  return flags;
}

/**
 * Find the session-id positional, skipping over flag values (`--last 2`
 * must NOT pick up "2" as the session id). Mirrors the flag-consumption
 * shape of parseRewindFlags so the two stay in sync.
 */
function findSessionId(args: string[]): string | undefined {
  for (let i = 0; i < args.length; i++) {
    const a = expectDefined(args[i]);
    if (a === '--last' || a === '--to') {
      i++; // skip the next token (the flag's value)
      continue;
    }
    if (!a.startsWith('--')) return a;
  }
  return undefined;
}

export const rewindCmd: SubcommandHandler = async (args, deps) => {
  // `parseArgs` strips these before the dispatcher calls us — see restoreFlags.
  args = restoreFlags(args, deps, [
    'all',
    'last',
    'to',
    'list',
    'resume',
    'history-to',
    'preview-history-to',
    'dry-run',
  ]);
  const historyFlag = args.findIndex((a) => a === '--history-to' || a === '--preview-history-to');
  const preview = args[historyFlag] === '--preview-history-to';
  let historyIndex: number | undefined;
  if (args.includes('--dry-run')) {
    deps.renderer.writeError('Use --preview-history-to N for a read-only history preview.');
    return 1;
  }
  if (historyFlag >= 0) {
    const raw = args[historyFlag + 1] ?? '';
    const id = args[historyFlag === 0 ? 2 : 0];
    if (
      args.length !== 3 ||
      historyFlag > 1 ||
      !id?.trim() ||
      id.startsWith('-') ||
      !/^\d+$/.test(raw) ||
      !Number.isSafeInteger(Number(raw))
    ) {
      deps.renderer.writeError(
        'Specify one session id and one history action with a non-negative checkpoint index.',
      );
      return 1;
    }
    historyIndex = Number(raw);
    args = [id];
  }
  const flags = parseRewindFlags(args);

  // Sessions are project-scoped under ~/.wrongstack/projects/<slug>/sessions.
  // The legacy globalRoot/sessions path misses every modern date-sharded log.
  const wpaths = resolveWstackPaths({ projectRoot: deps.projectRoot });
  const sessionsDir = wpaths.projectSessions;

  const rewind = new DefaultSessionRewinder(sessionsDir, deps.projectRoot);

  // Get session ID — explicit positional wins; fall back to latest session.
  let sessionId = findSessionId(args);
  if (!sessionId) {
    if (!deps.sessionStore) {
      deps.renderer.writeError('No session store available.');
      return 1;
    }
    const sessions = await deps.sessionStore.list(1);
    if (sessions.length === 0) {
      deps.renderer.writeError('No sessions found.');
      return 1;
    }
    sessionId = sessions[0]?.id;
  }
  if (!sessionId) {
    deps.renderer.writeError('No sessions found.');
    return 1;
  }
  const targetSessionId = sessionId;

  // List checkpoints
  if (flags.list) {
    deps.renderer.write(`Session: ${color.bold(targetSessionId)}\n\n`);
    const checkpoints = await rewind.listCheckpoints(targetSessionId);
    if (checkpoints.length === 0) {
      deps.renderer.write('No checkpoints in this session.\n');
      return 0;
    }
    for (const cp of checkpoints) {
      deps.renderer.write(
        `  [${cp.promptIndex}] ${color.dim(cp.ts)}  ${cp.promptPreview}${cp.fileCount > 0 ? color.dim(` (${cp.fileCount} file${cp.fileCount === 1 ? '' : 's'})`) : ''}\n`,
      );
    }
    return 0;
  }

  let maintenance: { client: SessionCatalogProjectClient; lease: MaintenanceLease } | undefined;
  const claimForHistoryMutation = async (): Promise<void> => {
    if (!flags.resume && historyIndex === undefined) return;
    const client = new SessionCatalogProjectClient({
      projectDir: wpaths.projectDir,
      projectRoot: deps.projectRoot,
    });
    const lease = await client.call('acquire_maintenance', {
      sessionId: targetSessionId,
      operation: 'rewind',
      holderId: `rewind:${process.pid}`,
    });
    maintenance = { client, lease };
  };

  const truncateHistory = async (index: number, revertedFiles: readonly string[]) => {
    const store = new DefaultSessionStore({ dir: sessionsDir, projectRoot: deps.projectRoot });
    const { writer } = await store.resume(targetSessionId);
    try {
      return await writer.truncateToCheckpoint(index, revertedFiles);
    } finally {
      await writer.close();
    }
  };

  // Perform rewind
  try {
    if (historyIndex !== undefined) {
      if (!preview) await claimForHistoryMutation();
      const checkpoints = await rewind.listCheckpoints(targetSessionId);
      if (!checkpoints.some((cp) => cp.promptIndex === historyIndex)) {
        deps.renderer.writeError('Checkpoint not found. Use --list to inspect this session.');
        return 1;
      }
      if (preview) {
        const later = checkpoints.filter((cp) => cp.promptIndex > historyIndex).length;
        deps.renderer.write(
          `Preview: truncate session ${targetSessionId} at checkpoint ${historyIndex}. Later listed checkpoints: ${later}. Later events may be lost; workspace files stay unchanged. Branch checks run on apply.\n`,
        );
        return 0;
      }
      const removed = await truncateHistory(historyIndex, []);
      deps.renderer.write(
        `History only: ${removed} event(s) removed. Workspace files unchanged; inspect them before continuing.\n`,
      );
      return 0;
    }
    let result;
    if (flags.all) {
      await claimForHistoryMutation();
      deps.renderer.write('Rewinding to session start...\n');
      result = await rewind.rewindToStart(targetSessionId);
    } else if (flags.last) {
      const raw = flags.last.trim();
      const n = /^\d+$/.test(raw) ? Number(raw) : Number.NaN;
      if (!Number.isSafeInteger(n) || n < 1) {
        deps.renderer.writeError('--last requires a positive number');
        return 1;
      }
      await claimForHistoryMutation();
      deps.renderer.write(`Rewinding last ${n} prompt(s)...\n`);
      result = await rewind.rewindLastN(targetSessionId, n);
    } else if (flags.to) {
      const raw = flags.to.trim();
      const idx = /^\d+$/.test(raw) ? Number(raw) : Number.NaN;
      if (!Number.isSafeInteger(idx) || idx < 0) {
        deps.renderer.writeError('--to requires a non-negative number');
        return 1;
      }
      await claimForHistoryMutation();
      deps.renderer.write(`Rewinding to checkpoint ${idx}...\n`);
      result = await rewind.rewindToCheckpoint(targetSessionId, idx);
    } else {
      deps.renderer.write('Usage: ws rewind --all | --last N | --to <index> [--list] [--resume]\n');
      deps.renderer.write(
        '  wstack rewind <sessionId> --preview-history-to N | --history-to N (history only)\n',
      );
      deps.renderer.write('  --all      Rewind to session start\n');
      deps.renderer.write('  --last N   Rewind last N prompts\n');
      deps.renderer.write('  --to N     Rewind to checkpoint N\n');
      deps.renderer.write('  --list     List checkpoints\n');
      deps.renderer.write('  --resume   After rewind, truncate session history at checkpoint\n');
      return 1;
    }

    if (result.revertedFiles.length === 0 && result.errors.length === 0) {
      deps.renderer.write('No files to revert.\n');
      if (flags.resume) {
        // Still truncate even if no files changed
        const toIdx = result.toPromptIndex;
        await truncateHistory(toIdx, result.revertedFiles);
        deps.renderer.write(`  ${color.green('✓')} Session truncated at checkpoint ${toIdx}\n`);
      }
      return 0;
    }

    if (result.revertedFiles.length > 0) {
      deps.renderer.write(`\nReverted ${result.revertedFiles.length} file(s):\n`);
      for (const f of result.revertedFiles) {
        deps.renderer.write(`  ${color.green('✓')} ${f}\n`);
      }
    }

    if (result.errors.length > 0) {
      deps.renderer.write(`\n${result.errors.length} error(s):\n`);
      for (const e of result.errors) {
        deps.renderer.write(`  ${color.red('✗')} ${e}\n`);
      }
      return 1;
    }

    if (flags.resume) {
      const removed = await truncateHistory(result.toPromptIndex, result.revertedFiles);
      deps.renderer.write(
        `\n  ${color.green('✓')} Session truncated — ${removed} event(s) removed\n`,
      );
    } else {
      // Files moved back but the conversation did not. Resuming this session
      // replays a history that describes edits no longer on disk, and the model
      // will act on them. Say so rather than reporting a clean success.
      deps.renderer.write(
        `\n  ${color.yellow('!')} Conversation history left intact — it still describes the reverted edits.\n` +
          `    Re-run with --resume to truncate it at checkpoint ${result.toPromptIndex}.\n`,
      );
    }

    return 0;
  } catch (err) {
    deps.renderer.writeError(toErrorMessage(err));
    return 1;
  } finally {
    if (maintenance) {
      await maintenance.client
        .call('release_maintenance', { lease: maintenance.lease })
        .catch(() => undefined);
      await maintenance.client.close().catch(() => undefined);
    }
  }
};
