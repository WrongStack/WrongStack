import { effectivePanelPositions } from '../app-ui-state.js';
import { clipboardFailureMessage, writeClipboardTextOutcome } from '../clipboard.js';
import type { KeyEvent } from '../components/input.js';
import {
  inspectOverlayHeaderActionAt,
  resolveInspectOverlayContent,
} from '../components/inspect-overlay.js';
import { escCloseAction, escSelfOwnedPanelOpen } from '../esc-close-panels.js';
import { actionForFKeyPanel, fKeyEntryFor } from '../f-key-panels.js';
import type { KeyRouteContext } from '../key-handler-context.js';
import { liveStreamStoreOf } from '../live-stream-store.js';
import {
  routeModalOverlayKey,
  routePanelEscapeKey,
  routeSettingsOverlayKey,
} from '../overlay-key-router.js';
import { isPanelLauncherShortcut } from '../panel-launcher.js';
import { sddLifecycleEntry } from '../sdd-lifecycle-entry.js';
import { standaloneModalStoreOf } from '../standalone-modal-store.js';

const ESC_DOUBLE_PRESS_MS = 1000;

/**
 * Overlay/panel routes, moved verbatim from handleKey (decomposition Phase 3
 * — docs/decomposition-plan.md). Membership delta recorded per D2: the
 * chord (Ctrl+B/Y) and F-key panel toggles, and the SDD board drill-down
 * ride with this route as the panel family (no dedicated slice among the
 * approved route names).
 *
 * Orchestrator call order (pinned): routeModalOverlay → picker routing →
 * routeEscClosePanels → routeDoubleEsc → routeChordPanels → routeFKeyPanels → routeSddBoard →
 * routeSettingsOverlay → routePanelEscapeRouter.
 */

/** Modal overlays with their own dedicated UI (confirmQueue, enhance,
 * modelPicker, autonomyPicker, settingsPicker, rewindOverlay, helpOpen). */
export function routeModalOverlay(ctx: KeyRouteContext, input: string, key: KeyEvent): boolean {
  if (standaloneModalStoreOf(ctx.dispatch).get() !== null) {
    return true;
  }
  if (
    routeModalOverlayKey(
      {
        state: ctx.state,
        enhanceCancelled: ctx.enhanceCancelledRef,
        enhanceController: ctx.enhanceAbortRef,
        inspectPointerAction:
          key.mouse?.kind === 'press' && key.mouse.button === 'left'
            ? inspectOverlayHeaderActionAt(
                ctx.inspectOverlayHeaderRef?.current ?? null,
                key.mouse.x,
                key.mouse.y,
              )
            : null,
        dispatch: ctx.dispatch,
        copyInspectOverlay: () => {
          const overlay = ctx.state.inspectOverlay;
          if (!overlay) return;
          const content = resolveInspectOverlayContent(
            overlay,
            ctx.state.entries,
            liveStreamStoreOf(ctx.dispatch).get().toolStream,
          );
          ctx.detach(
            writeClipboardTextOutcome(content.body).then((outcome) => {
              if (outcome.ok) {
                ctx.onHistoryCopy?.(overlay.entryId);
              } else {
                // Failed copies (no clipboard tool, or over the OSC 52 size
                // cap) must not be silent — surface a warn transcript entry.
                ctx.dispatch({
                  type: 'addEntry',
                  entry: { kind: 'warn', text: clipboardFailureMessage(outcome.reason) },
                });
              }
            }),
            'Inspect copy',
          );
        },
      },
      input,
      key,
    )
  ) {
    return true;
  }
  return false;
}

/**
 * Double-Esc clears the input buffer. When the user presses Esc twice
 * within ESC_DOUBLE_PRESS_MS ms while the buffer is non-empty, clear it.
 * This mirrors the behaviour of bash's Ctrl+C double-press clearing the
 * line, adapted for Esc (no Ctrl needed).
 */
export function routeDoubleEsc(ctx: KeyRouteContext, key: KeyEvent): boolean {
  if (key.escape) {
    const now = Date.now();
    if (ctx.state.buffer.length > 0 && now - ctx.lastEscAtRef.current < ESC_DOUBLE_PRESS_MS) {
      ctx.dispatch({ type: 'clearInput' });
      ctx.lastEscAtRef.current = 0;
      return true;
    }
    ctx.lastEscAtRef.current = now;
  }
  return false;
}

