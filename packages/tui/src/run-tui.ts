import { createWriteStream, type WriteStream } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { scrubErrorText } from '@wrongstack/core/security';
import { TerminalLifecycle, writeErr } from '@wrongstack/core/utils';
import React from 'react';
import { App } from './app.js';
import { AppErrorBoundary } from './components/app-error-boundary.js';
import {
  clearImagePreviewCache,
  resolveEffectiveGraphicsProtocol,
} from './graphics/image-preview-cache.js';
import { titleAnimationAllowed } from './motion.js';
import { ALT_SCREEN_ON } from './mouse.js';
import { createExitOrchestrator } from './run-tui-exits.js';
import { resolveTuiLaunchPlan } from './run-tui-launch.js';
import { mountInkApp } from './run-tui-mount.js';
import type { RunTuiOptions } from './run-tui-options.js';
import { createRunTuiTitleController } from './run-tui-title-controller.js';
import { createSynchronizedStdout, stripTerminalGraphicsResponses } from './sync-stdout.js';
import {
  AUTOWRAP_OFF,
  BRACKETED_PASTE_ON,
  CURSOR_HIDE,
  KITTY_DELETE_ALL_IMAGES,
} from './terminal-modes.js';
import { createProgramResumeReporter, startProgramStatusReporter } from './terminal-protocols.js';

// Re-export autonomy stage types from core for backward compatibility
export type { AutonomyStage } from '@wrongstack/contracts/types';
export type { RunTuiOptions } from './run-tui-options.js';
export { silenceTerminal, unsilenceTerminal } from './terminal-silence.js';

