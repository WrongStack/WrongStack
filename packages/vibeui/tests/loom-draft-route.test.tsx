/**
 * @vitest-environment jsdom
 *
 * A typed `/loom run` command in the composer opens THIS conversation's Loom
 * review instead of dispatching a message: accepted drafts route to ChatLoom
 * (repeat commands included), parse errors and a missing route keep the text
 * with a local notice, unrelated references stay attached, and anything that
 * is not a command still dispatches as before. The route itself never exposes
 * a draft outside the session that accepted it.
 */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LoomChatDraft } from '@wrongstack/project-surfaces/loom/loom-chat-command';

type Frame = { type: string; payload?: Record<string, unknown> };
let transport: { onMessage: (f: Frame) => void; onState: (s: string) => void } | null = null;
const sent: Array<{ type: string; payload: Record<string, unknown> }> = [];

vi.mock('../src/lib/transport.js', () => ({
  VibeTransport: class {
    constructor(opts: typeof transport) {
      transport = opts;
    }
    async connect() {}
    send(type: string, payload: Record<string, unknown> = {}) {
      sent.push({ type, payload });
      return true;
    }
    close() {}
  },
  TOKEN_KEY: 'k',
  STABLE_CONNECTION_MS: 10_000,
}));

const { useSession } = await import('../src/lib/use-session.js');
const { Composer } = await import('../src/components/composer.js');
const { ChatLoom } = await import('../src/components/loom-chat.js');
const { useLoomDraftRoute } = await import('../src/lib/use-loom-draft.js');

type Route = ReturnType<typeof useLoomDraftRoute>;

let root: Root | null = null;
let container: HTMLDivElement;

beforeEach(() => {
  vi.useFakeTimers();
  sent.length = 0;
  transport = null;
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  // jsdom lacks scrollIntoView; the composer calls it to keep the active option visible.
  Element.prototype.scrollIntoView ??= () => {};
  globalThis.ResizeObserver ??= class {
    observe() {}
    disconnect() {}
  } as never;
});

afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  container.remove();
  localStorage.clear();
  vi.useRealTimers();
});

/** The workspace wiring: the composer routes accepted drafts to this session's panel. */
async function mountWorkspace(wired: boolean, applied?: (draft: LoomChatDraft) => void) {
  function Harness({ wired, onApplied }: { wired: boolean; onApplied?: typeof applied }) {
    const controller = useSession();
    const route = useLoomDraftRoute(controller.state.id, controller.state.project);
    return (
      <>
        <Composer controller={controller} {...(wired ? { onLoomDraft: route.accept } : {})} />
        {controller.state.id ? (
          <ChatLoom
            controller={controller}
            sessionId={controller.state.id}
            scopeKey={controller.state.project}
            connected={controller.connection === 'open'}
            draft={route.draft ?? undefined}
            onDraftConsumed={(draft) => {
              onApplied?.(draft);
              route.consume(draft);
            }}
          />
        ) : null}
        {controller.state.notice && (
          <div className="notice" role="status">
            {controller.state.notice}
          </div>
        )}
      </>
    );
  }
  await act(async () => root!.render(<Harness wired={wired} onApplied={applied} />));
  await act(async () => {
    transport!.onState('open');
    transport!.onMessage({
      type: 'session.start',
      payload: { id: 's1', sessionId: 's1', provider: 'p', model: 'm', running: false, cwd: '/p' },
    });
  });
}

