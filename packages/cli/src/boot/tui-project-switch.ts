/**
 * switchProjectInPlace — extracted from the TUI branch of execute().
 *
 * Phase B step 2. Re-roots the live TUI process to a new project: new
 * paths, session store, writer, rebuilt system prompt, old session
 * close and project.switched event emission.
 *
 * All mutable state mutations go through `state.*` (TuiRuntimeState).
 * The caller syncs locals back after the TUI branch ends.
 */
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { type EventBus, TOKENS } from '@wrongstack/contracts/kernel';
import type { Config, MemoryPort, ModeStore, SkillLoader } from '@wrongstack/contracts/types';
import { resetSessionSubagentPolicy } from '@wrongstack/coordination';
import {
  type Agent,
  type Context,
  DefaultSystemPromptBuilder,
  providerToolSurfaceForVariant,
  setQueuedMessagesSnapshot,
} from '@wrongstack/core/agent';
import { restoreSessionPermissionOverrides } from '@wrongstack/core/security';
import { restoreRequiredSkillsFromEvents } from '@wrongstack/core/skills';
import { DefaultSessionStore } from '@wrongstack/core/storage';
import {
  activateProjectStateGuard,
  clearLeaderEffortOverride,
  resolveWstackPaths,
  sessionScopedPath,
} from '@wrongstack/core/utils';
import { prepareProjectPermissionSwitch } from '@wrongstack/runtime';
import { isLaunchedByAgora } from '../agora/host-protocol.js';
import { scheduleProjectSuccessor } from '../services/project-successor.js';
import type { TuiRuntimeState } from './tui-runtime-state.js';

const AGENT_BUSY = 'Cannot switch: the agent is working. Stop it first.';

/**
 * Agora takes reports only from the process it started, and its folder and
 * path claims for this terminal are those of the first project.
 */
const AGORA_OWNS_TERMINAL =
  'This terminal belongs to this project in Agora. To work in another project, start a new agent there from Agora.';

export interface ProjectSwitchContext {
  state: TuiRuntimeState;
  context: Context;
  events: EventBus;
  agent: Agent;
  config: Config;
  tokenCounter: import('@wrongstack/contracts/types').TokenCounter;
  modeId: string | undefined;
  modeStore: ModeStore | undefined;
  memoryStore: MemoryPort | undefined;
  skillLoader: SkillLoader | undefined;
  /** attachTodosCheckpoint — from execute() scope. */
  attachTodosCheckpoint: (
    state: import('@wrongstack/core/agent').ConversationState,
    todosPath: string,
    sessionId: string,
    events: EventBus,
    traceId: string | undefined,
  ) => () => void;
  /** Background work of the current project that a switch would strand. */
  runningWork?: (() => string | null) | undefined;
}

/** Subagents and autonomy engines that still run; null when there are none. */
export function runningProjectWork(source: {
  director: { status(): { subagents: ReadonlyArray<{ status: string }> } } | null | undefined;
  getEternalEngine: (() => { currentState: string } | null) | undefined;
  getParallelEngine: (() => { currentState: string } | null) | undefined;
}): string | null {
  const running =
    source.director?.status().subagents.filter((agent) => agent.status === 'running').length ?? 0;
  const parts: string[] = [];
  if (running > 0) parts.push(`${running} subagent(s)`);
  if (source.getEternalEngine?.()?.currentState === 'running') parts.push('the eternal engine');
  if (source.getParallelEngine?.()?.currentState === 'running') parts.push('the parallel engine');
  return parts.length > 0 ? parts.join(', ') : null;
}

/**
 * Why `sessionId` cannot be resumed in `projectRoot`, usually because another
 * process has it open. Asked before leaving: the new process would only find
 * out after this session is closed. The claim is given back for it to take.
 */
