'use client';

import {
  type LoomPipelineView,
  parseLoomPipeline,
  parseLoomState,
  recommendLoomWorkflow,
} from '@wrongstack/webui-protocol';
import { Workflow } from 'lucide-react';
import { type FormEvent, useCallback, useEffect, useId, useRef, useState } from 'react';
import { useAppTranslation } from '../lib/i18n';
import { safeId } from '../lib/utils';
import { Button } from '../ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../ui/dialog';
import { LoomChatEvidence } from './LoomChatEvidence';
import { LOOM_CHAT_COMMAND, type LoomChatDraft } from './loom-chat-command';
import { type LoomChatRun, readChatRuns, record, statusLabel } from './loom-chat-wire';
import { INVALID_INPUT, inputValue } from './loom-run-input';

interface Frame {
  type: string;
  payload?: unknown;
}

export interface LoomChatActions {
  /** Last user message, matched locally only when the picker is open. */
  task?: string | undefined;
  /** Append to this conversation's composer without sending. */
  onContinue?: ((text: string) => void) | undefined;
}

interface Props extends LoomChatActions {
  scopeKey: string;
  sessionId: string;
  connected: boolean;
  send: (type: string, payload: Record<string, unknown>) => void;
  subscribe: (listener: (frame: Frame) => void) => () => void;
  draft?: LoomChatDraft | undefined;
  onDraftConsumed?: ((draft: LoomChatDraft) => void) | undefined;
  presentation?: 'dialog' | undefined;
}

type Catalog = NonNullable<ReturnType<typeof parseLoomState>>;
const INTERVAL_MS = 5_000;

function chatPipelines(catalog?: Catalog) {
  return (
    catalog?.library.filter((item) => item.kind === 'pipeline' && item.trusted !== false) ?? []
  );
}

function matchingPipeline(catalog: Catalog, requested: string) {
  const pipelines = chatPipelines(catalog);
  const exact = pipelines.find((item) => item.ref === requested);
  if (exact) return exact;
  const matches = catalog.library.filter(
    (item) => item.kind === 'pipeline' && item.id === requested,
  );
  return matches.length === 1 ? pipelines.find((item) => item.ref === matches[0]?.ref) : undefined;
}

/** Keep drafts, replies, and controls attached to the originating conversation. */
export function LoomChat(props: Props) {
  return <ConversationLoom key={JSON.stringify([props.scopeKey, props.sessionId])} {...props} />;
}

