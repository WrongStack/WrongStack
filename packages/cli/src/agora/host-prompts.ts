import type { EventMap } from '@wrongstack/contracts/kernel';
import { DefaultSecretScrubber } from '@wrongstack/core/security';
import { ulid } from '@wrongstack/core/utils';
import { type AnswerPort, type AnswerResult, record } from './host-answer-socket.js';
import { formCard, formResponse, only, validText } from './host-questions.js';

type Approval = EventMap['tool.confirm_needed'];
type Prompt = Approval | EventMap['user.input_requested'];
type Resolution = EventMap['tool.confirm_resolved'] | EventMap['user.input_resolved'];
type Decision = 'allow' | 'deny' | 'answer' | 'choose' | 'cancelled';
export interface PromptReport {
  ownerSession?: string;
  request?: {
    id: string;
    kind: 'approval' | 'question' | 'choice';
    title: string;
    expires_ms: number;
  };
  port?: AnswerPort;
  resolution?: { id: string; by: 'agora' | 'terminal' | 'system'; decision: Decision };
}

const scrubber = new DefaultSecretScrubber();
const inputLimit = 16 * 1024;
const diffLimit = 64 * 1024;

/** A prefix of whole Unicode code points, measured in UTF-8 bytes. */
function prefix(text: string, limit: number): string {
  const bytes = Buffer.from(text.slice(0, limit));
  let end = limit;
  while (end > 0 && ((bytes[end] ?? 0) & 0xc0) === 0x80) end--;
  return bytes.toString('utf8', 0, end);
}

function approvalCard(e: Approval, now: number) {
  const raw = JSON.stringify(e.input, (key, value: unknown) => {
    if (
      /^(?:password|secret|token|authorization|api[_-]?key|access[_-]?token|private[_-]?key)$/i.test(
        key,
      )
    )
      throw new Error('sensitive input');
    return value;
  });
  if (!raw || !Number.isSafeInteger(e.deadlineAt) || e.deadlineAt <= now) return undefined;
  const snapshot: unknown = JSON.parse(raw);
  const patch =
    record(snapshot) && e.tool.name === 'patch' ? (snapshot.patch ?? snapshot.diff) : undefined;
  const diff = typeof patch === 'string' ? prefix(patch, diffLimit) : undefined;
  const truncated =
    Buffer.byteLength(raw) > inputLimit || (typeof patch === 'string' && diff !== patch);
  // Even an all-control-character preview fits after JSON escaping.
  const input = truncated ? { preview: prefix(raw, Math.floor((inputLimit - 32) / 6)) } : snapshot;
  const context = e.boundaryReason?.replace(/[\r\n]+/g, ' ');
  return {
    kind: 'approval' as const,
    title: prefix(e.tool.description.split('\n')[0] || e.tool.name, 200),
    tool: e.tool.name,
    input,
    diff,
    ...(truncated ? { truncated: true } : {}),
    scopes: truncated ? [] : e.allowForSession ? ['once', 'session'] : ['once'],
    allow_note: !!e.denyWithNote,
    expires_ms: e.deadlineAt - now,
    context: context ? prefix(context, 300) : undefined,
    write_targets: e.writeTargets,
    risk: e.riskTier,
    source: e.decisionSource,
  };
}

function card(e: Prompt, now: number) {
  if ('request' in e) {
    if (!e.request.id.startsWith('clarify_')) return undefined;
    const form = formCard(e.request);
    if (!form) return undefined;
    return {
      ...form,
      title: prefix(form.title, 200),
      context: form.context ? prefix(form.context.replace(/[\r\n]+/g, ' '), 300) : undefined,
    };
  }
  return approvalCard(e, now);
}

function decisionOf(e: Resolution): Decision {
  if ('decision' in e) {
    if (e.decision === 'abort') return 'cancelled';
    return e.decision === 'deny' || e.decision === 'no' ? 'deny' : 'allow';
  }
  if (e.response.status !== 'submitted') return 'cancelled';
  return e.response.answers.length === 1 && e.response.answers[0]?.selectedOptionIds.length
    ? 'choose'
    : 'answer';
}

