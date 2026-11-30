/**
 * @vitest-environment jsdom
 */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import { AdrWorkspace } from '@wrongstack/project-surfaces/adr/AdrWorkspace';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The real frame mounts without a native engine: the host it builds is only the frame's context.
vi.mock('../src/desktop-surface-host', () => ({
  desktopSurfaceHost: () => ({ host: {}, attach: () => () => {}, send: () => {} }),
}));
vi.mock('../src/engine-stream', () => ({ backendStream: () => ({}) }));
vi.mock('../src/journal-tail', () => ({ journalTail: () => ({}) }));

import type { EngineHttp } from '../src/engine-http';
import type { EngineCommand } from '../src/engine-operations';
import { engineAdrClient, ProjectAdr } from '../src/ProjectAdr';
import { surfaceI18n } from '../src/surface-i18n';

const decision = {
  projectId: 'project-1',
  id: 'ADR-1',
  revision: 1,
  contentHash: 'a'.repeat(64),
  status: 'proposed',
  title: 'Provider boundary',
  context: 'Keep core independent.',
  decision: 'Use a provider port.',
  alternatives: ['Direct imports'],
  consequences: ['More interfaces'],
  constraints: ['No provider imports in core'],
  scope: ['packages/core'],
  revisitWhen: '',
  proposedBy: 'agent',
  createdAt: '2026-11-29T00:00:00Z',
  updatedAt: '2026-11-29T00:00:00Z',
};

const summary = {
  id: decision.id,
  title: decision.title,
  status: decision.status,
  revision: decision.revision,
  contentHash: decision.contentHash,
  createdAt: decision.createdAt,
  updatedAt: decision.updatedAt,
  scope: decision.scope,
};

type Call = { type: string; payload: Record<string, unknown> };

/** The project engine as the desktop reaches it: `command.run` with the `/adr` arguments. */
function harness() {
  const calls: Call[] = [];
  const command = vi.fn(async (type: string, payload: Record<string, unknown>) => {
    calls.push({ type, payload });
    const args = String(payload['args'] ?? '');
    if (args === 'summary-json')
      return {
        message: JSON.stringify({ projectId: 'project-1', pending: 1, total: 1, version: 'v1' }),
      };
    if (args.startsWith('list-json'))
      return { message: JSON.stringify({ total: 1, records: [summary], nextOffset: null }) };
    if (args.startsWith('show-json')) return { message: JSON.stringify(decision) };
    if (args.startsWith('review ')) return { message: 'Review saved.' };
    return { error: `Unexpected ADR command: ${args}` };
  }) as unknown as EngineCommand;
  return { command, calls };
}

let host: HTMLDivElement;
let root: Root | null = null;

beforeEach(async () => {
  await surfaceI18n.changeLanguage('en');
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  host.remove();
  root = null;
});

async function settle() {
  for (let i = 0; i < 5; i++) await act(async () => {});
}

async function render(command: EngineCommand | undefined) {
  const client = engineAdrClient(command, 'Engine not running');
  await act(async () =>
    root!.render(
      createElement(
        I18nextProvider,
        { i18n: surfaceI18n },
        createElement(AdrWorkspace, { client, scopeKey: 'project-1' }),
      ),
    ),
  );
  await settle();
}

function button(label: string): HTMLButtonElement | undefined {
  return [...host.querySelectorAll('button')].find((node) => node.textContent?.includes(label));
}

async function click(node: Element) {
  await act(async () => {
    node.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
  await settle();
}

async function typeReason(value: string) {
  const input = [...host.querySelectorAll('label')]
    .find((label) => label.textContent?.includes('Review reason'))
    ?.querySelector('textarea');
  expect(input).toBeTruthy();
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
    setter?.call(input, value);
    input?.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

describe('Desktop ADR register (shared surface on the project engine)', () => {
  it('lists pending proposals through the engine command and accepts the exact displayed revision', async () => {
    const { command, calls } = harness();
    await render(command);

    expect(calls.every((call) => call.type === 'command.run')).toBe(true);
    expect(calls.every((call) => call.payload['name'] === 'adr')).toBe(true);
    expect(host.textContent).toContain('Pending review: 1');
    expect(host.textContent).toContain(decision.title);
    await click(button(decision.title)!);

    expect(host.textContent).toContain('Accept this revision');
    expect(button('Accept this revision')!.disabled).toBe(true);
    await typeReason('Reviewed in Desktop');
    const accept = button('Accept this revision')!;
    expect(accept.disabled).toBe(false);
    await click(accept);

    const review = calls.find((call) => String(call.payload['args']).startsWith('review '));
    expect(review).toBeDefined();
    expect(JSON.parse(String(review!.payload['args']).slice('review '.length))).toMatchObject({
      projectId: decision.projectId,
      id: decision.id,
      revision: decision.revision,
      contentHash: decision.contentHash,
      action: 'accept',
      reason: 'Reviewed in Desktop',
    });
    expect(host.textContent).toContain('Review saved');
  });

  it('shows why the register is empty when the project engine is not running', async () => {
    await render(undefined);
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('Engine not running');
  });

  it('mounts the desktop page and keeps the open decision when the page re-renders with a new command', async () => {
    const { command, calls } = harness();
    const http = {} as EngineHttp;
    const page = (run: EngineCommand) =>
      createElement(ProjectAdr, { projectId: 'project-1', http, command: run });
    await act(async () => root!.render(page(command)));
    await settle();
    expect(host.querySelector('.ws-surfaces')).toBeTruthy();
    await click(button(decision.title)!);
    expect(host.textContent).toContain('Accept this revision');
    const lists = () =>
      calls.filter((call) => String(call.payload['args']).startsWith('list-json'));
    const before = lists().length;

    // The same props, then a new function object for the same engine: neither is a new project.
    await act(async () => root!.render(page(command)));
    await settle();
    const wrapped = ((...args: Parameters<EngineCommand>) => command(...args)) as EngineCommand;
    await act(async () => root!.render(page(wrapped)));
    await settle();

    expect(lists().length).toBe(before);
    expect(host.textContent).toContain('Accept this revision');
  });
});