/**
 * Esc closes the topmost panel BEFORE the busy-interrupt ladder. Pressing
 * Esc with a monitor/panel open means "close this panel", not "abort the
 * run and drop the queue" — even mid-stream. Panels whose own useInput owns
 * Esc (kanban's inline prompt, worktree, goal kanban, phase monitor) are
 * only CONSUMED here: the broadcast useInput model delivers the same
 * keypress to their handler, which performs the close/cancel itself. Either
 * way the double-Esc clear-input timer is disarmed — an Esc spent on a panel
 * must not count toward the buffer-wipe double-press. Bash mode owns Esc
 * too — but only after the panel router above, so an open monitor still
 * closes first; exiting the shell composer must NOT read as a
 * busy-interrupt.
 */
export function routeEscClosePanels(ctx: KeyRouteContext, key: KeyEvent): boolean {
  if (key.escape) {
    const panelClose = escCloseAction(ctx.state);
    if (panelClose) {
      ctx.dispatch(panelClose);
      ctx.lastEscAtRef.current = 0;
      return true;
    }
    if (ctx.closeMailboxPanel) {
      ctx.closeMailboxPanel();
      ctx.lastEscAtRef.current = 0;
      return true;
    }
    if (escSelfOwnedPanelOpen(ctx.state)) {
      // Sidebar twins do not mount the bottom component's useInput handler.
      const positions = effectivePanelPositions(
        ctx.state,
        ctx.getSettings?.(),
        ctx.terminalColumns,
      );
      if (ctx.state.worktreeMonitorOpen && positions.worktree === 'sidebar') {
        ctx.dispatch({ type: 'toggleWorktreeMonitor' });
      } else if (ctx.state.kanbanPanelOpen && positions.kanban === 'sidebar') {
        ctx.dispatch({ type: 'toggleKanbanPanel' });
      }
      ctx.lastEscAtRef.current = 0;
      return true;
    }
    if (ctx.state.bashMode) {
      ctx.dispatch({ type: 'bashModeExit' });
      ctx.lastEscAtRef.current = 0;
      return true;
    }
  }
  return false;
}

/**
 * Monitor-overlay chords. Ctrl+F/G/T are the primary chords; F2/F3/F4 are
 * terminal-safe aliases because some terminals intercept the chord before it
 * reaches the app (notably Windows Terminal eats Ctrl+F for "Find"). Ctrl+B
 * opens the SDD board, Ctrl+Y the project kanban (chord-only — no F-key
 * alias; Ctrl+J is unsuitable because Ink 7 special-cases 0x0A as Enter).
 */
export function routeChordPanels(ctx: KeyRouteContext, input: string, key: KeyEvent): boolean {
  if (!ctx.state.bashMode && isPanelLauncherShortcut(input, key)) {
    ctx.dispatch({ type: 'fKeyPickerOpen' });
    return true;
  }
  if (key.ctrl && input === 'b') {
    ctx.dispatch({ type: 'toggleSddBoardMonitor' });
    return true;
  }
  if (key.ctrl && input === 'y') {
    ctx.dispatch({ type: 'toggleKanbanPanel' });
    return true;
  }
  return false;
}

/**
 * F-key / Ctrl-alias dispatch — table-driven via fKeyEntryFor. Entries with
 * hostAction need host-side work; the rest dispatch directly via
 * actionForFKeyPanel.
 */
export function routeFKeyPanels(ctx: KeyRouteContext, input: string, key: KeyEvent): boolean {
  const fKeyMatched = fKeyEntryFor(key.fn, key.ctrl, input);
  if (fKeyMatched) {
    const entry = fKeyMatched;
    switch (entry.hostAction) {
      case 'openProjectPicker': {
        if (ctx.state.projectPicker.open) {
          ctx.dispatch({ type: 'projectPickerClose' });
        } else {
          ctx.dispatch({ type: 'closeAllPanels' });
          ctx.openProjectPicker();
        }
        return true;
      }
      case 'loadLiveSessions': {
        if (!ctx.state.sessionsPanelOpen) {
          ctx.dispatch({ type: 'toggleSessionsPanel' });
          ctx.loadLiveSessions();
        } else {
          ctx.dispatch({ type: 'toggleSessionsPanel' });
        }
        return true;
      }
      case 'openStatuslinePicker': {
        ctx.openStatuslinePicker();
        return true;
      }
      case undefined: {
        const action = actionForFKeyPanel(entry, ctx.statuslineHiddenItems);
        if (action) {
          ctx.dispatch(action);
          return true;
        }
        break;
      }
    }
  }
  return false;
}

/**
 * SDD board drill-down. While the SDD board overlay is open, ←/→ drive the
 * per-phase drill-down and `c`/`z`/`x` drive run lifecycle — clean
 * worktrees / rollback commits / destroy. The lifecycle shortcuts MUST be
 * gated on an empty input draft (and bash mode opts out entirely):
 * otherwise typing literal letters in chat would silently fire destructive
 * lifecycle ops.
 */
