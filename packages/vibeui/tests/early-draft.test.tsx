/**
 * @vitest-environment jsdom
 */
import { act, useRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let transport: {
  onMessage: (f: { type: string; payload?: Record<string, unknown> }) => void;
  onState: (s: string) => void;
} | null = null;
vi.mock('../src/lib/transport.js', () => ({
  VibeTransport: class {
    constructor(opts: typeof transport) {
      transport = opts;
    }
    async connect() {}
    send() {
      return true;
    }
    close() {}
  },
  TOKEN_KEY: 'k',
  STABLE_CONNECTION_MS: 10_000,
}));

const { useSession } = await import('../src/lib/use-session.js');
const { Composer } = await import('../src/components/composer.js');
type EarlyDraft = import('../src/components/composer.js').EarlyDraft;

/** As the workspace mounts it: another conversation gets another composer. */
function Page() {
  const controller = useSession();
  const early = useRef<EarlyDraft | null>(null);
  return <Composer key={controller.state.id} controller={controller} early={early} />;
}

let root: Root;
let container: HTMLDivElement;
const input = () => container.querySelector<HTMLTextAreaElement>('textarea[aria-label="Message"]')!;
const type = (value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(
      input(),
      value,
    );
    input().dispatchEvent(new Event('input', { bubbles: true }));
  });
const start = (id: string) =>
  act(async () => {
    transport!.onState('open');
    transport!.onMessage({
      type: 'session.start',
      payload: { id, sessionId: id, provider: 'p', model: 'm', running: false, cwd: '/p' },
    });
  });

beforeEach(async () => {
  Element.prototype.scrollIntoView ??= () => {};
  globalThis.ResizeObserver ??= class {
    observe() {}
    disconnect() {}
  } as never;
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
  await act(async () => root.render(<Page />));
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  localStorage.clear();
});

it('keeps text written before the conversation arrived', async () => {
  await type('written early');
  await start('s1');
  expect(input().value).toBe('written early');
});

it('adds it after the draft that conversation already had', async () => {
  await start('s1');
  await type('older draft');
  await act(async () => root.unmount());
  root = createRoot(container);
  await act(async () => root.render(<Page />));
  await type('written early');
  await start('s1');
  expect(input().value).toBe('older draft\n\nwritten early');
});
