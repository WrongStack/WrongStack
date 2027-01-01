// SddInterviewDriver — a headless, REPL-free wrapper around AISpecBuilder that
// drives the interactive Spec-Driven-Development interview (questioning → spec
// → implementation plan → task graph) from any surface (WebUI, CLI, tests).
//
// The CLI `/sdd` slash command historically owned this loop via module-singleton
// state (`sddState`) plus thin detection helpers in `packages/cli` — which the
// WebUI cannot import (layer rule: webui ⇏ cli). This driver lifts the *pure*
// logic into core so every surface shares one implementation: feed it the
// agent's text output, it detects the spec / plan / task JSON, advances the
// AISpecBuilder phases, and persists the resulting TaskGraph to disk so the run
// machinery (SddParallelRun) can pick it up.
//
// The driver never runs the agent itself — the caller runs `agent.run(prompt)`
// and feeds the output back via `ingestAgentOutput`. That keeps core free of any
// agent-loop / provider coupling.

import type { Specification, TaskGraph } from '@wrongstack/contracts/types';
import { TaskTracker } from '@wrongstack/core/tasking';
import { buildBoardTasks, type SddBoardColumn, type SddBoardTask } from './board-types.js';
import { AISpecBuilder, type AISpecPhase, type AISpecSessionPersistence } from './spec-builder.js';
import { buildRevisionPrompt } from './spec-builder-prompts.js';
import type { SpecStore } from './spec-store.js';
import { TaskGenerator } from './task-generator.js';
import type { TaskGraphStore } from './task-graph-store.js';
import { applyTaskProposal, parseTaskProposal } from './task-proposal.js';
import { verificationFromAcceptanceEnabled } from './verification-source.js';

export interface SddInterviewDriverOptions {
  /** Disk-backed spec store (`wpaths.projectSpecs`). */
  specStore: SpecStore;
  /** Disk-backed task-graph store (`wpaths.projectTaskGraphs`). */
  graphStore: TaskGraphStore;
  /** Persist the interview session here so a reconnect can resume it. */
  sessionPath?: string | undefined;
  /** Durable interview session owner. Takes precedence over `sessionPath`. */
  sessionPersistence?: AISpecSessionPersistence | undefined;
  /** Project context string injected into the questioning prompt. */
  projectContext?: string | undefined;
  minQuestions?: number | undefined;
  maxQuestions?: number | undefined;
}

/** A serialisable view of the interview, streamed to observing surfaces. */
export interface SddInterviewSnapshot {
  sessionId: string;
  phase: AISpecPhase;
  title: string;
  /** The operator's original goal prompt (verbatim). `title` is a short heading. */
  goal: string;
  questionCount: number;
  minQuestions: number;
  maxQuestions: number;
  answers: Array<{ question: string; answer: string }>;
  /** Last agent utterance (open question / plan prose) — used for resume UI. */
  lastAgentText?: string | undefined;
  /** Most recent run id started from this interview, if any. */
  lastRunId?: string | undefined;
  /** True when this snapshot was rehydrated from disk (not a fresh start). */
  resumed?: boolean | undefined;
  spec?:
    | {
        id: string;
        title: string;
        overview: string;
        requirements: Array<{ priority: string; description: string }>;
      }
    | undefined;
  graphId?: string | undefined;
  taskCount: number;
  /**
   * Topologically-laid-out task graph (once decomposed) — lets the wizard
   * render the same animated DAG as the live board ("decomposition reveal").
   */
  board?: { tasks: SddBoardTask[]; columns: SddBoardColumn[] } | undefined;
  /** The current AI prompt for this phase (what to send the agent next). */
  prompt: string;
}

/** What `ingestAgentOutput` detected and acted on. */
export interface SddIngestResult {
  specDetected: boolean;
  implementationDetected: boolean;
  tasksDetected: boolean;
  graphId?: string | undefined;
}

export class SddInterviewDriver {
  readonly builder: AISpecBuilder;
  private readonly o: SddInterviewDriverOptions;
  private readonly minQuestions: number;
  private readonly maxQuestions: number;
  private tracker: TaskTracker | null = null;
  private graph: TaskGraph | null = null;
  /** Set when {@link loadExisting} successfully rehydrated a durable session. */
  private resumedFromDisk = false;