function ConversationLoom({
  sessionId,
  connected,
  send,
  subscribe,
  draft,
  onDraftConsumed,
  presentation,
  task,
  onContinue,
}: Props) {
  const { t } = useAppTranslation('activity');
  const dialog = presentation === 'dialog';
  const fieldPrefix = useId();
  const [runs, setRuns] = useState<LoomChatRun[]>([]);
  const [open, setOpen] = useState(false);
  const [activityOpen, setActivityOpen] = useState(false);
  const returnFocus = useRef<HTMLElement | null>(null);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [ref, setRef] = useState('');
  const [pipeline, setPipeline] = useState<LoomPipelineView | null>(null);
  const [inputsText, setInputsText] = useState<string>();
  const [inputFields, setInputFields] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [draftError, setDraftError] = useState('');
  const requestedRef = useRef<string | undefined>(undefined);
  const appliedDraft = useRef<LoomChatDraft | undefined>(undefined);
  const launcher = useRef<HTMLButtonElement>(null);
  const pipelinePicker = useRef<HTMLSelectElement>(null);
  const inputsField = useRef<HTMLTextAreaElement>(null);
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
    const token = safeId();
    tokens.current.list = token;
    send('loom.chat.list', { sessionId, token });
  };

  const loadCatalog = useCallback(() => {
    setCatalog(null);
    setPipeline(null);
    delete tokens.current.pipeline;
    const token = safeId();
    tokens.current.catalog = token;
    send('loom.state.get', { token });
  }, [send]);

  const loadPipeline = useCallback(
    (next: string) => {
      setRef(next);
      setPipeline(null);
      delete tokens.current.pipeline;
      if (!next) return;
      const token = safeId();
      tokens.current.pipeline = token;
      send('loom.pipeline.get', { ref: next, token });
    },
    [send],
  );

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
        if (kind === 'catalog' && frame.type === 'loom.state') {
          delete tokens.current.catalog;
          const next = parseLoomState(p);
          setCatalog(next);
          if (!next) {
            setError('Could not read the Loom pipeline library. Reload it to try again.');
            return;
          }
          const requested = requestedRef.current;
          if (!next.available || !requested) return;
          requestedRef.current = undefined;
          const match = matchingPipeline(next, requested);
          if (match) loadPipeline(match.ref);
          else {
            setRef('');
            setDraftError(
              `“${requested}” is not a unique, trusted pipeline here. Choose a pipeline below.`,
            );
          }
        }
        if (kind === 'pipeline' && frame.type === 'loom.pipeline') {
          delete tokens.current.pipeline;
          const next = parseLoomPipeline(p);
          if (next) setPipeline(next);
          else setError('Could not read that pipeline. Reload the library to try again.');
        }
      }),
    [sessionId, subscribe, open, loadPipeline],
  );

  // A command prepares the same form as the launcher. Only the form submit
  // handler can launch; switching conversations remounts this state.
  useEffect(() => {
    if (!draft || appliedDraft.current === draft || pending) return;
    appliedDraft.current = draft;
    onDraftConsumed?.(draft);
    requestedRef.current = draft.ref;
    delete tokens.current.catalog;
    delete tokens.current.pipeline;
    setRef('');
    setPipeline(null);
    setCatalog(null);
    setInputsText(draft.inputsText);
    setInputFields({});
    setDraftError(draft.error ?? '');
    setError('');
    setOpen(true);
    if (connected) loadCatalog();
    pipelinePicker.current?.focus();
  }, [draft, onDraftConsumed, pending, connected, loadCatalog]);

  const wasConnected = useRef(connected);
  useEffect(() => {
    const reconnected = connected && !wasConnected.current;
    wasConnected.current = connected;
    if (!connected) {
      delete tokens.current.catalog;
      delete tokens.current.pipeline;
    }
    if (!reconnected || !open || tokens.current.catalog) return;
    requestedRef.current ??= ref || undefined;
    setError('');
    loadCatalog();
  }, [connected, loadCatalog, open, ref]);

  useEffect(() => {
    if (open) pipelinePicker.current?.focus();
  }, [open]);

  useEffect(() => {
    if (!connected) return;
    const refresh = () => {
      if (tokens.current.start || tokens.current.approve) return;
      const token = safeId();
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

  const reload = () => {
    requestedRef.current ??= ref || undefined;
    setError('');
    if (connected) loadCatalog();
  };

  const closeReview = () => {
    setOpen(false);
    launcher.current?.focus();
  };

  const review = () => {
    if (open) closeReview();
    else {
      setOpen(true);
      reload();
    }
  };

  const choose = (next: string) => {
    if (ref) {
      setInputsText(undefined);
      setInputFields({});
    }
    requestedRef.current = undefined;
    setDraftError('');
    setError('');
    loadPipeline(next);
  };

  const start = (event: FormEvent) => {
    event.preventDefault();
    if (
      !connected ||
      !catalog?.available ||
      !pipeline ||
      pipeline.ref !== ref ||
      pipeline.issues.some((issue) => issue.startsWith('error')) ||
      tokens.current.start ||
      tokens.current.approve
    )
      return;
    let inputs: Record<string, unknown> | undefined;
    if (inputsText !== undefined) {
      try {
        inputs = record(JSON.parse(inputsText));
      } catch {
        /* Report the field error below. */
      }
      if (!inputs) {
        setError('Inputs must be a JSON object, for example {"task":"Review this change"}.');
        inputsField.current?.focus();
        return;
      }
      const unknown = Object.keys(inputs).find(
        (key) => !pipeline.inputs.some((field) => field.name === key),
      );
      if (unknown) {
        setError(`This pipeline has no input named “${unknown}”.`);
        inputsField.current?.focus();
        return;
      }
    } else {
      const entries: [string, unknown][] = [];
      for (const field of pipeline.inputs) {
        const raw = Object.hasOwn(inputFields, field.name) ? inputFields[field.name] : undefined;
        if (!raw) continue;
        const value = inputValue(field, field.type === 'boolean' ? raw === 'true' : raw);
        if (value === INVALID_INPUT) {
          setError(`Enter a valid ${field.type} for “${field.name}”.`);
          return;
        }
        if (value !== undefined) entries.push([field.name, value]);
      }
      inputs = Object.fromEntries(entries);
    }
    const missing = pipeline.inputs.find(
      (field) =>
        field.required && field.default === undefined && !Object.hasOwn(inputs, field.name),
    );
    if (missing) {
      setError(`Add the required input: ${missing.name}.`);
      inputsField.current?.focus();
      return;
    }
    const signature = JSON.stringify([ref, inputs]);
    const requestId =
      submitted.current?.signature === signature ? submitted.current.requestId : safeId();
    submitted.current = { signature, requestId };
    if (dialog) setActivityOpen(true);
    const token = safeId();
    tokens.current.start = token;
    setPending(true);
    setError('');
    send('loom.chat.start', { sessionId, token, requestId, ref, inputs });
  };

  const approve = (run: LoomChatRun, choice: string) => {
    if (!connected || !run.approval || tokens.current.start || tokens.current.approve) return;
    const token = safeId();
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

  const closeDialog = () => {
    setOpen(false);
    setActivityOpen(false);
  };
  const pipelines = chatPipelines(catalog ?? undefined);
  const suggestion =
    open && !ref && !draftError && catalog?.available && task
      ? recommendLoomWorkflow(task)
      : undefined;
  const suggested =
    suggestion && pipelines.find((item) => item.tier === 'bundled' && item.ref === suggestion.ref);
  const announcementRegion = (
    <p aria-live="polite" className="sr-only" data-testid="loom-chat-announcement">
      {announcement}
    </p>
  );
  const content = (
    <section
      aria-label="Loom in this conversation"
      className={dialog ? 'min-w-0 space-y-3 text-sm' : 'space-y-2 px-2 py-1 text-sm'}
      data-testid="loom-chat"
    >
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        {!dialog && (
          <button
            ref={launcher}
            type="button"
            className="border border-input bg-background px-2 py-1 font-medium hover:bg-muted"
            aria-expanded={open}
            onClick={review}
            disabled={!connected || pending}
          >
            {open ? 'Hide Loom run review' : 'Run Loom pipeline'}
          </button>
        )}
        {waitingCount > 0 && <span>{waitingCount} awaiting approval</span>}
        {!dialog && !open && connected && (
          <span className="text-xs text-muted-foreground">
            Or type <code>{LOOM_CHAT_COMMAND}</code> in chat
          </span>
        )}
        {!connected && <span role="status">Loom is offline. Reconnect to continue.</span>}
      </div>
      {!dialog && announcementRegion}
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
        <form
          aria-label={t('common:loom.review', { defaultValue: 'Review Loom run' })}
          className={
            dialog
              ? 'flex min-w-0 flex-col gap-3 wrap-anywhere'
              : 'flex max-h-[35vh] flex-col gap-2 overflow-auto overscroll-contain border border-border p-2'
          }
          onSubmit={start}
        >
          {!dialog && (
            <p>
              Choose a saved pipeline and review what to send it. Nothing runs until you confirm.
            </p>
          )}
          {draftError && (
            <p role="alert" className="break-words">
              {draftError}
            </p>
          )}
          {suggested && suggestion && (
            <div className="space-y-2 border-s-2 border-primary bg-muted/40 p-3">
              <strong>
                {t('common:loom.suggested', { defaultValue: 'Suggested for this conversation' })}:{' '}
                {suggested.title ?? suggested.ref}
              </strong>
              <p>{suggestion.reason}</p>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!connected || pending}
                onClick={() => {
                  choose(suggested.ref);
                  pipelinePicker.current?.focus();
                }}
              >
                {t('common:loom.reviewSuggestion', { defaultValue: 'Review suggestion' })}
              </Button>
            </div>
          )}
          <label className="flex flex-col gap-1">
            Pipeline
            <select
              ref={pipelinePicker}
              className="h-9 w-full min-w-0 max-w-full border border-input bg-background px-2 pointer-coarse:h-11"
              value={catalog ? ref : ''}
              onChange={(event) => choose(event.target.value)}
              disabled={pending || !connected}
            >
              <option value="">Choose a pipeline</option>
              {pipelines.map((item) => (
                <option key={item.ref} value={item.ref}>
                  {item.title ?? item.id} ({item.ref})
                </option>
              ))}
            </select>
          </label>
          {connected && !catalog && !error && <p role="status">Loading pipelines…</p>}
          {catalog && !catalog.available && (
            <p role="status">{catalog.unavailableReason ?? 'Loom is unavailable.'}</p>
          )}
          {catalog?.available && !pipelines.length && (
            <p role="status">
              No trusted pipelines. Add or trust a pipeline in the full Loom view.
            </p>
          )}
          {connected && ref && catalog?.available && !pipeline && !error && (
            <p role="status">Loading pipeline inputs…</p>
          )}
          {connected && !pending && (!catalog?.available || (ref && !pipeline)) && (
            <button type="button" className="self-start underline" onClick={reload}>
              Reload pipelines
            </button>
          )}
          {pipeline &&
            inputsText === undefined &&
            pipeline.inputs.map((input, index) => {
              const id = fieldPrefix + '-loom-input-' + index;
              const raw = Object.hasOwn(inputFields, input.name) ? inputFields[input.name] : '';
              const required = input.required && input.default === undefined;
              const structured = input.type === 'array' || input.type === 'object';
              const props = {
                id,
                className: 'block w-full min-w-0 border border-input bg-background px-2 py-1',
                value: raw,
                onChange: (event: { target: { value: string } }) => {
                  setInputFields((fields) => ({ ...fields, [input.name]: event.target.value }));
                  setError('');
                },
                disabled: pending,
                required,
              };
              return (
                <label htmlFor={id} className="block min-w-0 break-words" key={input.name}>
                  <span>
                    {input.name} {required ? '(required)' : '(optional)'}
                  </span>
                  {input.type === 'boolean' ? (
                    <select {...props}>
                      <option value="">
                        {input.default === undefined
                          ? 'Choose a value'
                          : `Default: ${input.default}`}
                      </option>
                      <option value="true">Yes</option>
                      <option value="false">No</option>
                    </select>
                  ) : structured || input.name === 'task' ? (
                    <textarea
                      {...props}
                      rows={2}
                      placeholder={structured ? (input.type === 'array' ? '[]' : '{}') : undefined}
                    />
                  ) : (
                    <input {...props} />
                  )}
                  {(input.description || input.default !== undefined) && (
                    <span className="text-xs text-muted-foreground">
                      {input.description}
                      {input.default !== undefined && ` Default: ${JSON.stringify(input.default)}.`}
                    </span>
                  )}
                </label>
              );
            })}
          {pipeline && inputsText !== undefined && pipeline.inputs.length > 0 && (
            <ul className="list-inside list-disc">
              {pipeline.inputs.map((input) => (
                <li key={input.name}>
                  <code>{input.name}</code> ({input.type}
                  {input.required && input.default === undefined ? ', required' : ''})
                  {input.description ? ` — ${input.description}` : ''}
                </li>
              ))}
            </ul>
          )}
          {pipeline?.issues.map((issue) => (
            <p key={issue}>{issue}</p>
          ))}
          {pipeline && inputsText !== undefined && (
            <label>
              Inputs (JSON object)
              <textarea
                ref={inputsField}
                className="block w-full border border-input bg-background p-1 font-mono"
                rows={3}
                value={inputsText}
                onChange={(event) => {
                  setInputsText(event.target.value);
                  setError('');
                }}
                disabled={pending}
              />
              <span className="text-xs text-muted-foreground">
                Use the names listed above as keys. Leave optional inputs out to use their defaults.
              </span>
            </label>
          )}
          <p>
            Runs with this project’s Loom settings. Depending on the pipeline, it may run commands,
            modify files, or use a model.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="submit"
              size="sm"
              className="pointer-coarse:min-h-11"
              disabled={
                !connected ||
                !pipeline ||
                pipeline.ref !== ref ||
                !catalog?.available ||
                pending ||
                pipeline.issues.some((issue) => issue.startsWith('error'))
              }
            >
              {pending ? 'Submitting…' : 'Confirm and run'}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={dialog ? closeDialog : closeReview}
              disabled={pending}
            >
              Close review
            </Button>
          </div>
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
              <LoomChatEvidence
                run={run}
                disabled={!connected || pending}
                onContinue={
                  !open && onContinue
                    ? (text) => {
                        returnFocus.current = null;
                        closeDialog();
                        onContinue(text);
                      }
                    : undefined
                }
              />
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

  if (!dialog) return content;
  return (
    <>
      {announcementRegion}
      {runs.length > 0 && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-haspopup="dialog"
          className="ws-surfaces h-auto min-h-8 whitespace-normal text-start pointer-coarse:min-h-11"
          onClick={() => setActivityOpen(true)}
        >
          <Workflow aria-hidden="true" />
          {t('common:loom.activity', { defaultValue: 'Loom activity' })}
          {waitingCount > 0 && (
            <span className="bg-warning/15 px-1.5 text-xs">
              {t('common:loom.awaitingApproval', {
                count: waitingCount,
                defaultValue: 'Awaiting approval: {{count}}',
              })}
            </span>
          )}
        </Button>
      )}
      <Dialog open={open || activityOpen} onOpenChange={(next) => !next && closeDialog()}>
        <DialogContent
          className="ws-surfaces max-w-xl gap-3 text-foreground"
          onOpenAutoFocus={(event) => {
            const previous = document.activeElement;
            returnFocus.current = previous instanceof HTMLElement ? previous : null;
            if (open && pipelinePicker.current) {
              event.preventDefault();
              pipelinePicker.current.focus();
            }
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (returnFocus.current?.isConnected) returnFocus.current.focus();
          }}
        >
          <DialogTitle>
            {open
              ? t('common:loom.review', { defaultValue: 'Review Loom run' })
              : t('common:loom.activity', { defaultValue: 'Loom activity' })}
          </DialogTitle>
          <DialogDescription>
            {open ? t('common:loom.reviewHint') : t('common:loom.activityHint')}
          </DialogDescription>
          {content}
        </DialogContent>
      </Dialog>
    </>
  );
}