async function resumeRefusal(
  globalRoot: string,
  projectRoot: string,
  sessionId: string,
): Promise<string | null> {
  try {
    const { getSessionRegistry } = await import('@wrongstack/core/storage');
    const { projectSlug } = resolveWstackPaths({ projectRoot, globalRoot });
    const claim = await getSessionRegistry(globalRoot).reserveResume({
      sessionId,
      projectSlug,
      projectRoot,
    });
    await claim.cancel();
    return null;
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
}

/** The terminal goes to a new process; the caller has to end this one. */
export interface ProjectSwitchRestart {
  restart: true;
}

type LeaveContext = Pick<ProjectSwitchContext, 'runningWork'> & {
  context: Pick<Context, 'activeRunSessionId'> & { session: Pick<Context['session'], 'id'> };
  state: Pick<TuiRuntimeState, 'projectRoot'> & {
    wpaths: Pick<TuiRuntimeState['wpaths'], 'globalRoot'>;
  };
};

function workRefusal(ctx: LeaveContext): string | null {
  if (ctx.context.activeRunSessionId) return AGENT_BUSY;
  const work = ctx.runningWork?.();
  return work ? `Cannot switch: still running for this project: ${work}. Stop it first.` : null;
}

/**
 * Leave for another project. Returns the reason when that has to wait, or the
 * order to exit: `runProjectSuccessor` opens the project after the cleanup,
 * resuming `sessionId` when one is given.
 */
export async function leaveForProject(
  ctx: LeaveContext,
  targetRoot: string,
  displayName: string,
  sessionId?: string | undefined,
): Promise<string | ProjectSwitchRestart> {
  if (isLaunchedByAgora()) return AGORA_OWNS_TERMINAL;
  const stat = await fs.stat(targetRoot).catch(() => null);
  if (!stat?.isDirectory()) return `Cannot switch: not a directory: ${targetRoot}`;
  if (sessionId) {
    const busy = workRefusal(ctx);
    if (busy) return busy;
    const refusal = await resumeRefusal(ctx.state.wpaths.globalRoot, targetRoot, sessionId);
    if (refusal) return refusal;
  }
  // A run or background work can start while the resume claim is checked and released.
  const busy = workRefusal(ctx);
  if (busy) return busy;
  scheduleProjectSuccessor({
    root: targetRoot,
    name: displayName || path.basename(targetRoot),
    ...(sessionId ? { sessionId } : {}),
    from: { root: ctx.state.projectRoot, sessionId: ctx.context.session.id },
  });
  return { restart: true };
}

/**
 * Re-root the live TUI process to a new project directory.
 *
 * Returns `null` on success, or an error message string on failure.
 * Mutates `state.*` (projectRoot, wpaths, activeSessionStore,
 * detachActiveTodosCheckpoint).
 */
export async function switchProjectInPlace(
  ctx: ProjectSwitchContext,
  targetRoot: string,
  displayName: string,
): Promise<string | null> {
  const {
    state,
    context,
    events,
    agent,
    config,
    tokenCounter,
    modeId,
    modeStore,
    memoryStore,
    skillLoader,
    attachTodosCheckpoint,
  } = ctx;

  const resolved = path.resolve(targetRoot);
  const leaving = path.resolve(state.projectRoot) !== resolved;
  if (leaving && isLaunchedByAgora()) return AGORA_OWNS_TERMINAL;
  const stat = await fs.stat(resolved).catch(() => null);
  if (!stat?.isDirectory()) return `Cannot switch: not a directory: ${resolved}`;

  // The tools of a live run read root, session and permissions from this
  // context, so moving it mid-run would let them act on the new project.
  if (context.activeRunSessionId) return AGENT_BUSY;
  if (leaving) {
    const work = ctx.runningWork?.();
    if (work) return `Cannot switch: still running for this project: ${work}. Stop it first.`;
  }

  const oldWriter = context.session;
  const oldSessionStore = state.activeSessionStore;
  const oldUsage = tokenCounter.total();
  const oldProjectRoot = state.projectRoot;
  const nextWpaths = resolveWstackPaths({
    projectRoot: resolved,
    globalRoot: state.wpaths.globalRoot,
  });
  let applyPermissions: () => void;
  try {
    applyPermissions = prepareProjectPermissionSwitch(
      agent.container.resolve(TOKENS.PermissionPolicy),
      { projectRoot: resolved, trustFile: nextWpaths.projectTrust },
    );
  } catch (err) {
    return `Cannot switch: ${err instanceof Error ? err.message : String(err)}`;
  }
  await fs.mkdir(nextWpaths.projectSessions, { recursive: true });
  const nextSessionStore = new DefaultSessionStore({
    dir: nextWpaths.projectSessions,
    projectRoot: resolved,
    events,
  });
  const nextWriter = await nextSessionStore.create({
    id: '',
    title: '',
    model: context.model,
    provider: (context.provider as { id?: string }).id ?? config.provider,
  });
  const previousCwd = process.cwd();
  try {
    process.chdir(resolved);
    process.chdir(previousCwd);
  } catch (err) {
    await nextWriter.close().catch(() => undefined);
    await nextSessionStore.delete(nextWriter.id).catch(() => undefined);
    await nextSessionStore.dispose?.();
    return `Cannot switch: ${err instanceof Error ? err.message : String(err)}`;
  }
  if (!state.activateSessionIdentity) {
    await nextWriter.close().catch(() => undefined);
    await nextSessionStore.delete(nextWriter.id).catch(() => undefined);
    await nextSessionStore.dispose?.();
    return 'Cannot switch: session ownership registry is unavailable.';
  }
  let targetClaim: import('@wrongstack/core/storage').SessionResumeClaim | undefined;
  let targetActivated = false;
  try {
    const { getSessionRegistry } = await import('@wrongstack/core/storage');
    const registry = getSessionRegistry(state.wpaths.globalRoot);
    targetClaim = await registry.reserveResume({
      sessionId: nextWriter.id,
      projectSlug: nextWpaths.projectSlug,
      projectRoot: resolved,
    });
    const target = {
      projectSlug: nextWpaths.projectSlug,
      projectRoot: resolved,
      projectName: displayName || path.basename(resolved),
      workingDir: resolved,
    };
    await targetClaim.activate({
      sessionId: nextWriter.id,
      ...target,
      clientType: 'tui',
      pid: process.pid,
      startedAt: new Date().toISOString(),
    });
    targetActivated = true;
    await state.activateSessionIdentity(nextWriter.id, target);
    if (context.activeRunSessionId) throw new Error('the agent started working; try again.');
    await activateProjectStateGuard(resolved);
  } catch (err) {
    if (!targetActivated) await targetClaim?.cancel().catch(() => undefined);
    else if (oldWriter) {
      await state
        .activateSessionIdentity(oldWriter.id, {
          projectSlug: state.wpaths.projectSlug,
          projectRoot: oldProjectRoot,
          projectName: path.basename(oldProjectRoot),
          workingDir: context.workingDir,
        })
        .catch(() => undefined);
    }
    await nextWriter.close().catch(() => undefined);
    await nextSessionStore.delete(nextWriter.id).catch(() => undefined);
    await nextSessionStore.dispose?.();
    return `Cannot switch: ${err instanceof Error ? err.message : String(err)}`;
  }

  await Promise.resolve(state.detachActiveTodosCheckpoint?.()).catch(() => undefined);
  process.chdir(resolved);
  applyPermissions();
  delete context.meta['directoryRules'];
  state.projectRoot = resolved;
  state.wpaths = nextWpaths;
  state.activeSessionStore = nextSessionStore;

  context.cwd = resolved;
  context.projectRoot = resolved;
  context.workingDir = resolved;
  context.session = nextWriter;
  // Same repoint `/resume` does: provider `getSessionId`, the replay binding
  // and HQ command addressing all read `sessionRef`, and without it they kept
  // naming the session this process just closed.
  if (state.sessionRef) state.sessionRef.current = nextWriter;
  context.state.replaceMessages([]);
  resetSessionSubagentPolicy(context);
  restoreSessionPermissionOverrides(context.meta, {});
  clearLeaderEffortOverride(context.meta);
  restoreRequiredSkillsFromEvents(context, []);
  context.state.replaceTodos([]);
  context.clearFileTracking();
  context.clearMemoryEvidence?.();
  context.tokenCounter.reset();
  context.meta['packageTrackerOpts'] = { storageDir: nextWpaths.projectDir, projectRoot: resolved };
  context.state.setMeta(
    'plan.path',
    sessionScopedPath(nextWpaths.projectSessions, nextWriter.id, '.plan.json'),
  );
  context.state.setMeta(
    'task.path',
    sessionScopedPath(nextWpaths.projectSessions, nextWriter.id, '.tasks.json'),
  );
  try {
    state.detachActiveTodosCheckpoint = attachTodosCheckpoint(
      context.state,
      sessionScopedPath(nextWpaths.projectSessions, nextWriter.id, '.todos.json'),
      nextWriter.id,
      events,
      context.traceId,
    );
  } catch {
    state.detachActiveTodosCheckpoint = undefined;
  }
  setQueuedMessagesSnapshot(context, []);

  try {
    const switchMode =
      modeId && modeId !== 'default' && modeStore ? await modeStore.getMode(modeId) : undefined;
    const switchBuilder = new DefaultSystemPromptBuilder({
      memoryStore: memoryStore ?? undefined,
      // Single injection channel: SAGE turn middleware, not a static section.
      injectMemory: false,
      skillLoader,
      skillMode: config.skills?.mode,
      skillEagerMaxChars: config.skills?.eagerMaxChars,
      modeStore,
      modeId: modeId ?? 'default',
      modePrompt: switchMode?.prompt ?? '',
      tokenSavingMode: config.features?.tokenSavingMode,
      modelCapabilities: {
        maxContextTokens: context.provider?.capabilities?.maxContext,
        supportsTools: !!context.provider?.capabilities?.tools,
        supportsVision: !!context.provider?.capabilities?.vision,
        supportsReasoning: !!context.provider?.capabilities?.reasoning,
      },
      instructionPaths: {
        globalDir: nextWpaths.globalInstructions,
        projectDir: nextWpaths.inProjectInstructions,
        systemVariant: config.systemPrompt?.variant,
      },
      userInstructionsFile: config.systemPrompt?.includeGlobalAgents === false ? false : undefined,
      projectInstructions: config.systemPrompt?.includeProjectAgents !== false,
    });
    context.systemPrompt = await switchBuilder.build({
      cwd: resolved,
      projectRoot: resolved,
      ...(typeof agent.tools?.listForProvider === 'function'
        ? providerToolSurfaceForVariant(
            agent.tools,
            context.meta['systemPromptVariant'] ?? config.systemPrompt?.variant,
            context.meta,
            context.provider,
            nextWriter,
          )
        : { tools: agent.tools?.list?.() ?? [] }),
      catalogTools: typeof agent.tools?.list === 'function' ? agent.tools.list() : [],
      provider: (context.provider as { id?: string }).id,
      model: context.model,
    });
    if (agent.container?.has?.(TOKENS.SystemPromptBuilder)) {
      agent.container.override(TOKENS.SystemPromptBuilder, () => switchBuilder, {
        owner: 'tui-project-switch',
      });
    }
  } catch (err) {
    console.error(
      JSON.stringify({
        level: 'warn',
        event: 'execution.project_switch_prompt_rebuild_failed',
        message: err instanceof Error ? err.message : String(err),
        timestamp: new Date().toISOString(),
      }),
    );
  }

  try {
    await oldWriter.append({ type: 'session_end', ts: new Date().toISOString(), usage: oldUsage });
    await oldWriter.close();
  } catch (err) {
    console.error(
      JSON.stringify({
        level: 'warn',
        event: 'execution.project_switch_old_session_close_failed',
        message: err instanceof Error ? err.message : String(err),
        timestamp: new Date().toISOString(),
      }),
    );
  }
  await oldSessionStore?.dispose?.().catch(() => undefined);
  events.emitCustom('project.switched', {
    from: oldProjectRoot,
    to: resolved,
    name: displayName,
    sessionId: nextWriter.id,
  });
  events.emit('session.started', { id: nextWriter.id, sessionId: nextWriter.id });
  return null;
}