  constructor(opts: SddInterviewDriverOptions) {
    this.o = opts;
    this.minQuestions = opts.minQuestions ?? 2;
    this.maxQuestions = opts.maxQuestions ?? 10;
    this.builder = new AISpecBuilder({
      store: opts.specStore,
      sessionPath: opts.sessionPath,
      sessionPersistence: opts.sessionPersistence,
      projectContext: opts.projectContext,
      minQuestions: this.minQuestions,
      maxQuestions: this.maxQuestions,
    });
  }

  /** Begin a fresh interview. Returns the first AI prompt (a question kickoff). */
  start(title: string, intent?: string, projectContext?: string): string {
    this.builder.resetForNewInterview();
    this.builder.startSession(title, intent, projectContext);
    this.tracker = null;
    this.graph = null;
    this.resumedFromDisk = false;
    return this.builder.getAIPrompt();
  }

  /**
   * Resume a previously-persisted interview. Re-hydrates the task
   * graph too when one was already produced. Returns true if a session loaded.
   */
  async loadExisting(): Promise<boolean> {
    const loaded = await this.builder.loadSession();
    if (!loaded) return false;
    const graphId = this.builder.getTaskGraphId();
    if (graphId) {
      const graph = await this.o.graphStore.load(graphId);
      if (graph) {
        this.graph = graph;
        const tracker = new TaskTracker({ store: this.o.graphStore });
        tracker.setGraph(graph);
        this.tracker = tracker;
      }
    }
    this.resumedFromDisk = true;
    return true;
  }

  /** Drop the durable session (if any) and clear in-memory interview state. */
  async discard(): Promise<void> {
    await this.builder.deleteSession();
    this.builder.resetForNewInterview();
    this.tracker = null;
    this.graph = null;
    this.resumedFromDisk = false;
  }

  setLastAgentText(text: string): Promise<void> {
    return this.builder.setLastAgentText(text);
  }

  getLastAgentText(): string | undefined {
    return this.builder.getLastAgentText();
  }

  setLastRunId(runId: string): Promise<void> {
    return this.builder.setLastRunId(runId);
  }

  getLastRunId(): string | undefined {
    return this.builder.getLastRunId();
  }

  wasResumed(): boolean {
    return this.resumedFromDisk;
  }

  phase(): AISpecPhase {
    return this.builder.getPhase();
  }

  currentPrompt(): string {
    return this.builder.getAIPrompt();
  }

  /** The prompt that applies a change the user asked for while reviewing. */
  revisionPrompt(request: string): string {
    const session = this.builder.getSession();
    const reviewing =
      session.phase === 'spec_review' ||
      session.phase === 'implementation' ||
      session.phase === 'task_review';
    if (!reviewing || !session.spec || !request.trim()) return this.currentPrompt();
    const nodes = this.tracker?.getAllNodes() ?? [];
    const ref = new Map(nodes.map((node, i) => [node.id, `t${i + 1}`]));
    return buildRevisionPrompt(
      session,
      request.trim(),
      nodes.map((node) => ({
        id: ref.get(node.id)!,
        title: node.title,
        description: node.description,
        type: node.type,
        priority: node.priority,
        status: node.status,
        dependsOn: this.tracker!.getBlockers(node.id).flatMap((id) => ref.get(id) ?? []),
        specRequirementId: node.specRequirementId,
      })),
    );
  }

  getTracker(): TaskTracker | null {
    return this.tracker;
  }

  getGraph(): TaskGraph | null {
    return this.graph;
  }

  /** Record a Q/A pair (the agent asked `question`, the user replied `answer`). */
  submitAnswer(question: string, answer: string): void {
    this.builder.addAnswer(question, answer);
  }