async function type(value: string) {
  const textarea = container.querySelector('textarea[aria-label="Message"]') as HTMLTextAreaElement;
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
  await act(async () => {
    setter.call(textarea, value);
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => {
    vi.advanceTimersByTime(150);
  });
}

async function submit() {
  await act(async () => {
    container.querySelector<HTMLButtonElement>('button.send-button')!.click();
  });
}

const reviewForm = () => container.querySelector('[aria-label="Review Loom run"]');
const draftText = () =>
  (container.querySelector('textarea[aria-label="Message"]') as HTMLTextAreaElement)?.value ?? '';
const noticeText = () => container.querySelector('.notice')?.textContent ?? '';
const referenceChips = () =>
  [...container.querySelectorAll('.attachment-list .attachment')].map((el) => el.textContent);
const userMessages = () => sent.filter((m) => m.type === 'user_message');
const loomStarts = () => sent.filter((m) => m.type === 'loom.chat.start');

describe('composer /loom run routing', () => {
  it("opens this conversation's review without dispatching or launching", async () => {
    const applied: LoomChatDraft[] = [];
    await mountWorkspace(true, (draft) => applied.push(draft));
    await type('/loom run bundled:review {"task":"Check it"}');
    await submit();
    expect(reviewForm()).not.toBeNull();
    expect(draftText()).toBe('');
    expect(userMessages()).toHaveLength(0);
    expect(loomStarts()).toHaveLength(0);
    expect(applied).toEqual([{ ref: 'bundled:review', inputsText: '{"task":"Check it"}' }]);
  });

  it('accepts a repeated command as a fresh review draft', async () => {
    const applied: LoomChatDraft[] = [];
    await mountWorkspace(true, (draft) => applied.push(draft));
    await type('/loom run a:1');
    await submit();
    await type('/loom run b:2');
    await submit();
    expect(applied.map((draft) => draft.ref)).toEqual(['a:1', 'b:2']);
    expect(applied[0]).not.toBe(applied[1]);
    expect(reviewForm()).not.toBeNull();
    expect(userMessages()).toHaveLength(0);
  });

  it('keeps the text and reports the parser error locally', async () => {
    await mountWorkspace(true);
    await type('/loom run /not/a/path');
    await submit();
    expect(noticeText()).toContain('Use /loom run followed by a pipeline ID');
    expect(draftText()).toBe('/loom run /not/a/path');
    expect(reviewForm()).toBeNull();
    expect(userMessages()).toHaveLength(0);
  });

  it('keeps the text when no Loom route is wired', async () => {
    await mountWorkspace(false);
    await type('/loom run bundled:review');
    await submit();
    expect(noticeText()).toContain('Loom review is unavailable');
    expect(draftText()).toBe('/loom run bundled:review');
    expect(reviewForm()).toBeNull();
    expect(userMessages()).toHaveLength(0);
  });

  it('keeps unrelated references when routing a command', async () => {
    await mountWorkspace(true);
    await type('@a.ts');
    await act(async () => {
      transport!.onMessage({
        type: 'files.list',
        payload: { sessionId: 's1', files: ['src/a.ts'], query: 'a.ts' },
      });
    });
    await act(async () => {
      const option = [...container.querySelectorAll('[role="option"]')].find((el) =>
        el.textContent?.includes('src/a.ts'),
      );
      (option as HTMLButtonElement | undefined)?.click();
    });
    await type('/loom run bundled:review');
    await submit();
    expect(referenceChips()).toHaveLength(1);
    expect(referenceChips()[0]).toContain('src/a.ts');
    expect(reviewForm()).not.toBeNull();
    expect(userMessages()).toHaveLength(0);
    expect(draftText()).toBe('');
  });

  it('still dispatches text that is not a command at the start', async () => {
    await mountWorkspace(true);
    await type('please /loom run bundled:review');
    await submit();
    expect(userMessages()).toHaveLength(1);
    expect(userMessages()[0]?.payload['content']).toBe('please /loom run bundled:review');
    expect(reviewForm()).toBeNull();
  });

  it('still dispatches a partial command as ordinary text', async () => {
    await mountWorkspace(true);
    await type('/loom ru x');
    await submit();
    expect(userMessages()).toHaveLength(1);
    expect(userMessages()[0]?.payload['content']).toBe('/loom ru x');
    expect(reviewForm()).toBeNull();
  });
});

let latest: Route | null = null;

/** A child that reads the exposed draft in its own effect, like ChatLoom does. */
function Probe({
  sessionId,
  draft,
  log,
}: {
  sessionId: string;
  draft: LoomChatDraft | null;
  log: string[];
}) {
  // Child effects run before parent effects on the same commit: this records
  // exactly what a mounted panel would receive, before any parent cleanup.
  useEffect(() => {
    log.push(`${sessionId}:${draft ? draft.ref : 'none'}`);
  }, [sessionId, draft, log]);
  return null;
}

function RouteHarness({
  sessionId,
  project = '/p',
  log,
}: {
  sessionId: string;
  project?: string;
  log: string[];
}) {
  const route = useLoomDraftRoute(sessionId, project);
  useEffect(() => {
    latest = route;
  });
  return <Probe sessionId={sessionId} draft={route.draft} log={log} />;
}

describe('loom draft route state', () => {
  beforeEach(() => {
    latest = null;
  });

  it('accepts a draft only for a session and exposes it there', async () => {
    const log: string[] = [];
    await act(async () => root!.render(<RouteHarness sessionId="s1" log={log} />));
    await act(async () => {
      latest!.accept({ ref: 'a:1' });
    });
    expect(latest!.draft).toEqual({ ref: 'a:1' });
    expect(log).toContain('s1:a:1');
  });

  it('accepts nothing without a session', async () => {
    const log: string[] = [];
    await act(async () => root!.render(<RouteHarness sessionId="" log={log} />));
    let accepted = false;
    await act(async () => {
      accepted = latest!.accept({});
    });
    expect(accepted).toBe(false);
    expect(latest!.draft).toBeNull();
    expect(log).toEqual([':none']);
  });

  it('a session change never exposes the previous draft to children', async () => {
    const log: string[] = [];
    await act(async () => root!.render(<RouteHarness sessionId="s1" log={log} />));
    await act(async () => {
      latest!.accept({ ref: 'a:1' });
    });
    expect(log).toContain('s1:a:1');
    await act(async () => root!.render(<RouteHarness sessionId="s2" log={log} />));
    expect(latest!.draft).toBeNull();
    const s2Reads = log.filter((entry) => entry.startsWith('s2:'));
    expect(s2Reads.length).toBeGreaterThan(0);
    for (const entry of s2Reads) expect(entry).toBe('s2:none');
  });

  it('does not expose a draft to a different project with the same session ID', async () => {
    const log: string[] = [];
    await act(async () => root?.render(<RouteHarness sessionId="s1" project="/first" log={log} />));
    const owner = latest;
    if (!owner) throw new Error('Review route did not mount');
    await act(async () => {
      owner.accept({ ref: 'a:1' });
    });
    expect(latest?.draft).toEqual({ ref: 'a:1' });
    await act(async () =>
      root?.render(<RouteHarness sessionId="s1" project="/second" log={log} />),
    );
    expect(latest?.draft).toBeNull();
  });

  it('consume clears only the exact object a panel applied', async () => {
    const log: string[] = [];
    await act(async () => root!.render(<RouteHarness sessionId="s1" log={log} />));
    await act(async () => {
      latest!.accept({ ref: 'a:1' });
    });
    const applied = latest!.draft; // the copy the panel would receive
    await act(async () => {
      latest!.consume(applied!);
    });
    expect(latest!.draft).toBeNull();
    await act(async () => {
      latest!.accept({ ref: 'b:2' });
    });
    const replaced = latest!.draft; // a fresh copy for the newer acceptance
    expect(replaced).not.toBe(applied);
    await act(async () => {
      latest!.consume(applied!); // stale consume for a replaced draft
    });
    expect(latest!.draft).toEqual({ ref: 'b:2' });
    await act(async () => {
      latest!.consume(replaced!);
    });
    expect(latest!.draft).toBeNull();
  });
});
