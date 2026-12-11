// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';

const sent: unknown[] = [];
vi.mock('../src/host', () => ({
  useSurfaceHost: () => ({ useConnected: () => true }),
  surfaceClient: () => ({ send: (msg: unknown) => sent.push(msg) }),
}));
vi.mock('../src/loom/LoomGraph', () => ({ LoomGraph: () => null }));

import { AcpDoctorPage, type AcpDoctorReport } from '../src/acp/index.js';
import { AdrWorkspace } from '../src/adr/AdrWorkspace.js';
import { LoomPipelinePane } from '../src/loom/LoomPipelinePane.js';

function setInputValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  setter.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

describe('project-surfaces isolation and stale-probe regressions', () => {
  it('F42: LoomPipelinePane clears allow capability grants when switching pipelines', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    const makePipe = (id: string) => ({
      ref: `user:${id}`,
      id,
      tier: 'user' as const,
      title: id,
      inputs: [{ name: 'msg', type: 'string' as const, required: false }],
      issues: [],
      graph: { entry: 's', nodes: [], edges: [] },
    });

    try {
      sent.length = 0;
      await act(async () =>
        root.render(
          <LoomPipelinePane
            pipeline={makePipe('a') as never}
            available
            trusted
            showRun
            onRun={() => {}}
          />,
        ),
      );
      const allowInput = container.querySelector<HTMLInputElement>(
        'input[placeholder="fs.write"]',
      )!;
      await act(async () => setInputValue(allowInput, 'fs.write'));

      await act(async () =>
        root.render(
          <LoomPipelinePane
            pipeline={makePipe('b') as never}
            available
            trusted
            showRun
            onRun={() => {}}
          />,
        ),
      );
      await act(async () => {
        container
          .querySelector('form')!
          .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      });

      const msg = sent[0] as { payload: { ref: string; allow?: string[] } };
      expect(msg.payload.ref).toBe('user:b');
      expect(msg.payload.allow ?? []).toEqual([]);
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('F43: AdrWorkspace discards editor form state when scopeKey changes', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    const adrA = {
      id: 'ADR-a',
      title: 'Project A Decision',
      status: 'proposed' as const,
      date: '2026-01-01',
      context: 'ctx A',
      decision: 'dec A',
      alternatives: [],
      consequences: ['cons A'],
      constraints: [],
      scope: [],
      links: [],
      checks: [],
      revision: 1,
      contentHash: 'hash-a',
      projectId: 'project-a',
      tags: [],
    };
    const makeClient = (records: (typeof adrA)[]) => ({
      run: vi.fn(async (cmd: string) => {
        if (cmd.startsWith('list-json')) {
          return JSON.stringify({
            records: records.map((r) => ({
              id: r.id,
              title: r.title,
              status: r.status,
              date: r.date,
              tags: r.tags,
              revision: r.revision,
              contentHash: r.contentHash,
            })),
            total: records.length,
            nextOffset: null,
          });
        }
        if (cmd.startsWith('summary-json'))
          return JSON.stringify({ total: records.length, pending: 0 });
        if (cmd.startsWith('show')) return JSON.stringify(records[0]);
        return JSON.stringify({});
      }),
    });

    try {
      await act(async () =>
        root.render(<AdrWorkspace client={makeClient([adrA]) as never} scopeKey="project-a" />),
      );
      await act(async () => {
        for (let i = 0; i < 6; i++) await Promise.resolve();
      });

      const rowBtn = Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Project A Decision'),
      )!;
      await act(async () => rowBtn.click());
      await act(async () => {
        for (let i = 0; i < 6; i++) await Promise.resolve();
      });

      const editBtn = Array.from(container.querySelectorAll('button')).find((b) =>
        /revise|edit/i.test(b.textContent ?? ''),
      )!;
      await act(async () => editBtn.click());
      expect(container.querySelector('form')).not.toBeNull();

      await act(async () =>
        root.render(<AdrWorkspace client={makeClient([]) as never} scopeKey="project-b" />),
      );
      await act(async () => {
        for (let i = 0; i < 6; i++) await Promise.resolve();
      });
      expect(container.querySelector('form')).toBeNull();
      expect(container.textContent ?? '').not.toContain('Project A Decision');
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('F44: AcpDoctorPage probeOne merges into the latest report instead of clobbering a fresher sync', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    const makeReport = (
      copilotStatus: 'needs-login' | 'ready',
      claudeMs = 42,
    ): AcpDoctorReport => ({
      checkedAt: '2026-12-09T10:00:00Z',
      environment: {
        platform: 'win32',
        launchers: { npx: 'npx', npm: 'npm', uvx: 'uvx', uv: 'uv', bun: 'bun' },
        registry: {
          synced: true,
          fetchedAt: '2026-12-09T10:00:00Z',
          ageHours: 0,
          stale: false,
          agentCount: 2,
        },
      },
      agents: [
        {
          id: 'claude-code',
          displayName: 'Claude Code',
          vendor: 'anthropic',
          status: 'ready',
          health: 'healthy',
          installed: true,
          configured: false,
          authStatus: 'authenticated',
          authSource: 'local credentials',
          binaryPath: 'claude',
          launchCommand: 'claude',
          loginCommand: 'claude login',
          docs: 'https://docs.anthropic.com',
          profile: {
            mcpInjection: 'acp-session-new',
            systemPromptChannel: 'meta-system-prompt-append',
            bridgeByDefault: true,
          },
          checks: [],
          probe: { ok: true, ms: claudeMs, capabilities: ['load'] },
        },
        {
          id: 'copilot',
          displayName: 'GitHub Copilot',
          vendor: 'github',
          status: copilotStatus,
          health: copilotStatus === 'ready' ? 'healthy' : 'warning',
          installed: true,
          configured: false,
          authStatus: copilotStatus === 'ready' ? 'authenticated' : 'unauthenticated',
          binaryPath: 'copilot',
          launchCommand: 'copilot',
          loginCommand: 'copilot login',
          docs: 'https://github.com',
          profile: {
            mcpInjection: 'copilot-temp-json',
            systemPromptChannel: 'first-turn-context-block',
            bridgeByDefault: true,
          },
          checks: [],
          ...(copilotStatus === 'needs-login'
            ? { nextAction: { kind: 'login', label: 'Sign in', command: 'copilot login' } }
            : {}),
        },
      ] as never,
      summary: {
        total: 2,
        installed: 2,
        healthy: copilotStatus === 'ready' ? 2 : 1,
        needsAttention: copilotStatus === 'ready' ? 0 : 1,
        missing: 0,
      } as never,
    });

    const probeGate = deferred<AcpDoctorReport>();
    const http = vi.fn(async (url: string) => {
      if (url.includes('probe=1&agents=claude-code')) return probeGate.promise;
      if (url.includes('sync=1')) return makeReport('ready', 42);
      return makeReport('needs-login', 42);
    });

    try {
      await act(async () => root.render(<AcpDoctorPage http={http as never} />));
      await act(async () => {
        for (let i = 0; i < 6; i++) await Promise.resolve();
      });

      const probeBtn = Array.from(container.querySelectorAll('button')).find((b) =>
        /testHandshake|Test Handshake/i.test((b.textContent ?? '').trim()),
      )!;
      await act(async () => probeBtn.click());

      const syncBtn = Array.from(container.querySelectorAll('button')).find((b) =>
        /quickCheckSync|Quick Check/i.test(b.textContent ?? ''),
      )!;
      await act(async () => syncBtn.click());
      await act(async () => {
        for (let i = 0; i < 6; i++) await Promise.resolve();
      });

      await act(async () => {
        probeGate.resolve(makeReport('needs-login', 99));
        for (let i = 0; i < 6; i++) await Promise.resolve();
      });

      const hasLogin = Array.from(container.querySelectorAll('button')).some((b) =>
        /signInTerminal|Sign in in Terminal/i.test(b.textContent ?? ''),
      );
      expect(hasLogin).toBe(false);
      expect(container.textContent ?? '').toContain('99');
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });
});