  /**
   * Feed the agent's text output back into the interview. Detects, in order:
   *  1. a Specification JSON  → setSpec (phase → spec_review) + persist to SpecStore
   *  2. an implementation plan (implementation phase) → setImplementation
   *  3. a task JSON array      → build + persist a TaskGraph
   * Each step is independent and best-effort; a malformed payload is ignored
   * rather than thrown, so a chatty agent turn never breaks the interview.
   */
  async ingestAgentOutput(text: string): Promise<SddIngestResult> {
    const result: SddIngestResult = {
      specDetected: false,
      implementationDetected: false,
      tasksDetected: false,
    };

    // 1. Spec JSON → spec_review (accept fresh spec or updated spec on revision).
    const currentSpec = this.builder.getSession().spec;
    const spec = this.builder.tryParseSpecFromOutput(text);
    if (spec) {
      const isNewOrUpdated =
        !currentSpec ||
        currentSpec.title !== spec.title ||
        currentSpec.overview !== spec.overview ||
        JSON.stringify(currentSpec.requirements) !== JSON.stringify(spec.requirements) ||
        JSON.stringify(currentSpec.sections) !== JSON.stringify(spec.sections);
      if (isNewOrUpdated) {
        this.graph = null;
        this.tracker = null;
        this.builder.setSpec(spec);
        // The session's copy: it also holds what the person asked for.
        await this.persistSpec(this.builder.getSession().spec ?? spec);
        result.specDetected = true;
      }
    }

    // 2. Implementation plan (meaningful in implementation or when revising in task_review).
    const phase = this.builder.getPhase();
    if (phase === 'implementation' || phase === 'task_review') {
      if (this.trySaveImplementationPlan(text)) result.implementationDetected = true;
    }

    // 3. Task JSON array → TaskGraph (requires a spec to anchor the graph).
    const session = this.builder.getSession();
    if (session.spec) {
      const built = await this.tryBuildTasksFromOutput(text);
      if (built) {
        result.tasksDetected = true;
        result.graphId = built;
      }
    }

    return result;
  }

  /**
   * Advance to the next phase (mirrors `/sdd approve`). When moving into the
   * executing phase, guarantees a task graph exists — deterministically
   * generating one from the approved spec if the agent never emitted a valid
   * task array. Returns the new phase and its AI prompt.
   */
  async approve(): Promise<{ phase: AISpecPhase; prompt: string }> {
    const phase = this.builder.approve();
    if (phase === 'executing') {
      await this.ensureTaskGraph();
    }
    return { phase, prompt: this.builder.getAIPrompt() };
  }

  /**
   * Rewind the interview to an earlier phase (e.g. reject plan, back to spec review,
   * or back to questioning).
   */
  async rewind(targetPhase?: AISpecPhase): Promise<{ phase: AISpecPhase; prompt: string }> {
    const cur = this.builder.getPhase();
    const target: AISpecPhase =
      targetPhase ??
      (cur === 'task_review'
        ? 'implementation'
        : cur === 'implementation'
          ? 'spec_review'
          : cur === 'spec_review'
            ? 'questioning'
            : cur === 'executing'
              ? 'task_review'
              : 'questioning');
    const phase = this.builder.rewindTo(target);
    // Key off the phase actually reached: a refused target leaves the session
    // (and its task graph) where it was.
    if (
      phase !== cur &&
      (phase === 'questioning' || phase === 'spec_review' || phase === 'implementation')
    ) {
      this.tracker = null;
      this.graph = null;
    }
    await this.builder.saveSession();
    return { phase, prompt: this.builder.getAIPrompt() };
  }

  /**
   * Ensure a TaskGraph exists for the approved spec. If the agent already
   * produced one (via `ingestAgentOutput`), returns it; otherwise builds a
   * deterministic graph from the spec's requirements via TaskGenerator. This is
   * the robustness backstop: a run can always start, even if the model never
   * emitted a parseable task array.
   */
  async ensureTaskGraph(): Promise<TaskGraph | null> {
    const spec = this.builder.getSession().spec;
    if (!spec) return null;

    if (this.graph && this.tracker) {
      const generator = new TaskGenerator({
        taskTracker: this.tracker,
        verificationFromAcceptance: verificationFromAcceptanceEnabled(),
      });
      generator.ensureRequirementCoverage(spec, this.graph);
      await this.persistGraph(this.graph);
      return this.graph;
    }

    const tracker = new TaskTracker({ store: this.o.graphStore });
    const generator = new TaskGenerator({
      taskTracker: tracker,
      verificationFromAcceptance: verificationFromAcceptanceEnabled(),
    });
    const graph = await generator.generateFromSpec(spec);
    this.tracker = tracker;
    this.graph = graph;
    await this.persistGraph(graph);
    await this.builder.setTaskGraphId(graph.id);
    // Flush the session synchronously so a reconnect (loadExisting) sees the
    // graphId — setTaskGraphId's own save is awaited; this is a defensive
    // double-flush that also keeps resume behaviour robust across edge cases.
    await this.builder.saveSession();
    return graph;
  }