export async function runTui(opts: RunTuiOptions): Promise<number> {
  const stdout = process.stdout;
  const stdin = process.stdin;

  // Launch-prep (TTY guard, capability probe, mouse-mode opt-in, terminal
  // silence) lives in resolveTuiLaunchPlan — moved verbatim there in
  // decomposition Phase 1 R1 (docs/decomposition-plan.md). The lifecycle
  // manager stays local: raw-mode acquisition/release spans the session,
  // and cleanup must still close opts.agent.ctx.session on every path.
  const launch = resolveTuiLaunchPlan(opts);
  if (!launch.ok) return launch.exitCode;
  const { capability, mouseEnabled } = launch;

  // Acquire and release raw mode through the lifecycle manager. This guarantees
  // exactly one setRawMode(true) at startup and exactly one setRawMode(false)
  // on any exit path (normal return, signal, uncaught exception, force-exit).
  const lifecycle = new TerminalLifecycle();

  // ── Optional raw stdout trace (WRONGSTACK_TUI_TRACE=1 | <path>) ─────────
  // Tees every byte written to the terminal into a file so rendering
  // artifacts (ghost/duplicated frames, scroll desyncs) can be diagnosed
  // from a byte-exact capture instead of guesswork. `1` picks a temp path;
  // any other non-empty value is used as the output path verbatim. The tee
  // sits below Ink and terminal-silence: it sees exactly what the terminal
  // sees. Restored (and the file flushed) on every cleanup path.
  const traceEnv = process.env['WRONGSTACK_TUI_TRACE'];
  let restoreTrace: (() => void) | null = null;
  if (traceEnv && traceEnv !== '0') {
    const tracePath =
      traceEnv === '1' ? join(tmpdir(), `wstack-tui-trace-${process.pid}.bin`) : traceEnv;
    try {
      const stream: WriteStream = createWriteStream(tracePath);
      const realWrite = stdout.write.bind(stdout);
      const teeWrite: typeof stdout.write = (chunk, encodingOrCb?, cb?) => {
        try {
          stream.write(typeof chunk === 'string' ? chunk : Buffer.from(chunk));
        } catch {
          // Trace best-effort only — never interfere with the real write.
        }
        return realWrite(chunk as never, encodingOrCb as never, cb as never);
      };
      stdout.write = teeWrite;
      restoreTrace = () => {
        stdout.write = realWrite;
        try {
          stream.end();
        } catch {
          // Already closed — ignore.
        }
      };
    } catch {
      // Trace file could not be created — run without tracing.
    }
  }

  // Suppress the one-time maxTools warning on the provider — the StatusBar
  // surfaces the dropped-tool count as a visible chip instead, so a raw
  // process.emitWarning to stderr is redundant (and already swallowed by
  // silenceTerminal's process.on('warning') interceptor). This call is
  // explicit defense-in-depth: it documents intent and survives a future
  // change to silenceTerminal's warning interception.
  const provider = opts.agent.ctx.provider as unknown as
    | {
        suppressMaxToolsWarning?: (() => void) | undefined;
      }
    | undefined;
  if (provider?.suppressMaxToolsWarning) {
    provider.suppressMaxToolsWarning();
  }

  // Resolve the full pointer-mode opt-in. The App component owns the actual
  // lifecycle: managed history always captures wheel reports, while this flag
  // adds drag/clickable UI. cleanup() below sends MOUSE_OFF unconditionally so
  // the terminal is never left reporting mouse events after exit.

  const inkStdin: NodeJS.ReadStream = stdin;
  let restoreStdinGraphicsFilter: (() => void) | undefined;
  if (capability.graphicsProtocol === 'kitty') {
    // Filter asynchronous Kitty APC responses (`\x1b_Gi=...;OK\x1b\\`) out of
    // stdin.read() in-place rather than attaching a pre-mount `'data'` listener
    // (which would prematurely switch stdin into flowing mode and drop boot keys).
    const rawStdinRead = inkStdin.read;
    const origStdinRead = rawStdinRead.bind(inkStdin);
    const wrappedRead: typeof inkStdin.read = ((size?: number) => {
      const chunk = origStdinRead(size);
      if (chunk === null) return null;
      if (typeof chunk === 'string' || Buffer.isBuffer(chunk)) {
        const stripped = stripTerminalGraphicsResponses(chunk);
        return stripped.length > 0 ? stripped : null;
      }
      return chunk;
    }) as typeof inkStdin.read;
    inkStdin.read = wrappedRead;
    restoreStdinGraphicsFilter = () => {
      if (inkStdin.read === wrappedRead) {
        inkStdin.read = rawStdinRead;
      }
    };
  }

  // Animated window/tab title: a braille spinner + live status (thinking /
  // running a tool) driven by the EventBus, scrolling the app name when idle.
  // Out-of-band OSC sequence, so it never touches Ink's render. Reset on
  // cleanup(). Disabled when WRONGSTACK_NO_TITLE=1 (handled inside
  // startTerminalTitle) or titleAnimation is false.
  //
  // Wrapped in a small start/stop controller (idempotent) so the TUI
  // `/settings` picker can toggle the title animation live without a restart.
  const {
    controller: titleController,
    start: startTitle,
    stop: stopTitle,
  } = createRunTuiTitleController({
    stdout,
    events: opts.events,
    model: opts.model,
    projectRoot: opts.projectRoot,
  });
  if (titleAnimationAllowed(opts.titleAnimation)) startTitle();

  // Out-of-band OSC 7501 (Program Status) and OSC 7577 (Program Resume):
  // always strips OSC7577_TOKEN from process.env before any child process spawns.
  const programStatus = startProgramStatusReporter({
    stdout,
    events: opts.events,
    appName: 'wrongstack',
  });
  const programResume = createProgramResumeReporter({
    stdout,
    cwd: opts.projectRoot,
  });
  const initialSessionId = opts.getSessionId?.();
  if (initialSessionId) {
    programResume.reportSession(initialSessionId, opts.projectRoot);
  }
  const wrappedOnResumeSession = opts.onResumeSession
    ? async (...args: Parameters<NonNullable<typeof opts.onResumeSession>>) => {
        const res = await opts.onResumeSession!(...args);
        if (!res || !('restart' in res)) {
          programResume.reportSession(opts.getSessionId?.() ?? args[0], opts.projectRoot);
        }
        return res;
      }
    : undefined;

  // Coalesce burst writes within the same microtask into atomic DECSET 2026
  // synchronized output frames (`\x1b[?2026h ... \x1b[?2026l`). Layered above
  // the trace tee so `WRONGSTACK_TUI_TRACE=1` records exact wire bytes.
  const syncStdout = createSynchronizedStdout(stdout, {
    enabled: capability.supportsSyncOutput,
  });

  // Exit orchestration (idempotent cleanup, durable teardown, the six exit
  // paths, registration lifecycle) moved verbatim into createExitOrchestrator
  // (decomposition Phase 1 R4 — docs/decomposition-plan.md). The cleaned and
  // alternate-screen flags and the registration handle live there now;
  // accessors cross the boundary both ways.
  const exits = createExitOrchestrator({
    opts,
    stdout,
    inkStdin,
    lifecycle,
    stopTitle,
    stopProgramStatus: () => programStatus.stop(),
    clearProgramResume: () => programResume.clear(),
    restoreTrace: () => {
      restoreTrace?.();
    },
    disposeSyncStdout: () => {
      restoreStdinGraphicsFilter?.();
      syncStdout.dispose();
    },
    deleteKittyImagesOnExit: capability.graphicsProtocol === 'kitty',
  });

  // ── Durable teardown, rapid-Ctrl+C force-exit, signal/exit handlers, the
  // raw-stdin Ctrl+C watcher, and their detach path all moved verbatim into
  // createExitOrchestrator (Phase 1 R4).

  return new Promise<number>((resolve) => {
    exits.attachResolve(resolve);
    // Ink mount handle — hoisted so the waitUntilExit wiring below (outside
    // the try) can reach it. Assigned by mountInkApp inside the try.
    let mount: ReturnType<typeof mountInkApp>;

    // Physically clear the visible screen + scrollback on `/clear`.
    // Notably we do NOT call the Ink Instance's clear() and do NOT emit \x1b[H.
    //
    // Ink's Instance.clear() calls logUpdate.clear() (which erases Ink's
    // output and resets the line tracker) then logUpdate.sync(oldOutput)
    // (which sets the tracker back to the OLD output dimensions).  Since
    // the terminal is already empty after the clear, logUpdate now thinks
    // N lines of phantom content are on screen.  When the subsequent render
    // produces fresh (short) output, logUpdate tries to `eraseLines(N)` from
    // cursor position (0,0) — the N cursor-up sequences overshoot the top
    // of the terminal and the output lands in the wrong place, producing
    // duplicated input lines and a garbled interface.
    //
    // Instead we only physically clear the screen (\x1b[2J) and scrollback
    // (\x1b[3J) — WITHOUT \x1b[H (cursor home) — and let Ink's natural
    // re-render (triggered by the state changes in onClearHistory) produce
    // the fresh output from the correct cursor position.  Ink and logUpdate
    // keep their pre-clear tracker values so the ANSI diff is calculated
    // relative to a cursor that still matches reality.
    const clearTerminal = () => {
      clearImagePreviewCache();
      // This clear does not pass through Ink: the frame differ must not treat
      // the rows it remembers as still on screen.
      mount?.invalidateFrame();
      try {
        const kittyActive =
          capability.graphicsProtocol === 'kitty' ||
          resolveEffectiveGraphicsProtocol(capability.graphicsProtocol) === 'kitty';
        syncStdout.stream.write(`${kittyActive ? KITTY_DELETE_ALL_IMAGES : ''}\x1b[2J\x1b[3J`);
      } catch {
        // stdout may be closed mid-teardown — ignore.
      }
    };
    const reportStartupFailure = (err: unknown): void => {
      const message = `wstack: TUI failed to start: ${
        err instanceof Error ? err.message : String(err)
      }\n`;
      // `resolveTuiLaunchPlan()` intentionally silences stderr while Ink owns
      // the screen. A mount error happens before Ink can own anything, though:
      // print it only after durable teardown restores the normal buffer and
      // unsilences stderr, or the only useful diagnostic disappears on every
      // platform.
      // `settle` owns the bounded session close. Do not await a second close
      // here: a stalled writer must not prevent the failure from reaching the
      // user.
      exits.settle(1, () => writeErr(message));
    };
    try {
      // A full-screen TUI must not share the normal buffer's scrollback. DECSET
      // 1049 saves the shell screen and enters a fresh alternate buffer;
      // terminals disable native scrollback/scrollbars for that buffer.
      stdout.write(ALT_SCREEN_ON);
      exits.markAlternateScreenActive();
      // The composer paints its own caret. Ink's fullscreen path can skip
      // log-update's cursor hide because we entered the alternate screen ourselves.
      stdout.write(CURSOR_HIDE);
      // Autowrap off for the session; the exit orchestrator turns it back on
      // before the normal screen is restored (see AUTOWRAP_OFF).
      stdout.write(AUTOWRAP_OFF);
      stdout.write(BRACKETED_PASTE_ON);
      stdout.write('\x1b[2J\x1b[H');

      // Acquire raw mode through the lifecycle manager. This is the last
      // setRawMode call before Ink takes over stdin, closing the Windows ConPTY
      // readline→Ink handoff race (acquire is idempotent).
      lifecycle.acquire(stdin);
      const app = React.createElement(App, {
        agent: opts.agent,
        slashRegistry: opts.slashRegistry,
        skillLoader: opts.skillLoader,
        getResourceMenu: opts.getResourceMenu,
        secretInputController: opts.secretInputController,
        attachments: opts.attachments,
        events: opts.events,
        tokenCounter: opts.tokenCounter,
        visionAdapters: opts.visionAdapters,
        supportsVision: opts.supportsVision,
        model: opts.model,
        banner: opts.banner ?? true,
        queueStore: opts.queueStore,
        queueStoreFor: opts.queueStoreFor,
        onQueueChange: opts.onQueueChange,
        leaderAutoWake: opts.leaderAutoWake,
        yolo: opts.yolo,
        getYolo: opts.getYolo,
        onYolo: opts.onYolo,
        getAutonomy: opts.getAutonomy,
        getEternalEngine: opts.getEternalEngine,
        getParallelEngine: opts.getParallelEngine,
        getSddRun: opts.getSddRun,
        onSddLifecycle: opts.onSddLifecycle,
        subscribeEternalIteration: opts.subscribeEternalIteration,
        subscribeEternalStage: opts.subscribeEternalStage,
        subscribeGoal: opts.subscribeGoal,
        appVersion: opts.appVersion,
        provider: opts.provider,
        family: opts.family,
        keyTail: opts.keyTail,
        profile: opts.profile,
        profileConfigPath: opts.profileConfigPath,
        autonomyAgents: opts.autonomyAgents,
        latestVersion: opts.latestVersion,
        updateAvailable: opts.updateAvailable,
        subscribeUpdateReady: opts.subscribeUpdateReady,
        getPickableProviders: opts.getPickableProviders,
        switchProviderAndModel: opts.switchProviderAndModel,
        switchAutonomy: opts.switchAutonomy,
        effectiveMaxContext: opts.effectiveMaxContext,
        onExit: exits.recordExitCode,
        director: opts.director ?? null,
        getDirector: opts.getDirector,
        fleetRoster: opts.fleetRoster,
        onClearHistory: opts.onClearHistory
          ? (dispatch) => opts.onClearHistory?.(dispatch)
          : undefined,
        clearTerminal,
        fleetStreamController: opts.fleetStreamController,
        agentTranscripts: opts.agentTranscripts,
        interruptController: opts.interruptController,
        enhanceController: opts.enhanceController,
        enhanceEnabled: opts.enhanceController?.enabled ?? true,
        getEnhancerReasoning: opts.getEnhancerReasoning,
        getActiveModelReasoningEffortLevels: opts.getActiveModelReasoningEffortLevels,
        buildEnhancerProvider: opts.buildEnhancerProvider,
        getEnhanceFallbackRef: opts.getEnhanceFallbackRef,
        getConfiguredRefinerRef: opts.getConfiguredRefinerRef,
        midRunSendPicker: opts.getSettings?.().midRunSendPicker ?? true,
        midRunSendMode: opts.midRunSendMode,
        statuslineHiddenItems: opts.statuslineHiddenItems,
        setStatuslineHiddenItems: opts.setStatuslineHiddenItems,
        saveStatuslineHiddenItems: opts.saveStatuslineHiddenItems,
        statuslineLines: opts.statuslineLines,
        setStatuslineLines: opts.setStatuslineLines,
        saveStatuslineLines: opts.saveStatuslineLines,
        statuslineDensities: opts.statuslineDensities,
        setStatuslineDensities: opts.setStatuslineDensities,
        saveStatuslineDensities: opts.saveStatuslineDensities,
        statuslineOrder: opts.statuslineOrder,
        setStatuslineOrder: opts.setStatuslineOrder,
        saveStatuslineOrder: opts.saveStatuslineOrder,
        agentsMonitorController: opts.agentsMonitorController,
        initialGoal: opts.initialGoal,
        initialAsk: opts.initialAsk,
        getSDDContext: opts.getSDDContext,
        onSDDOutput: opts.onSDDOutput,
        sessionsDir: opts.sessionsDir,
        projectRoot: opts.projectRoot,
        getSettings: opts.getSettings,
        getLeaderEffort: opts.getLeaderEffort,
        saveSettings: opts.saveSettings,
        saveThemePreset: opts.saveThemePreset,
        configStore: opts.configStore,
        getPluginItems: opts.getPluginItems,
        onPluginToggle: opts.onPluginToggle,
        getMcpServers: opts.getMcpServers,
        onMcpToggle: opts.onMcpToggle,
        onMcpRestart: opts.onMcpRestart,
        onMcpManage: opts.onMcpManage,
        getToolsItems: opts.getToolsItems,
        onToolToggle: opts.onToolToggle,
        getBrainData: opts.getBrainData,
        onBrainRiskLevel: opts.onBrainRiskLevel,
        brainPanelHost: opts.brainPanelHost,
        subagentModelsHost: opts.subagentModelsHost,
        getShadowData: opts.getShadowData,
        onShadowStart: opts.onShadowStart,
        onShadowStop: opts.onShadowStop,
        authHost: opts.authHost,
        acpPickerHost: opts.acpPickerHost,
        predictNext: opts.predictNext,
        onSuggestionsParsed: opts.onSuggestionsParsed,
        getSuggestions: opts.getSuggestions,
        getAutoSuggestions: opts.getAutoSuggestions,
        autonomyNextPrompt: opts.autonomyNextPrompt,
        setSuggestions: opts.setSuggestions,
        chime: opts.chime,
        confirmExit: opts.confirmExit,
        titleController,
        mouse: mouseEnabled,
        capability,
        modeLabel: opts.modeLabel,
        tokenSavingMode: opts.tokenSavingMode,
        toolCount: opts.toolCount,
        getModeLabel: opts.getModeLabel,
        getModes: opts.getModes,
        switchMode: opts.switchMode,
        registerDebugStreamCallback: opts.registerDebugStreamCallback,
        restoreDebugStreamCallback: opts.restoreDebugStreamCallback,
        restoredMessages: opts.restoredMessages,
        restoredToolCalls: opts.restoredToolCalls,
        restoredEvents: opts.restoredEvents,
        listSessions: opts.listSessions,
        forkSession: opts.forkSession,
        onResumeSession: wrappedOnResumeSession,
        treeCoordinator: opts.treeCoordinator,
        pluginUiRegistry: opts.pluginUiRegistry,
        getProjectPickerItems: opts.getProjectPickerItems,
        onProjectSelect: opts.onProjectSelect,
        requestExit: opts.requestExit,
        getLiveSessions: opts.getLiveSessions,
        onSwitchToSession: opts.onSwitchToSession,
        initialAgentsMonitorOpen: opts.initialAgentsMonitorOpen,
        subscribeCoordinatorEvents: opts.subscribeCoordinatorEvents,
        onPanelOpen: opts.onPanelOpen,
        onCoordinatorStart: opts.onCoordinatorStart,
        onCoordinatorStop: opts.onCoordinatorStop,
        onCoordinatorTasks: opts.onCoordinatorTasks,
        onCoordinatorClaim: opts.onCoordinatorClaim,
        onCoordinatorComplete: opts.onCoordinatorComplete,
        onCoordinatorFail: opts.onCoordinatorFail,
        onCoordinatorStatus: opts.onCoordinatorStatus,
        memoryStore: opts.memoryStore,
      });
      // A render throw outside a transcript row would otherwise unmount the
      // whole tree and end a session whose agent and log are still intact.
      const appElement = React.createElement(AppErrorBoundary, null, app);
      // Render + inkStdin wiring + raw-Ctrl+C arming + resize erase moved
      // verbatim into mountInkApp (decomposition Phase 1 R3 —
      // docs/decomposition-plan.md). Its internal catch reports through
      // onStartupFailure and returns null; the catch below stays as a
      // last-resort safety net for this try's terminal-mode setup.
      mount = mountInkApp({
        appElement,
        inkStdin,
        stdout: syncStdout.stream,
        onRawCtrlC: exits.onRawCtrlC,
        onStartupFailure: reportStartupFailure,
      });
      if (!mount) return;
      // Wire the hoisted reference so signal handlers can unmount Ink.
      exits.setInkInstance(mount.instance);
    } catch (err) {
      // Safety net for the terminal-mode setup above — mountInkApp reports
      // its own mount failures through onStartupFailure and returns null.
      reportStartupFailure(err);
      return;
    }
    mount.instance
      .waitUntilExit()
      .then(() => {
        mount.detachResize();
        exits.settle(exits.getRunExitCode());
      })
      .catch((err: unknown) => {
        mount.detachResize();
        // Ink may have drawn the error into the alternate screen, which
        // cleanup discards. Keep the cause visible on the restored shell.
        exits.settle(1, () => {
          const detail = err instanceof Error ? (err.stack ?? err.message) : String(err);
          writeErr(`wstack: TUI render failed: ${scrubErrorText(detail)}\n`);
        });
      });
  });
}
