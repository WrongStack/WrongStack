/**
 * @vitest-environment jsdom
 */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AcpClientsPage, AcpDoctorPage, type AcpDoctorReport } from '../src/acp/index.js';

let root: Root | null = null;
let container: HTMLDivElement | null = null;

async function mount(element: React.ReactElement): Promise<HTMLDivElement> {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root!.render(element);
  });
  return container;
}

afterEach(async () => {
  if (root) {
    await act(async () => {
      root!.unmount();
    });
    root = null;
  }
  container?.remove();
  container = null;
});

function fixtureReport(probed = false): AcpDoctorReport {
  return {
    checkedAt: '2026-12-06T16:00:00Z',
    environment: {
      platform: 'win32',
      launchers: {
        npx: 'C:\\npm\\npx.cmd',
        npm: 'C:\\npm\\npm.cmd',
        uvx: 'C:\\local\\uvx.exe',
        uv: 'C:\\local\\uv.exe',
        bun: 'C:\\bun\\bun.exe',
      },
      registry: {
        synced: true,
        fetchedAt: '2026-12-06T15:50:00Z',
        ageHours: 0.2,
        stale: false,
        agentCount: 45,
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
        binaryPath: 'C:\\Users\\test\\.local\\bin\\claude.exe',
        launchCommand: 'npx -y @agentclientprotocol/claude-agent-acp',
        loginCommand: 'claude login',
        docs: 'https://docs.anthropic.com',
        profile: {
          mcpInjection: 'acp-session-new',
          systemPromptChannel: 'meta-system-prompt-append',
          bridgeByDefault: true,
        },
        ...(probed
          ? { probe: { ok: true, ms: 420, capabilities: ['load', 'resume', 'steer'] } }
          : {}),
        checks: [
          { name: 'binary', severity: 'ok', message: 'Found at claude.exe' },
          { name: 'auth', severity: 'ok', message: 'Logged in' },
        ],
      },
      {
        id: 'copilot',
        displayName: 'GitHub Copilot CLI',
        vendor: 'github',
        status: 'needs-login',
        health: 'warning',
        installed: true,
        configured: false,
        authStatus: 'unauthenticated',
        binaryPath: 'C:\\npm\\copilot.cmd',
        launchCommand: 'npx -y @github/copilot --acp',
        loginCommand: 'copilot login',
        docs: 'https://github.com/features/copilot/cli',
        profile: {
          mcpInjection: 'copilot-temp-json',
          systemPromptChannel: 'first-turn-context-block',
          bridgeByDefault: true,
        },
        checks: [
          { name: 'binary', severity: 'ok', message: 'Found at copilot.cmd' },
          { name: 'auth', severity: 'warn', message: 'Not logged in', fix: 'copilot login' },
        ],
        nextAction: { kind: 'login', label: 'Sign in', command: 'copilot login' },
      },
      {
        id: 'cline',
        displayName: 'Cline',
        vendor: 'community',
        status: 'not-installed',
        health: 'not-installed',
        installed: false,
        configured: false,
        authStatus: 'unauthenticated',
        install: { method: 'npm', hint: 'npm install -g cline' },
        docs: 'https://github.com/cline/cline',
        profile: {
          mcpInjection: 'acp-session-new',
          systemPromptChannel: 'first-turn-context-block',
          bridgeByDefault: true,
        },
        checks: [{ name: 'binary', severity: 'warn', message: 'CLI binary not found' }],
        nextAction: { kind: 'install', label: 'Install Cline', command: 'npm install -g cline' },
      },
    ],
    summary: {
      total: 3,
      installed: 2,
      ready: 1,
      needsLogin: 1,
      notInstalled: 1,
      healthy: 1,
      warnings: 1,
      errors: 0,
      probed: probed ? 2 : 0,
    },
  };
}

function findButton(el: HTMLElement, match: RegExp): HTMLButtonElement {
  const btn = Array.from(el.querySelectorAll('button')).find((b) =>
    match.test(b.textContent ?? ''),
  );
  if (!btn) throw new Error(`Button matching ${match} not found`);
  return btn;
}

