'use client';

import type { LoomLibraryEntry, LoomRunSummary } from '@wrongstack/webui-protocol';
import { ArrowLeft, ChevronRight, Pause, Play, RotateCcw, Square, Workflow } from 'lucide-react';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import {
  EMPTY_LOOM_VIEW,
  initialInputText,
  inputValue,
  isActive,
  LOOM_FRAMES,
  type LoomViewState,
  reduceLoomFrame,
  startablePipelines,
} from '../lib/loom-view';
import type { SessionController } from '../lib/use-session';
import { Modal } from './dialogs';
import './loom-pipelines.css';

type Mode = { kind: 'home' } | { kind: 'pipeline'; ref: string } | { kind: 'run'; runId: string };

/**
 * Loom in VibeUI: start a pipeline from the library, follow its runs step by
 * step and answer its approvals. Every action is the same `loom.*` frame the
 * WebUI sends, so the server runs it as a pinned `wstack loom` child. Building
 * and editing pipelines stays in the WebUI and the desktop app.
 */
export function LoomPipelines({
  controller,
  onClose,
}: {
  controller: Pick<SessionController, 'send' | 'subscribe' | 'connection'>;
  onClose: () => void;
}) {
  const { send, subscribe, connection } = controller;
  const [view, setView] = useState<LoomViewState>(EMPTY_LOOM_VIEW);
  const [mode, setMode] = useState<Mode>({ kind: 'home' });
  const startedFrom = useRef<string | null>(null);
  const online = connection === 'open';

  useEffect(
    () =>
      subscribe((frame) => {
        if (LOOM_FRAMES.has(frame.type)) setView((v) => reduceLoomFrame(v, frame));
      }),
    [subscribe],
  );
  useEffect(() => {
    if (online) send('loom.state.get', {});
  }, [online, send]);

  // A started run opens as soon as the server names it.
  useEffect(() => {
    const action = view.lastAction;
    if (action?.action !== 'start' || !startedFrom.current) return;
    startedFrom.current = null;
    if (action.ok && action.runId) openRun(action.runId);
  }, [view.lastAction]);

  const openPipeline = (ref: string) => {
    setView((v) => ({ ...v, error: '', lastAction: null }));
    setMode({ kind: 'pipeline', ref });
    send('loom.pipeline.get', { ref });
  };
  const openRun = (runId: string) => {
    setView((v) => ({ ...v, error: '' }));
    setMode({ kind: 'run', runId });
  };
  // The open run's journal is asked for once the state lists it (a run just
  // started is named before its process has written it, and asking earlier
  // answers "No run"), and again whenever its status or liveness moves, so
  // lines written while nobody watched are not missing.
  const openRunId = mode.kind === 'run' ? mode.runId : '';
  const summary = view.state?.runs.find((r) => r.runId === openRunId);
  const listed = summary !== undefined;
  const runStatus = summary?.status;
  const runLive = summary?.live;
  // Status and liveness are listed as reload triggers.
  useEffect(() => {
    if (online && openRunId && listed) send('loom.run.get', { runId: openRunId });
  }, [online, openRunId, listed, runStatus, runLive, send]);
  const act = (type: string, payload: Record<string, unknown>) => {
    setView((v) => ({ ...v, error: '', lastAction: null }));
    send(type, payload);
  };

  const state = view.state;
  return (
    <Modal
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title="Pipelines"
      icon={<Workflow size={20} />}
      description="Run Loom pipelines, follow them step by step and answer their approvals."
      wide
    >
      <div className="loom-shell" data-testid="loom-pipelines">
        {mode.kind !== 'home' && (
          <button type="button" className="loom-back" onClick={() => setMode({ kind: 'home' })}>
            <ArrowLeft size={14} /> All pipelines
          </button>
        )}
        {view.error && (
          <p role="alert" className="form-error">
            {view.error}
          </p>
        )}
        {view.lastAction && !view.lastAction.ok && (
          <p role="alert" className="form-error">
            {view.lastAction.message}
          </p>
        )}
        {!online && <p role="status">Reconnect to see and run pipelines.</p>}
        {online && !state && <p role="status">Loading pipelines…</p>}
        {state && !state.available && (
          <p role="status" className="panel-hint">
            Loom is not available here: {state.unavailableReason ?? 'no usable wstack CLI'}.
          </p>
        )}
        {state?.available && mode.kind === 'home' && (
          <Home view={view} onPipeline={openPipeline} onRun={openRun} onAct={act} />
        )}
        {state?.available && mode.kind === 'pipeline' && (
          <PipelineStart
            view={view}
            refText={mode.ref}
            online={online}
            onStart={(payload) => {
              startedFrom.current = mode.ref;
              act('loom.run.start', payload);
            }}
          />
        )}
        {state?.available && mode.kind === 'run' && (
          <RunDetail view={view} runId={mode.runId} online={online} onAct={act} onRun={openRun} />
        )}
      </div>
    </Modal>
  );
}