export function routeSddBoard(ctx: KeyRouteContext, input: string, key: KeyEvent): boolean {
  if (
    ctx.state.sddBoard?.monitorOpen &&
    !key.ctrl &&
    !key.meta &&
    ctx.draftRef.current.buffer === '' &&
    !ctx.state.bashMode
  ) {
    if (key.rightArrow) {
      ctx.dispatch({ type: 'sddBoardFocusNext' });
      return true;
    }
    if (key.leftArrow) {
      ctx.dispatch({ type: 'sddBoardFocusPrev' });
      return true;
    }
    if (input === 'c' || input === 'z' || input === 'x') {
      // c = clean worktrees · z = rollback merged commits · x = destroy.
      // Prefer the live run control (it self-refuses while running and works
      // between stop and registry-clear); fall back to the host's disk-backed
      // applySddLifecycle so the keys keep working once the run has finished.
      // The composer stays live under the board, so any of these letters can
      // be the start of a prompt: ask first, let Enter mean no, and hand the
      // letters back when the user goes on typing ("copy" ends in a `y`).
      const op = input === 'c' ? 'cleanup_worktrees' : input === 'z' ? 'rollback' : 'destroy';
      // Opening the prompt closes the board; bring it back once, either way.
      let boardBack = false;
      const reopenBoard = () => {
        if (!boardBack) ctx.dispatch({ type: 'toggleSddBoardMonitor' });
        boardBack = true;
      };
      ctx.dispatch({
        type: 'slashConfirmOpen',
        info: {
          question: SDD_LIFECYCLE_QUESTIONS[op],
          defaultYes: false,
          resolve: (confirmed) => {
            reopenBoard();
            if (confirmed) runSddLifecycle(ctx, op);
          },
          typing: {
            openedAt: Date.now(),
            resume: (text) => {
              reopenBoard();
              const draft = (ctx.draftRef.current.buffer || input) + text;
              ctx.setDraft(draft, draft.length);
            },
          },
        },
      });
      return true;
    }
  }
  return false;
}

type SddLifecycleOp = 'cleanup_worktrees' | 'rollback' | 'destroy';

const SDD_LIFECYCLE_QUESTIONS: Record<SddLifecycleOp, string> = {
  cleanup_worktrees: 'Remove all SDD worktrees and branches, including unmerged work?',
  rollback: 'Revert the commits this SDD run merged?',
  destroy:
    'Destroy the SDD project? This stops the run and deletes its worktrees (including unmerged work), specs, task graphs and boards.',
};

function runSddLifecycle(ctx: KeyRouteContext, op: SddLifecycleOp): void {
  const run = ctx.getSddRun?.();
  if (op !== 'destroy' && run) {
    const fn = op === 'cleanup_worktrees' ? run.cleanupWorktrees() : run.rollback();
    // A locked worktree or dirty index rejects here.
    ctx.detach(
      Promise.resolve(fn).then((r) => {
        ctx.dispatch({ type: 'addEntry', entry: sddLifecycleEntry(op, r) });
      }),
      `SDD ${op}`,
    );
    return;
  }
  if (ctx.onSddLifecycle) {
    ctx.detach(
      ctx.onSddLifecycle(op).then((r) => {
        ctx.dispatch({ type: 'addEntry', entry: sddLifecycleEntry(op, r) });
      }),
      `SDD ${op}`,
    );
  } else {
    ctx.dispatch({
      type: 'addEntry',
      entry: { kind: 'warn', text: 'SDD lifecycle is not available in this session.' },
    });
  }
}

/** The settings overlay owns keys while open (routed before panels). */
export function routeSettingsOverlay(
  ctx: KeyRouteContext,
  input: string,
  key: KeyEvent,
  isEnter: boolean,
): boolean {
  if (
    routeSettingsOverlayKey(
      {
        state: ctx.state,
        getSettings: ctx.getSettings,
        saveSettings: ctx.saveSettings,
        getActiveModelReasoningEffortLevels: ctx.getActiveModelReasoningEffortLevels,
        lastEnterAt: ctx.lastEnterAtRef,
        dispatch: ctx.dispatch,
      },
      input,
      key,
      isEnter,
    )
  ) {
    return true;
  }
  return false;
}

/** Panel Escape router (bottom-routed process list etc.). */
export function routePanelEscapeRouter(ctx: KeyRouteContext, key: KeyEvent): boolean {
  if (
    routePanelEscapeKey(
      ctx.state,
      key,
      ctx.dispatch,
      effectivePanelPositions(ctx.state, ctx.getSettings?.(), ctx.terminalColumns).processList !==
        'sidebar',
    )
  ) {
    return true;
  }
  return false;
}