function action(
  e: Prompt,
  params: Record<string, unknown>,
  truncated: boolean,
): (() => void) | string {
  if ('request' in e) {
    const response = formResponse(e.request, params);
    return response ? () => e.resolve(response) : 'invalid answer or option';
  }
  if (params.decision === 'allow' && only(params, 'id', 'decision', 'scope')) {
    if (truncated) return 'review complete input in terminal';
    if (params.scope === 'session' && e.allowForSession) return e.allowForSession;
    if (params.scope === undefined || params.scope === 'once') return () => e.resolve('yes');
    return 'unsupported scope';
  }
  if (params.decision === 'deny' && only(params, 'id', 'decision', 'note')) {
    const note = params.note;
    if (note === undefined) return () => e.resolve('no');
    const deny = e.denyWithNote;
    if (deny && validText(note, 4096)) return () => deny(note);
    return 'invalid or unsupported note';
  }
  return 'invalid decision or fields';
}

interface Live {
  session: string;
  key: string;
  id: string;
  controller: AbortController;
  applying: boolean;
  accepted: boolean;
}

/** Match the TUI: forms preempt confirmations, FIFO within each queue. A
 * hidden dialog loses its wire ID even when it will be shown again later. */
export class HostPrompts {
  private readonly queue = new Map<string, Prompt>();
  private live: Live | undefined;
  constructor(
    private readonly sessionId: () => string,
    private readonly send: (event: string, details?: PromptReport) => void,
    private readonly now: () => number,
  ) {}

  open(key: string, e: Prompt): void {
    if (this.live?.key === key) this.retire('system', 'cancelled');
    this.queue.set(key, e);
    this.show();
  }

  finish(key: string, e: Resolution): void {
    if (!this.queue.delete(key)) return;
    const live = this.live;
    if (live?.key === key) {
      live.accepted = live.applying && e.source === 'user';
      this.retire(
        live.accepted ? 'agora' : e.source === 'user' ? 'terminal' : 'system',
        decisionOf(e),
      );
    }
    this.show();
  }

  clear(): void {
    this.queue.clear();
    this.retire('system', 'cancelled');
  }

  private retire(by: 'terminal' | 'agora' | 'system', decision: Decision): void {
    const live = this.live;
    if (!live) return;
    this.live = undefined;
    live.controller.abort();
    this.send(live.key.startsWith('input:') ? 'input_resolved' : 'approval_resolved', {
      ownerSession: live.session,
      resolution: { id: live.id, by, decision },
    });
  }

  private show(): void {
    const next =
      Array.from(this.queue.entries()).find(([, e]) => 'request' in e) ??
      this.queue.entries().next().value;
    if (!next || next[0] === this.live?.key) return;
    this.retire('system', 'cancelled');
    const [key, e] = next;
    const event = 'request' in e ? 'input_request' : 'approval_request';
    const session = this.sessionId();
    const id = `req-${ulid()}`;
    const live: Live = {
      session,
      key,
      id,
      controller: new AbortController(),
      applying: false,
      accepted: false,
    };
    this.live = live;
    try {
      const body = e.sessionId === session ? card(e, this.now()) : undefined;
      if (!body) {
        this.send(event);
        return;
      }
      const request = { ...body, id };
      const json = JSON.stringify(request);
      if (
        Buffer.byteLength(json) > 120 * 1024 ||
        JSON.stringify(scrubber.scrubObject(request)) !== json
      ) {
        this.send(event);
        return;
      }
      const fingerprint = () =>
        JSON.stringify(
          'request' in e
            ? e.request
            : [
                e.tool.name,
                e.input,
                e.writeTargets,
                e.decisionSource,
                e.riskTier,
                e.boundaryReason,
              ],
        );
      const snapshot = fingerprint();
      const answer = (params: unknown): AnswerResult => {
        if (
          this.live !== live ||
          live.applying ||
          session !== this.sessionId() ||
          ('deadlineAt' in e && e.deadlineAt <= this.now()) ||
          fingerprint() !== snapshot
        )
          return { status: 'stale' };
        if (!record(params) || typeof params.id !== 'string')
          return { status: 'refused', reason: 'invalid request id' };
        if (params.id !== id) return { status: 'stale' };
        const apply = action(e, params, body.kind === 'approval' && !!body.truncated);
        if (typeof apply === 'string') return { status: 'refused', reason: apply };
        // Both Core resolvers synchronously emit *_resolved iff they won.
        live.applying = true;
        try {
          apply();
        } finally {
          live.applying = false;
        }
        return { status: live.accepted ? 'accepted' : 'stale' };
      };
      this.send(event, { request, port: { signal: live.controller.signal, answer } });
    } catch {
      // Non-JSON, sensitive or otherwise unrepresentable: blocked word only.
      this.send(event);
    }
  }
}