function Home({
  view,
  onPipeline,
  onRun,
  onAct,
}: {
  view: LoomViewState;
  onPipeline: (ref: string) => void;
  onRun: (runId: string) => void;
  onAct: (type: string, payload: Record<string, unknown>) => void;
}) {
  const state = view.state;
  const runs = (state?.runs ?? []).filter((run) => !run.parentRunId).slice(0, 12);
  const pipelines = startablePipelines(state);
  return (
    <>
      {(state?.approvals.length ?? 0) > 0 && (
        <section className="loom-section" aria-label="Waiting for you">
          <h2>Waiting for you</h2>
          {state?.approvals.map((approval) => (
            <div className="loom-approval" key={`${approval.runId}-${approval.node}`}>
              <div>
                <strong>{approval.pipelineId}</strong>
                <p>{approval.message}</p>
              </div>
              <div className="loom-choices">
                {approval.options.map((choice) => (
                  <button
                    type="button"
                    className="secondary-button"
                    key={choice}
                    onClick={() =>
                      onAct('loom.run.approve', {
                        runId: approval.runId,
                        choice,
                        approvalSeq: approval.seq,
                      })
                    }
                  >
                    {choice}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </section>
      )}
      <section className="loom-section" aria-label="Recent runs">
        <h2>Recent runs</h2>
        {!runs.length && <p className="panel-hint">No runs yet. Start a pipeline below.</p>}
        {runs.map((run) => (
          <RunRow key={run.runId} run={run} onOpen={() => onRun(run.runId)} />
        ))}
      </section>
      <section className="loom-section" aria-label="Start a pipeline">
        <h2>Start a pipeline</h2>
        <div className="loom-library">
          {pipelines.map((entry) => (
            <PipelineCard key={entry.ref} entry={entry} onOpen={() => onPipeline(entry.ref)} />
          ))}
        </div>
        <p className="fine-print">
          Build and edit pipelines in the WebUI (Tools → Loom) or with <code>wstack loom</code>.
        </p>
      </section>
    </>
  );
}

function RunRow({ run, onOpen }: { run: LoomRunSummary; onOpen: () => void }) {
  return (
    <button type="button" className="loom-run-row" onClick={onOpen}>
      <span className={`loom-status loom-status-${run.status}`}>{run.status}</span>
      <span className="loom-run-name">{run.pipelineId}</span>
      <small>{new Date(run.updatedAt).toLocaleString()}</small>
      <ChevronRight size={13} />
    </button>
  );
}

function PipelineCard({ entry, onOpen }: { entry: LoomLibraryEntry; onOpen: () => void }) {
  return (
    <button type="button" className="loom-card" onClick={onOpen}>
      <span className="loom-card-title">
        {entry.title ?? entry.id}
        <small>{entry.tier}</small>
      </span>
      {entry.description && <span className="loom-card-detail">{entry.description}</span>}
    </button>
  );
}

function PipelineStart({
  view,
  refText,
  online,
  onStart,
}: {
  view: LoomViewState;
  refText: string;
  online: boolean;
  onStart: (payload: Record<string, unknown>) => void;
}) {
  const pipeline = view.pipelines[refText];
  const entry = view.state?.library.find((e) => e.ref === refText);
  const [values, setValues] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState('');
  useEffect(() => {
    if (pipeline) {
      setValues(Object.fromEntries(pipeline.inputs.map((i) => [i.name, initialInputText(i)])));
    }
  }, [pipeline]);
  if (!pipeline) return <p role="status">Loading {refText}…</p>;
  const untrusted = entry?.tier === 'project' && entry.trusted === false;
  // The server lists warnings too ("warning path: ..."); only errors stop a run.
  const errors = pipeline.issues.filter((issue) => issue.startsWith('error'));
  const warnings = pipeline.issues.filter((issue) => !issue.startsWith('error'));
  const start = (event: FormEvent) => {
    event.preventDefault();
    const inputs: Record<string, unknown> = {};
    try {
      for (const input of pipeline.inputs) {
        const value = inputValue(input, values[input.name] ?? '');
        if (value !== undefined) inputs[input.name] = value;
      }
    } catch (err) {
      setProblem((err as Error).message);
      return;
    }
    setProblem('');
    onStart({ ref: pipeline.ref, inputs });
  };
  return (
    <form className="loom-start" onSubmit={start}>
      <header>
        <h2>{entry?.title ?? pipeline.ref}</h2>
        {entry?.description && <p>{entry.description}</p>}
      </header>
      {errors.length > 0 && (
        <ul className="form-error" aria-label="Problems that stop it from running">
          {errors.map((issue) => (
            <li key={issue}>{issue}</li>
          ))}
        </ul>
      )}
      {warnings.length > 0 && (
        <ul className="panel-hint loom-warnings" aria-label="Warnings">
          {warnings.map((issue) => (
            <li key={issue}>{issue}</li>
          ))}
        </ul>
      )}
      {pipeline.inputs.map((input) => {
        const long = input.type === 'string' && input.required && input.default === undefined;
        const id = `loom-input-${input.name}`;
        return (
          <label key={input.name} htmlFor={id} className="loom-field">
            <span>
              {input.name}
              {input.required && input.default === undefined ? ' *' : ''}{' '}
              <small>{input.type}</small>
            </span>
            {long ? (
              <textarea
                id={id}
                rows={3}
                value={values[input.name] ?? ''}
                onChange={(e) => setValues((v) => ({ ...v, [input.name]: e.target.value }))}
              />
            ) : (
              <input
                id={id}
                value={values[input.name] ?? ''}
                onChange={(e) => setValues((v) => ({ ...v, [input.name]: e.target.value }))}
              />
            )}
            {input.description && <small className="fine-print">{input.description}</small>}
          </label>
        );
      })}
      {untrusted && (
        <p role="status" className="panel-hint">
          This project pipeline is not trusted yet. Review and trust it in the WebUI, or run{' '}
          <code>wstack loom trust {pipeline.ref}</code>.
        </p>
      )}
      {problem && (
        <p role="alert" className="form-error">
          {problem}
        </p>
      )}
      <button
        type="submit"
        className="primary-button"
        disabled={!online || untrusted || errors.length > 0}
      >
        <Play size={14} /> Start
      </button>
    </form>
  );
}

function RunDetail({
  view,
  runId,
  online,
  onAct,
  onRun,
}: {
  view: LoomViewState;
  runId: string;
  online: boolean;
  onAct: (type: string, payload: Record<string, unknown>) => void;
  onRun: (runId: string) => void;
}) {
  const run = view.runs[runId];
  const [open, setOpen] = useState('');
  if (!run) return <p role="status">Loading run…</p>;
  // The newest summary wins: loom.state broadcasts carry status and liveness.
  const summary = view.state?.runs.find((r) => r.runId === runId) ?? run.summary;
  // The journal view knows waiting from running; only the summary knows a driver died.
  const status =
    isActive(run.view.status) && !isActive(summary.status) ? summary.status : run.view.status;
  const waiting = run.view.waiting;
  const children = (view.state?.runs ?? []).filter((r) => r.parentRunId === runId);
  return (
    <section className="loom-run" aria-label={`Run ${runId}`}>
      <header>
        <h2>{summary.pipelineId}</h2>
        <span className={`loom-status loom-status-${status}`}>{status}</span>
        <small>
          {runId}
          {run.view.costUsd ? ` · $${run.view.costUsd.toFixed(4)}` : ''}
        </small>
      </header>
      <div className="loom-actions">
        {status === 'interrupted' && (
          <button
            type="button"
            className="secondary-button"
            disabled={!online}
            onClick={() => onAct('loom.run.resume', { runId })}
          >
            <Play size={13} /> Resume
          </button>
        )}
        {status === 'running' && summary.live && (
          <button
            type="button"
            className="secondary-button"
            disabled={!online}
            onClick={() => onAct('loom.run.pause', { runId })}
          >
            <Pause size={13} /> Pause
          </button>
        )}
        {(status === 'failure' || status === 'cancelled') && (
          <button
            type="button"
            className="secondary-button"
            disabled={!online}
            onClick={() => onAct('loom.run.retry', { runId })}
          >
            <RotateCcw size={13} /> Retry from the failed step
          </button>
        )}
        {isActive(status) && (
          <button
            type="button"
            className="secondary-button"
            disabled={!online}
            onClick={() => onAct('loom.run.cancel', { runId })}
          >
            <Square size={13} /> Cancel
          </button>
        )}
      </div>
      {run.view.error && <p className="form-error">{run.view.error.message}</p>}
      {waiting && (
        <div className="loom-approval">
          <p>{waiting.message}</p>
          <div className="loom-choices">
            {waiting.options.map((choice) => (
              <button
                type="button"
                className="secondary-button"
                key={choice}
                disabled={!online}
                onClick={() =>
                  onAct('loom.run.approve', { runId, choice, approvalSeq: waiting.seq })
                }
              >
                {choice}
              </button>
            ))}
          </div>
        </div>
      )}
      <ol className="loom-steps">
        {run.order.map((id) => {
          const node = run.view.nodes[id];
          if (!node) return null;
          const expanded = open === id;
          return (
            <li key={id} className={`loom-step loom-step-${node.state}`}>
              <button
                type="button"
                aria-expanded={expanded}
                onClick={() => setOpen(expanded ? '' : id)}
                disabled={node.output === undefined && !node.error}
              >
                <span className="loom-step-dot" aria-hidden="true" />
                <span className="loom-step-name">{id}</span>
                <small>
                  {node.state}
                  {node.attempt > 1 ? ` · attempt ${node.attempt}` : ''}
                  {node.elapsedMs ? ` · ${(node.elapsedMs / 1000).toFixed(1)} s` : ''}
                </small>
              </button>
              {node.error && <p className="loom-step-error">{node.error.message}</p>}
              {expanded && node.output !== undefined && (
                <pre className="loom-step-output">{stepOutput(node.output)}</pre>
              )}
            </li>
          );
        })}
      </ol>
      {children.length > 0 && (
        <section className="loom-section" aria-label="Child runs">
          <h2>Child runs</h2>
          {children.map((child) => (
            <RunRow key={child.runId} run={child} onOpen={() => onRun(child.runId)} />
          ))}
        </section>
      )}
    </section>
  );
}

/** A step's output as text: an agent's reply as-is, anything else as JSON. */
function stepOutput(output: unknown): string {
  const value =
    output && typeof output === 'object' && Object.keys(output).length === 1 && 'text' in output
      ? String((output as { text: unknown }).text)
      : typeof output === 'string'
        ? output
        : JSON.stringify(output, null, 2);
  return value.length > 6000 ? `${value.slice(0, 6000)}\n…` : value;
}