describe('AcpClientsPage', () => {
  it('keeps the filtered agent list when returning from external client setup', async () => {
    const el = await mount(
      <AcpClientsPage
        http={async (path) => (path.endsWith('acp-doctor') ? fixtureReport() : {})}
      />,
    );
    await act(async () => findButton(el, /^Ready/i).click());
    expect(el.textContent).not.toContain('GitHub Copilot CLI');
    await act(async () => findButton(el, /Use WrongStack in Other Clients/i).click());
    await act(async () => findButton(el, /^ACP Agents/i).click());
    expect(findButton(el, /^Ready/i).getAttribute('aria-selected')).toBe('true');
    expect(el.textContent).not.toContain('GitHub Copilot CLI');
  });

  it('hides just the selected ACP agent and keeps its settings card available to restore it', async () => {
    const http = vi.fn(async (path: string) =>
      path.endsWith('acp-doctor') ? fixtureReport() : {},
    );
    const original = ['openai/claude-code', 'acp/copilot'];
    const change = vi.fn();
    const page = (refs: string[]) => (
      <AcpClientsPage http={http} visibility={{ disabledModels: refs, onChange: change }} />
    );
    const el = await mount(page(original));
    const card = Array.from(el.querySelectorAll('article')).find((item) =>
      item.textContent?.includes('Claude Code'),
    );
    if (!card) throw new Error('Missing Claude Code card');
    await act(async () => findButton(card, /disable ACP client/i).click());
    expect(change).toHaveBeenCalledWith([...original, 'acp/claude-code']);
    await act(async () => root?.render(page([...original, 'ACP/Claude-Code', 'acp claude-code'])));
    await act(async () => findButton(card, /enable ACP client/i).click());
    expect(change).toHaveBeenLastCalledWith(original);
    expect(http).toHaveBeenCalledTimes(3);
  });

  it('renders inventory, filters by tab, probes an agent, installs missing, and saves ACP config', async () => {
    const http = vi.fn(async (resource: string, method = 'GET', body?: unknown) => {
      if (resource.startsWith('/api/desktop/acp-doctor') && resource.includes('probe=1')) {
        const rep = fixtureReport(true);
        return { ...rep, agents: rep.agents.filter((a) => a.id === 'claude-code') };
      }
      if (resource.startsWith('/api/desktop/acp-doctor')) return fixtureReport(false);
      if (resource === '/api/desktop/acp-config' && method === 'GET') {
        return { profile: 'default', acp: { leader: { sideModel: 'openai/gpt-4.1-mini' } } };
      }
      if (resource === '/api/desktop/acp-config' && method === 'POST') {
        return { ok: true, profile: 'default', acp: (body as { acp: unknown }).acp };
      }
      if (resource === '/api/desktop/acp-agents/install' && method === 'POST') {
        return { ok: true, id: 'cline', entry: { id: 'cline', displayName: 'Cline' } };
      }
      if (resource === '/api/desktop/acp-agents/login' && method === 'POST') {
        return { ok: true, id: 'copilot', message: 'Opened terminal for GitHub Copilot CLI.' };
      }
      return {};
    });

    const el = await mount(<AcpClientsPage http={http} />);

    expect(el.textContent).toContain('Claude Code');
    expect(el.textContent).toContain('GitHub Copilot CLI');
    expect(el.textContent).toContain('copilot login');

    // Test handshake on Claude Code
    await act(async () => {
      findButton(el, /Test Handshake/i).click();
    });
    expect(el.textContent).toContain('OK · 420ms');

    // Launch terminal login for Copilot
    await act(async () => {
      findButton(el, /Sign in in Terminal/i).click();
    });
    expect(http).toHaveBeenCalledWith('/api/desktop/acp-agents/login', 'POST', { id: 'copilot' });

    // Switch to Installable tab and install Cline
    await act(async () => {
      findButton(el, /Installable/i).click();
    });
    const cards = Array.from(el.querySelectorAll('article.ws-acp-card'));
    expect(cards).toHaveLength(1);
    expect(cards[0]?.textContent).toContain('Cline');

    await act(async () => {
      findButton(el, /^\s*Install\s*$/i).click();
    });
    expect(http).toHaveBeenCalledWith('/api/desktop/acp-agents/install', 'POST', { id: 'cline' });

    // Save global ACP config
    await act(async () => {
      findButton(el, /Save ACP Config/i).click();
    });
    expect(http).toHaveBeenCalledWith(
      '/api/desktop/acp-config',
      'POST',
      expect.objectContaining({ acp: expect.any(Object) }),
    );
  });
});

describe('AcpDoctorPage', () => {
  it('renders environment health and runs live handshake probes', async () => {
    const http = vi.fn(async (resource: string) => {
      if (resource.includes('probe=1')) return fixtureReport(true);
      return fixtureReport(false);
    });

    const el = await mount(<AcpDoctorPage http={http} />);

    expect(el.textContent).toContain('Claude Code');
    expect(el.textContent).toContain('Registry: 45 agents');

    await act(async () => {
      findButton(el, /Probe All Handshakes/i).click();
    });
    expect(el.textContent).toContain('Handshake: OK · 420ms');
    expect(el.textContent).toContain('steer');
  });
});
