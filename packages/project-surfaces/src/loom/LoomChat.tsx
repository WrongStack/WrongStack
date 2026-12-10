'use client';

import {
  type LoomPipelineView,
  parseLoomPipeline,
  parseLoomState,
} from '@wrongstack/webui-protocol';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { displayDecimal } from '../lib/i18n';
import { type LoomChatRun, readChatRuns, record, statusLabel } from './loom-chat-wire';

interface Frame {
  type: string;
  payload?: unknown;
}

interface Props {
  scopeKey: string;
  sessionId: string;
  connected: boolean;
  send: (type: string, payload: Record<string, unknown>) => void;
  subscribe: (listener: (frame: Frame) => void) => () => void;
}

const INTERVAL_MS = 5_000;

/** Keep drafts, replies, and controls attached to the originating conversation. */
export function LoomChat(props: Props) {
  return <ConversationLoom key={JSON.stringify([props.scopeKey, props.sessionId])} {...props} />;
}

function ConversationLoom({ sessionId, connected, send, subscribe }: Props) {
  const [runs, setRuns] = useState<LoomChatRun[]>([]);
  const [open, setOpen] = useState(false);
  const [catalog, setCatalog] = useState<ReturnType<typeof parseLoomState>>();
  const [ref, setRef] = useState('');
  const [pipeline, setPipeline] = useState<LoomPipelineView | null>(null);
  const [inputsText, setInputsText] = useState('{}');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const tokens = useRef<
    Partial<Record<'list' | 'start' | 'approve' | 'catalog' | 'pipeline', string>>
  >({});
  const waitingCount = runs.filter((run) => run.approval).length;
  // Announced once per approval request (keyed by run and journal seq), so a
  // repeated push of the same waiting state does not repeat the message.
  const [announcement, setAnnouncement] = useState('');
  const announced = useRef(new Set<string>());
  useEffect(() => {
    for (const run of runs) {
      if (!run.approval) continue;
      const key = `${run.runId}:${run.approval.seq}`;
      if (announced.current.has(key)) continue;
      announced.current.add(key);
      setAnnouncement(`${run.ref} is waiting for approval at ${run.approval.node}.`);
      return;
    }
  }, [runs]);
  const submitted = useRef<{ requestId: string; signature: string } | null>(null);
  const list = () => {
    const token = globalThis.crypto.randomUUID();
    tokens.current.list = token;
    send('loom.chat.list', { sessionId, token });
  };

  useEffect(
    () =>
      subscribe((frame) => {
        const p = record(frame.payload);
        // A pushed state (no token) is addressed by session: accept it only for
        // this conversation. Asked-for replies are matched by their token below.
        if (
          frame.type === 'loom.chat.state' &&
          p &&
          p['token'] === undefined &&
          p['sessionId'] === sessionId
        ) {
          const pushed = readChatRuns(p['runs']);
          if (pushed) setRuns(pushed);
          return;
        }
        if (!p || typeof p['token'] !== 'string') return;
        const kind = Object.entries(tokens.current).find(([, token]) => token === p['token'])?.[0];
        if (
          !kind ||
          (kind !== 'catalog' &&
            kind !== 'pipeline' &&
            p['sessionId'] !== sessionId &&
            frame.type !== 'loom.error')
        )
          return;
        if (frame.type === 'loom.error') {
          if (kind === 'start' || kind === 'approve') {
            delete tokens.current[kind];
            setPending(false);
          }
          if (kind !== 'list' || open)
            setError(typeof p['message'] === 'string' ? p['message'] : 'Loom request failed.');
          return;
        }
        if (frame.type === 'loom.chat.state') {
          const next = readChatRuns(p['runs']);
          if (!next || (kind === 'list' && (tokens.current.start || tokens.current.approve)))
            return;
          setRuns(next);
          if (kind === 'start' || kind === 'approve') {
            delete tokens.current[kind];
            delete tokens.current.list;
            setPending(false);
            setError('');
            if (kind === 'start') {
              submitted.current = null;
              setOpen(false);
            }
          }
        }
        if (kind === 'catalog' && frame.type === 'loom.state') setCatalog(parseLoomState(p));
        if (kind === 'pipeline' && frame.type === 'loom.pipeline')
          setPipeline(parseLoomPipeline(p));
      }),
    [sessionId, subscribe, open],
  );

  useEffect(() => {
    if (!connected) return;
    const refresh = () => {
      if (tokens.current.start || tokens.current.approve) return;
      const token = globalThis.crypto.randomUUID();
      tokens.current.list = token;
      send('loom.chat.list', { sessionId, token });
    };
    refresh();
    const interval = setInterval(refresh, INTERVAL_MS);
    return () => clearInterval(interval);
  }, [connected, send, sessionId]);

  useEffect(() => {
    if (!pending) return;
    const timer = setTimeout(() => {
      delete tokens.current.start;
      delete tokens.current.approve;
      setPending(false);
      setError('No confirmation received. Check the run list before starting a different run.');
    }, 15_000);
    return () => clearTimeout(timer);
  }, [pending]);

  const review = () => {
    setOpen(!open);
    if (open || !connected) return;
    setError('');
    const token = globalThis.crypto.randomUUID();
    tokens.current.catalog = token;
    send('loom.state.get', { token });
  };

  const choose = (next: string) => {
    setRef(next);
    setPipeline(null);
    setInputsText('{}');
    setError('');
    delete tokens.current.pipeline;
    if (!next) return;
    const token = globalThis.crypto.randomUUID();
    tokens.current.pipeline = token;
    send('loom.pipeline.get', { ref: next, token });
  };

  const start = (event: FormEvent) => {
    event.preventDefault();
    if (
      !connected ||
      !pipeline ||
      pipeline.ref !== ref ||
      tokens.current.start ||
      tokens.current.approve
    )
      return;
    let inputs: Record<string, unknown> | undefined;
    try {
      inputs = record(JSON.parse(inputsText));
    } catch {
      /* Report the field error below. */
    }
    if (!inputs) {
      setError('Inputs must be a JSON object.');
      return;
    }
    const missing = pipeline.inputs.find(
      (field) =>
        field.required && field.default === undefined && !Object.hasOwn(inputs, field.name),
    );
    if (missing) {
      setError(`Add the required input: ${missing.name}.`);
      return;
    }
    const signature = JSON.stringify([ref, inputs]);
    const requestId =
      submitted.current?.signature === signature
        ? submitted.current.requestId
        : globalThis.crypto.randomUUID();
    submitted.current = { signature, requestId };
    const token = globalThis.crypto.randomUUID();
    tokens.current.start = token;
    setPending(true);
    setError('');
    send('loom.chat.start', { sessionId, token, requestId, ref, inputs });
  };

  const approve = (run: LoomChatRun, choice: string) => {
    if (!connected || !run.approval || tokens.current.start || tokens.current.approve) return;
    const token = globalThis.crypto.randomUUID();
    tokens.current.approve = token;
    setPending(true);
    setError('');
    send('loom.chat.approve', {
      sessionId,
      token,
      runId: run.runId,
      approvalSeq: run.approval.seq,
      choice,
    });
  };

  return (
    <section
      aria-label="Loom in this conversation"
      className="space-y-2 px-2 py-1 text-sm"
      data-testid="loom-chat"
    >
      <button type="button" aria-expanded={open} onClick={review} disabled={!connected}>
        Run Loom pipeline
        {waitingCount > 0 ? <span className="ml-1">· {waitingCount} awaiting approval</span> : null}
      </button>
      {/* A run parking on an approval is announced, not only drawn in the list. */}
      <p aria-live="polite" className="sr-only" data-testid="loom-chat-announcement">
        {announcement}
      </p>
      {runs.length > 0 && (
        <button type="button" className="ml-2" disabled={!connected || pending} onClick={list}>
          Refresh runs
        </button>
      )}
      {error && (
        <p role="alert" className="break-words">
          {error}
        </p>
      )}
      {open && (
        <form className="flex flex-col gap-2 rounded-md border border-border p-2" onSubmit={start}>
          <label>
            Pipeline{' '}
            <select
              value={ref}
              onChange={(event) => choose(event.target.value)}
              disabled={pending || !connected}
            >
              <option value="">Choose a pipeline</option>
              {catalog?.library
                .filter((item) => item.kind === 'pipeline' && item.trusted !== false)
                .map((item) => (
                  <option key={item.ref} value={item.ref}>
                    {item.title ?? item.id} ({item.ref})
                  </option>
                ))}
            </select>
          </label>
          {!catalog && <p role="status">Loading pipelines…</p>}
          {catalog && !catalog.available && (
            <p role="status">{catalog.unavailableReason ?? 'Loom is unavailable.'}</p>
          )}
          {pipeline?.inputs.length ? (
            <ul className="list-inside list-disc">
              {pipeline.inputs.map((input) => (
                <li key={input.name}>
                  <code>{input.name}</code> ({input.type}
                  {input.required ? ', required' : ''})
                  {input.description ? ` — ${input.description}` : ''}
                </li>
              ))}
            </ul>
          ) : null}
          {pipeline?.issues.map((issue) => (
            <p key={issue}>{issue}</p>
          ))}
          <label>
            Inputs (JSON object)
            <textarea
              className="block w-full rounded border border-border bg-background p-1 font-mono"
              rows={3}
              value={inputsText}
              onChange={(event) => setInputsText(event.target.value)}
              disabled={pending}
            />
          </label>
          <p>
            Runs with this project’s Loom settings. Depending on the pipeline, it may run commands,
            modify files, or use a model.
          </p>
          <button
            type="submit"
            disabled={
              !connected ||
              !pipeline ||
              !catalog?.available ||
              pending ||
              pipeline.issues.some((issue) => issue.startsWith('error'))
            }
          >
            {pending ? 'Submitting…' : 'Confirm and run'}
          </button>
        </form>
      )}
      {runs.length > 0 && (
        <ul
          aria-label="Runs started in this conversation"
          className="max-h-48 space-y-1 overflow-y-auto overscroll-contain"
        >
          {runs.map((run) => (
            <li className="rounded-md border border-border p-2 break-words" key={run.runId}>
              <div className="flex flex-wrap gap-2">
                <strong>{run.ref}</strong>
                <span role="status">{statusLabel(run.status)}</span>
                <code>{run.runId}</code>
              </div>
              {run.costUsd !== undefined || run.elapsedMs !== undefined ? (
                <p className="text-xs opacity-75">
                  {run.costUsd !== undefined ? `$${displayDecimal(run.costUsd, 4)}` : ''}
                  {run.costUsd !== undefined && run.elapsedMs !== undefined ? ' · ' : ''}
                  {run.elapsedMs !== undefined
                    ? `${displayDecimal(run.elapsedMs / 1000, 1)} s`
                    : ''}
                </p>
              ) : null}
              {run.message && <p>{run.message}</p>}
              {run.result && (
                <details>
                  <summary>Result</summary>
                  <pre className="max-h-40 overflow-auto whitespace-pre-wrap">{run.result}</pre>
                </details>
              )}
              {run.approval && (
                <div className="space-y-1">
                  <p>
                    <strong>{run.approval.node}:</strong> {run.approval.message}
                  </p>
                  {run.approval.expiresAt ? (
                    <p className="text-xs opacity-75">
                      Decides itself at {new Date(run.approval.expiresAt).toLocaleString()}
                    </p>
                  ) : null}
                  <div className="flex flex-wrap gap-2">
                    {run.approval.options.map((choice) => (
                      <button
                        key={choice}
                        type="button"
                        disabled={!connected || pending}
                        onClick={() => approve(run, choice)}
                      >
                        {choice}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