  snapshot(): SddInterviewSnapshot {
    const s = this.builder.getSession();
    const spec = s.spec;
    return {
      sessionId: s.id,
      phase: s.phase,
      title: s.title,
      goal: s.userIntent || s.title,
      questionCount: s.questionCount,
      minQuestions: this.minQuestions,
      maxQuestions: this.maxQuestions,
      answers: s.answers.map((a) => ({ question: a.question, answer: a.answer })),
      lastAgentText: s.lastAgentText,
      lastRunId: s.lastRunId,
      resumed: this.resumedFromDisk || undefined,
      spec: spec
        ? {
            id: spec.id,
            title: spec.title,
            overview: spec.overview,
            requirements: spec.requirements.map((r) => ({
              priority: r.priority,
              description: r.description,
            })),
          }
        : undefined,
      graphId: s.taskGraphId,
      taskCount: this.graph ? this.graph.nodes.size : 0,
      board: this.graph ? buildBoardTasks(this.graph) : undefined,
      prompt: this.builder.getAIPrompt(),
    };
  }

  // ── internals ────────────────────────────────────────────────────────────

  private async persistSpec(spec: Specification): Promise<void> {
    try {
      await this.o.specStore.save(spec);
    } catch {
      // best-effort — the in-memory session still has the spec
    }
  }

  private async persistGraph(graph: TaskGraph): Promise<void> {
    try {
      await this.o.graphStore.save(graph);
    } catch {
      // best-effort — the in-memory tracker still drives the run
    }
  }

  /**
   * Port of the CLI `trySaveImplementationPlan` operating on this driver's
   * builder. Captures the prose plan that precedes the task JSON block.
   */
  private trySaveImplementationPlan(text: string): boolean {
    const current = this.builder.getSession().implementation ?? '';
    const jsonStart = text.match(/```json\s*\[/);
    if (jsonStart?.index && jsonStart.index > 0) {
      const plan = text.substring(0, jsonStart.index).trim();
      if (plan.length > 50 && plan !== current && !isExplanatoryText(plan)) {
        this.builder.setImplementation(plan);
        return true;
      }
    }
    if (
      text.length > 100 &&
      !text.includes('```json') &&
      text.trim() !== current &&
      !isExplanatoryText(text)
    ) {
      this.builder.setImplementation(text.trim());
      return true;
    }
    return false;
  }

  private async tryBuildTasksFromOutput(text: string): Promise<string | undefined> {
    const { spec, phase } = this.builder.getSession();
    if (!spec || phase === 'executing' || phase === 'done') return undefined;
    const tasks = parseTaskProposal(text);
    if (!tasks.length) return undefined;
    if (!this.tracker || !this.graph) {
      const tracker = new TaskTracker({ store: this.o.graphStore });
      this.graph = await tracker.createGraph(spec.id, spec.title);
      this.tracker = tracker;
    }
    const graph = this.graph;
    applyTaskProposal(spec, this.tracker, graph, tasks);
    await this.persistGraph(graph);
    await this.builder.setTaskGraphId(graph.id);
    return graph.id;
  }
}

/**
 * True when the text reads like conversational filler rather than a structured
 * implementation plan. Ported verbatim from the CLI detection so behaviour is
 * identical across surfaces.
 */
export function isExplanatoryText(text: string): boolean {
  const lower = text.toLowerCase();
  return (
    lower.startsWith("i'") ||
    lower.startsWith('i will') ||
    lower.startsWith('let me') ||
    lower.startsWith("here's my") ||
    lower.startsWith('here is my') ||
    lower.startsWith("i'm going to") ||
    lower.startsWith('first, let me') ||
    lower.startsWith('sure') ||
    lower.startsWith('of course') ||
    lower.startsWith('okay') ||
    lower.startsWith('ok,') ||
    lower.startsWith('sounds good') ||
    lower.startsWith('no problem') ||
    (text.split('\n').length < 3 && !text.includes('.'))
  );
}
