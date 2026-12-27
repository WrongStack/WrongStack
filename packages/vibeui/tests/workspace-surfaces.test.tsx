/**
 * @vitest-environment jsdom
 */

import type { ProtocolEnvelope } from '@wrongstack/webui-protocol';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryBrowser } from '../src/components/memory-browser.js';
import { ProviderManager } from '../src/components/provider-manager.js';
import { Transcript } from '../src/components/transcript.js';
import { initialState } from '../src/lib/session.js';
import type { SessionController } from '../src/lib/use-session.js';

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function createTransport() {
  const listeners = new Set<(frame: ProtocolEnvelope) => void>();
  const send = vi.fn((_type: string, _payload?: Record<string, unknown>) => true);
  const prepareDraft = vi.fn();
  const controller = {
    state: { ...initialState(), id: 'workspace-fixture', provider: 'active-fixture' },
    connection: 'open',
    autoLimitReached: false,
    queue: [],
    send,
    prepareDraft,
    subscribe(listener: (frame: ProtocolEnvelope) => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  } satisfies Pick<
    SessionController,
    'state' | 'connection' | 'autoLimitReached' | 'queue' | 'send' | 'prepareDraft' | 'subscribe'
  >;
  return {
    controller: controller as unknown as SessionController,
    send,
    prepareDraft,
    listeners,
    async reply(type: string, payload: Record<string, unknown>) {
      await act(async () => {
        for (const listener of listeners) listener({ type, payload });
      });
    },
    lastRequest(type: string): Record<string, unknown> & { requestId: string } {
      const request = send.mock.calls.filter(([sent]) => sent === type).at(-1)?.[1];
      if (typeof request?.requestId !== 'string') throw new Error(`No request ID for ${type}`);
      return { ...request, requestId: request.requestId };
    },
  };
}

function button(name: string, scope: ParentNode = container): HTMLButtonElement {
  const found = [...scope.querySelectorAll('button')].find(
    (candidate) => (candidate.getAttribute('aria-label') ?? candidate.textContent?.trim()) === name,
  );
  if (!found) throw new Error(`Button not found: ${name}`);
  return found;
}

async function setInput(label: string, value: string): Promise<void> {
  const input = document.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`);
  if (!input) throw new Error(`Input not found: ${label}`);
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  await act(async () => {
    setValue?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

describe('VibeUI transcript', () => {
  it('restores a user prompt with its attachments and copies only a completed response', async () => {
    const transport = createTransport();
    const copy = vi.fn();
    const image = { mediaType: 'image/png', data: 'cGljdHVyZQ==' };
    const state = {
      ...initialState(),
      messages: [
        { id: 'prompt', role: 'user', text: 'Describe the fixture', images: [image] },
        { id: 'answer', role: 'assistant', text: 'Here is the result.' },
        { id: 'stream', role: 'assistant', text: 'Still writing', streaming: true },
      ],
    } satisfies SessionController['state'];
    await act(async () =>
      root.render(
        <Transcript
          state={state}
          controller={transport.controller}
          connection="open"
          ready
          locked={false}
          presentation="simple"
          compact={false}
          latestAssistantId="stream"
          hasDraft={false}
          copied=""
          copy={copy}
          setInspectedToolId={vi.fn()}
          showActivity={vi.fn()}
        />,
      ),
    );

    expect(container.querySelector('img[alt="Attachment 1"]')?.getAttribute('src')).toBe(
      'data:image/png;base64,cGljdHVyZQ==',
    );
    await act(async () => button('Restore message to composer').click());
    expect(transport.prepareDraft).toHaveBeenCalledWith('Describe the fixture', [
      { ...image, id: 'prompt-0', name: 'Attachment 1' },
    ]);
    expect(container.querySelectorAll('button[aria-label="Copy response"]')).toHaveLength(1);
    await act(async () => button('Copy response').click());
    expect(copy).toHaveBeenCalledWith('answer', 'Here is the result.');
  });

  it('honors the reasoning preference and opens the active tool from the run activity', async () => {
    const transport = createTransport();
    const inspect = vi.fn();
    const showActivity = vi.fn();
    const initial = initialState();
    await act(async () =>
      root.render(
        <Transcript
          state={{
            ...initial,
            prefs: { ...initial.prefs, showModelReasoning: false },
            messages: [{ id: 'thought', role: 'thinking', text: 'Hidden model reasoning' }],
            running: true,
            tools: [{ id: 'read-17', name: 'Read', input: {}, output: '', status: 'running' }],
          }}
          controller={transport.controller}
          connection="open"
          ready
          locked={false}
          presentation="extended"
          compact={false}
          latestAssistantId={undefined}
          hasDraft={false}
          copied=""
          copy={vi.fn()}
          setInspectedToolId={inspect}
          showActivity={showActivity}
        />,
      ),
    );

    expect(container.textContent).not.toContain('Hidden model reasoning');
    expect(container.querySelector('[role="status"]')?.textContent).toBe('Read is running');
    await act(async () => button('Inspect Read · Running').click());
    await act(async () => button('View activity').click());
    expect(inspect).toHaveBeenCalledWith('read-17');
    expect(showActivity).toHaveBeenCalledOnce();
  });
});

describe('VibeUI provider manager', () => {
  it('masks the callback and drops the sign-in link on exchange', async () => {
    const transport = createTransport();
    await act(async () =>
      root.render(<ProviderManager controller={transport.controller} onClose={vi.fn()} />),
    );
    const strategy = { id: 'fixture', providerId: 'fixture', label: 'Fixture' };
    await transport.reply('providers.saved', { providers: [] });
    await transport.reply('auth.oauth.providers', { providers: [strategy] });
    await act(async () =>
      button('Subscription login', document.body).dispatchEvent(
        new MouseEvent('mousedown', { button: 0, bubbles: true }),
      ),
    );
    await act(async () => button('Sign in to Fixture', document.body).click());
    await transport.reply('auth.oauth.status', {
      kind: 'fixture',
      phase: 'awaiting_browser',
      authorizeUrl: 'https://example.test/login',
    });
    const field = document.querySelector('input[aria-label="Address after sign-in"]');
    expect(field?.getAttribute('type')).toBe('password');
    await setInput('Address after sign-in', ' fixture ');
    await act(async () => button('Finish sign-in', document.body).click());
    expect(transport.send).toHaveBeenCalledWith(
      'auth.oauth.code',
      expect.objectContaining({ input: 'fixture' }),
    );
    expect(field?.isConnected).toBe(false);
    expect(document.body.textContent).not.toContain('Open sign-in page');
  });

  it('checks custom aliases and saves a local endpoint with normalized model IDs', async () => {
    const transport = createTransport();
    await act(async () =>
      root.render(<ProviderManager controller={transport.controller} onClose={vi.fn()} />),
    );
    await transport.reply('providers.saved', { providers: [{ id: 'existing-fixture' }] });
    await act(async () =>
      button('Custom endpoint', document.body).dispatchEvent(
        new MouseEvent('mousedown', { button: 0, bubbles: true }),
      ),
    );
    await setInput('Provider alias', 'existing-fixture');
    expect(document.body.textContent).toContain('This alias already exists');
    expect(button('Save provider', document.body).disabled).toBe(true);

    await setInput('Provider alias', '  local-fixture  ');
    await setInput('Provider base URL', 'http://127.0.0.1:12345/v1');
    await setInput('Provider model IDs', ' local-a, , local-b ');
    await act(async () => button('Save provider', document.body).click());
    const request = transport.lastRequest('provider.add');
    expect(request).toEqual({
      requestId: expect.any(String),
      id: 'local-fixture',
      family: 'openai-compatible',
      baseUrl: 'http://127.0.0.1:12345/v1',
      models: ['local-a', 'local-b'],
    });
    await transport.reply('key.operation_result', { requestId: request.requestId, success: true });
    expect(button('Accounts', document.body).getAttribute('aria-selected')).toBe('true');
  });

  it('requires confirmation and a matching acknowledgement before refreshing accounts', async () => {
    const transport = createTransport();
    await act(async () =>
      root.render(<ProviderManager controller={transport.controller} onClose={vi.fn()} />),
    );
    expect(transport.send).toHaveBeenCalledWith('providers.saved');
    await transport.reply('providers.saved', {
      providers: [{ id: 'active-fixture' }, { id: 'old-fixture', type: 'local' }],
    });
    const dialog = document.querySelector('[role="dialog"]');
    if (!dialog) throw new Error('Provider manager dialog did not open');
    const [active, unused] = [...dialog.querySelectorAll('article.provider-account')];
    expect(button('Remove', active).disabled).toBe(true);
    await act(async () => button('Remove', unused).click());
    expect(transport.send).not.toHaveBeenCalledWith('provider.remove', expect.anything());
    await act(async () => button('Confirm removal', unused).click());
    const denied = transport.lastRequest('provider.remove');
    expect(denied.providerId).toBe('old-fixture');
    await transport.reply('key.operation_result', { requestId: 'unrelated', success: true });
    expect(button('Confirm removal', unused).disabled).toBe(true);
    expect(transport.send.mock.calls.filter(([type]) => type === 'providers.saved')).toHaveLength(
      1,
    );
    await transport.reply('key.operation_result', {
      requestId: denied.requestId,
      success: false,
      message: 'Fixture account is in use.',
    });
    expect(dialog.querySelector('[role="alert"]')?.textContent).toBe('Fixture account is in use.');
    expect(button('Confirm removal', unused).disabled).toBe(false);
    await act(async () => button('Confirm removal', unused).click());
    const request = transport.lastRequest('provider.remove');
    expect(request.requestId).not.toBe(denied.requestId);
    await transport.reply('key.operation_result', {
      requestId: request.requestId,
      success: true,
      message: 'Fixture account removed.',
    });
    expect(dialog.textContent).toContain('Fixture account removed.');
    expect(transport.send.mock.calls.filter(([type]) => type === 'providers.saved')).toHaveLength(
      2,
    );
    await transport.reply('providers.saved', { providers: [{ id: 'active-fixture' }] });
    expect(dialog.textContent).not.toContain('old-fixture');
  });

  it('reports a provider list timeout and clears the subscription on close', async () => {
    vi.useFakeTimers();
    const transport = createTransport();
    await act(async () =>
      root.render(<ProviderManager controller={transport.controller} onClose={vi.fn()} />),
    );
    expect(document.body.textContent).toContain('Loading saved providers');
    await act(async () => vi.advanceTimersByTimeAsync(10_000));
    expect(document.querySelector('[role="alert"]')?.textContent).toContain(
      'Provider list timed out',
    );
    await act(async () => root.render(null));
    expect(transport.listeners.size).toBe(0);
  });
});

describe('VibeUI memory browser', () => {
  it('shows the latest search page and inserts a detailed memory into the draft', async () => {
    vi.useFakeTimers();
    const transport = createTransport();
    const onUse = vi.fn();
    await act(async () =>
      root.render(<MemoryBrowser controller={transport.controller} onUse={onUse} />),
    );
    await act(async () => vi.advanceTimersByTimeAsync(300));
    const first = transport.lastRequest('memory.sage.listPage');
    expect(first).toMatchObject({
      query: '',
      statuses: ['active'],
      sessionId: 'workspace-fixture',
    });

    await setInput('Search memory', 'manifest');
    await act(async () => vi.advanceTimersByTimeAsync(300));
    const search = transport.lastRequest('memory.sage.listPage');
    expect(search.query).toBe('manifest');
    await transport.reply('memory.sage.listPage', {
      requestId: first.requestId,
      memories: [{ id: 'old', text: 'Unrelated older page' }],
      total: 1,
    });
    expect(container.textContent).not.toContain('Unrelated older page');
    const memory = {
      id: 'manifest-12',
      text: 'Manifest decision preview',
      kind: 'decision',
      status: 'active',
    };
    await transport.reply('memory.sage.listPage', {
      requestId: search.requestId,
      memories: [memory],
      total: 1,
    });
    const card = [
      ...container.querySelectorAll<HTMLButtonElement>('nav[aria-label="Memory records"] button'),
    ].find((candidate) => candidate.textContent?.includes(memory.text));
    if (!card) throw new Error('Expected the matching memory record');
    await act(async () => card.click());
    const detail = transport.lastRequest('memory.sage.get');
    expect(detail.id).toBe(memory.id);
    await transport.reply('memory.sage.get', {
      requestId: detail.requestId,
      memory: { ...memory, text: 'Keep manifests sorted for reproducible builds.' },
    });
    await act(async () => button('Relationships').click());
    const graph = transport.lastRequest('memory.sage.graph');
    expect(graph).toMatchObject({ query: 'mem:manifest-12', maxDepth: 1 });
    await transport.reply('memory.sage.graph', {
      requestId: graph.requestId,
      memories: [
        { id: 'related', text: 'Related manifest practice' },
        { id: 'indirect', text: 'Indirect manifest practice' },
      ],
      edges: [
        { from: 'mem:manifest-12', to: 'mem:related', relation: 'supports' },
        { from: 'mem:related', to: 'mem:indirect', relation: 'supports' },
        { from: 'mem:manifest-12', to: 'file:package.json', relation: 'source' },
      ],
    });
    expect(container.textContent).toContain('1 direct relationship');
    expect(container.textContent).toContain('Related manifest practice');
    expect(container.textContent).not.toContain('Indirect manifest practice');
    expect(container.textContent).toContain('Source connections · 1');
    await act(async () => button('Record').click());
    await act(async () => button('Use in message').click());
    expect(transport.prepareDraft).toHaveBeenCalledWith(
      'Please take this project knowledge into account:\n\nKeep manifests sorted for reproducible builds.',
    );
    expect(onUse).toHaveBeenCalledOnce();
  });

  it('keeps the record closed when an outstanding detail reply arrives after Back', async () => {
    vi.useFakeTimers();
    const transport = createTransport();
    await act(async () =>
      root.render(<MemoryBrowser controller={transport.controller} onUse={vi.fn()} />),
    );
    await act(async () => vi.advanceTimersByTimeAsync(300));
    const memory = { id: 'slow', text: 'Slow preview', status: 'active' };
    await transport.reply('memory.sage.listPage', {
      requestId: transport.lastRequest('memory.sage.listPage').requestId,
      memories: [memory],
      total: 1,
    });
    const card = container.querySelector<HTMLButtonElement>(
      'nav[aria-label="Memory records"] button',
    );
    if (!card) throw new Error('Expected the one seeded memory');
    await act(async () => card.click());
    const detail = transport.lastRequest('memory.sage.get');
    await act(async () => button('All memories').click());
    await transport.reply('memory.sage.get', {
      requestId: detail.requestId,
      memory: { ...memory, text: 'Delayed full record' },
    });
    expect(container.textContent).toContain('Slow preview');
    expect(container.textContent).not.toContain('Delayed full record');
    expect(container.textContent).not.toContain('Use in message');
    expect(transport.listeners.size).toBe(0);
  });
});
