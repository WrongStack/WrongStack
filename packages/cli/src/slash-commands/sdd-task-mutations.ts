import { expectDefined } from '@wrongstack/core/utils';
import { decideReviewedTask } from '@wrongstack/sdd';
import { sddState } from '../services/sdd/state.js';
import {
  acceptReviewedTasks,
  markTaskCompleted,
  matchTaskNode,
} from '../services/sdd/task-manager.js';
import { sortTasksForSddDisplay } from './sdd-format.js';

export function executeSddTaskMutation(cmd: string, restJoined: string): { message: string } {
  switch (cmd) {
    case 'done':
    case 'complete': {
      const doneTracker = sddState.getTaskTracker();
      if (!doneTracker) {
        return { message: 'No tasks to complete.' };
      }

      if (!restJoined) {
        return {
          message:
            'Usage: /sdd done <task title or number>, or /sdd done all for every task in review',
        };
      }

      if (restJoined.trim().toLowerCase() === 'all') {
        const accepted = acceptReviewedTasks();
        const { completed, total, percentComplete } = doneTracker.getProgress();
        return {
          message:
            accepted === 0
              ? 'No tasks in review.'
              : `✅ ${accepted} reviewed task(s) accepted. (${completed}/${total} — ${percentComplete}%)`,
        };
      }

      if (!markTaskCompleted(restJoined)) {
        return { message: `No pending task matching "${restJoined}".` };
      }

      const remaining = doneTracker.getProgress();
      return {
        message: `✅ Task marked done! (${remaining.completed}/${remaining.total} — ${remaining.percentComplete}%)`,
      };
    }

    case 'skip': {
      const skipTracker = sddState.getTaskTracker();
      if (!skipTracker) return { message: 'No tasks to skip.' };
      if (!restJoined) return { message: 'Usage: /sdd skip <task title or number>' };

      const nodes = sortTasksForSddDisplay(skipTracker.getAllNodes());
      const match = matchTaskNode(nodes, restJoined);
      if (
        !match ||
        !['pending', 'in_progress', 'blocked', 'failed', 'review'].includes(match.status)
      )
        return { message: `No task matching "${restJoined}".` };
      skipTracker.updateNodeStatus(match.id, 'pending');

      const progress = skipTracker.getProgress();
      return {
        message: `⏭ Task skipped — moved to pending. (${progress.completed}/${progress.total} — ${progress.percentComplete}%)`,
      };
    }

    case 'return': {
      const tracker = sddState.getTaskTracker();
      if (!tracker) return { message: 'No tasks to send back.' };
      const [query = '', ...rest] = restJoined.split('::');
      if (!query.trim())
        return { message: 'Usage: /sdd return <task title or number> :: <what to change>' };
      const match = matchTaskNode(sortTasksForSddDisplay(tracker.getAllNodes()), query);
      const note = rest.join('::').trim();
      const merged = match ? tracker.getNode(match.id)?.metadata?.['mergedShas'] : undefined;
      if (!match || !decideReviewedTask(tracker, match.id, 'send_back', note))
        return { message: `No task in review matching "${query.trim()}".` };
      return {
        message: [
          `↩ "${match.title}" sent back${note ? ' with your note' : ''}. It is pending again.`,
          ...(Array.isArray(merged) && merged.length > 0
            ? [
                '  Its code is already merged and stays; the next attempt corrects it. /sdd rollback removes the merged code of the whole run.',
              ]
            : []),
        ].join('\n'),
      };
    }

    case 'fail': {
      const failTracker = sddState.getTaskTracker();
      if (!failTracker) return { message: 'No tasks to fail.' };
      if (!restJoined) return { message: 'Usage: /sdd fail <task title or number>' };

      const nodes = sortTasksForSddDisplay(failTracker.getAllNodes());
      const match = matchTaskNode(nodes, restJoined);
      if (!match || !['pending', 'in_progress', 'review'].includes(match.status))
        return { message: `No pending/in-progress task matching "${restJoined}".` };
      failTracker.updateNodeStatus(match.id, 'failed');

      const progress = failTracker.getProgress();
      return {
        message: `❌ Task marked as failed. (${progress.failed} failed · ${progress.completed}/${progress.total} done)`,
      };
    }

    case 'review': {
      const reviewTracker = sddState.getTaskTracker();
      if (!reviewTracker) return { message: 'No tasks to review.' };
      if (!restJoined) return { message: 'Usage: /sdd review <task title or number>' };

      const match = matchTaskNode(sortTasksForSddDisplay(reviewTracker.getAllNodes()), restJoined);
      if (!match || !['pending', 'in_progress'].includes(match.status))
        return { message: `No task matching "${restJoined}".` };
      reviewTracker.updateNodeStatus(match.id, 'review');

      const progress = reviewTracker.getProgress();
      return {
        message: `👁 Task sent to review. (${progress.review} in review)`,
      };
    }

    case 'edit': {
      const editTracker = sddState.getTaskTracker();
      if (!editTracker) return { message: 'No tasks to edit.' };
      if (!restJoined) return { message: 'Usage: /sdd edit <N> <new title or description>' };

      // Parse: /sdd edit <N> <new content>
      const parts = restJoined.split(/\s+/);
      const num = Number(parts[0]);
      if (Number.isNaN(num)) return { message: 'Usage: /sdd edit <N> <new title or description>' };

      const nodes = sortTasksForSddDisplay(editTracker.getAllNodes());
      if (num < 1 || num > nodes.length) return { message: `Task #${num} not found.` };

      const node = nodes[num - 1];
      if (!node) return { message: `Task #${num} not found.` };

      const newContent = parts.slice(1).join(' ');
      if (!newContent) return { message: 'Provide new title or description content.' };

      // Update title if content looks like a title (short) or description if longer
      if (newContent.length < 60) {
        editTracker.updateNode(node.id, { title: newContent });
      } else {
        editTracker.updateNode(node.id, { description: newContent });
      }

      return {
        message: `✏️ Task #${num} updated: "${newContent.slice(0, 50)}${newContent.length > 50 ? '…' : ''}"`,
      };
    }

    case 'undo': {
      const undoTracker = sddState.getTaskTracker();
      if (!undoTracker) {
        return { message: 'No tasks to undo.' };
      }
      const completed = undoTracker.getAllNodes({ status: ['completed'] });
      if (completed.length === 0) {
        return { message: 'No completed tasks to undo.' };
      }
      // Transition order distinguishes completions in the same millisecond.
      const latest = undoTracker.getTransitions().findLast(({ nodeId, to, timestamp }) => {
        if (to !== 'completed') return false;
        const node = undoTracker.getNode(nodeId);
        return node?.status === 'completed' && node.completedAt === timestamp;
      });
      // Restored graphs can lack history. Keep the last row for ties or missing times.
      const last = latest
        ? expectDefined(undoTracker.getNode(latest.nodeId))
        : completed.reduce((a, b) => ((a.completedAt ?? 0) > (b.completedAt ?? 0) ? a : b));
      undoTracker.updateNodeStatus(last.id, 'pending');
      sddState.syncExecutionPhase();
      const progress = undoTracker.getProgress();
      return {
        message: `↩ Undo: "${last.title}" back to pending. (${progress.completed}/${progress.total} — ${progress.percentComplete}%)`,
      };
    }
    default:
      throw new Error('Unsupported action: ' + cmd);
  }
}
