// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type SurfaceHost, SurfaceHostProvider, setDefaultSurfaceHost } from '../src/host';
import { type ItemDraft, useItemDraft } from '../src/loom/loom-draft';
import { applyLoomFrame, resetLoomStore } from '../src/loom/loom-store';
import { type QuotaSnapshot, useProviderQuotaStore } from '../src/providers/provider-quota-store';
import { quotaLevel, worstWindow } from '../src/providers/quota-model';
import { useQuotaFeed } from '../src/providers/use-quota-feed';

afterEach(() => {
  resetLoomStore();
});

describe('Wave 14 project-surfaces regressions (F1236-F1238)', () => {
  it('F1236: worstWindow ignores non-finite usedPercent values', () => {
    const meters: QuotaSnapshot[] = [
      {
        providerId: 'codex',
        meterId: 'm1',
        capturedAt: 1,
        windows: [
          { id: 'w-nan', usedPercent: Number.NaN },
          { id: 'w-crit', usedPercent: 95 },
        ],
      } as QuotaSnapshot,
    ];
    const best = worstWindow(meters);
    expect(best?.window.id).toBe('w-crit');
    expect(quotaLevel(best!.window.usedPercent, best!.reached)).toBe('critical');
  });

  it('F1237: useItemDraft clears in-flight saveToken on item switch and resets on create switch', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const sent: Array<{ type: string; payload?: Record<string, unknown> }> = [];
    setDefaultSurfaceHost({
      getClient: () => ({
        on: () => () => {},
        findMemoriesForFile: () => {},
        send: (msg: { type: string; payload?: Record<string, unknown> }) => sent.push(msg),
      }),
    } as unknown as SurfaceHost);

    let latest!: ItemDraft;
    function Harness({
      open,
    }: {
      open: { ref: string } | { create: { tier: 'user' | 'project'; id: string; text: string } };
    }) {
      latest = useItemDraft('pipeline', open);
      return null;
    }

    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(<Harness open={{ ref: 'user:alpha' }} />);
      });
      const tokA = sent.find((m) => m.type === 'loom.item.get')?.payload?.token as string;
      await act(async () => {
        applyLoomFrame({
          type: 'loom.item',
          payload: {
            token: tokA,
            kind: 'pipeline',
            ref: 'user:alpha',
            tier: 'user',
            id: 'alpha',
            text: 'name: alpha\n',
            hash: 'hash-a0',
            editable: true,
          },
        });
      });
      await act(async () => {
        latest.setText('name: alpha-v2\n');
      });
      sent.length = 0;
      await act(async () => {
        latest.save();
      });
      const staleSaveToken = sent.find((m) => m.type === 'loom.item.save')?.payload
        ?.token as string;

      sent.length = 0;
      await act(async () => {
        root.render(<Harness open={{ ref: 'project:beta' }} />);
      });
      const tokB = sent.find((m) => m.type === 'loom.item.get')?.payload?.token as string;
      await act(async () => {
        applyLoomFrame({
          type: 'loom.item',
          payload: {
            token: tokB,
            kind: 'pipeline',
            ref: 'project:beta',
            tier: 'project',
            id: 'beta',
            text: 'name: beta\n',
            hash: 'hash-b0',
            editable: true,
          },
        });
      });
      await act(async () => {
        applyLoomFrame({
          type: 'loom.result',
          payload: {
            token: staleSaveToken,
            action: 'save',
            ok: true,
            hash: 'hash-a1',
            ref: 'user:alpha',
            message: 'saved',
          },
        });
      });

      expect(latest.id).toBe('beta');
      expect(latest.tier).toBe('project');
      expect(latest.base).toBe('hash-b0');
      expect(latest.dirty).toBe(false);

      await act(async () => {
        root.render(
          <Harness open={{ create: { tier: 'user', id: 'fresh', text: 'name: fresh\n' } }} />,
        );
      });
      expect(latest.id).toBe('fresh');
      expect(latest.base).toBe('new');
      expect(latest.text).toBe('name: fresh\n');
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('F1238: useQuotaFeed clears refreshing when wsConnected drops mid-refresh', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const fakeClient = { on: () => () => {}, findMemoriesForFile: () => {}, send: () => {} };
    const makeHost = (connected: boolean): SurfaceHost =>
      ({
        useClient: () => fakeClient,
        useConnected: () => connected,
        getClient: () => fakeClient,
        providers: { useClient: () => fakeClient, useConnected: () => connected },
      }) as unknown as SurfaceHost;

    let refreshing = false;
    function Harness() {
      refreshing = useQuotaFeed().refreshing;
      return null;
    }

    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(
          <SurfaceHostProvider host={makeHost(true)}>
            <Harness />
          </SurfaceHostProvider>,
        );
      });
      expect(refreshing).toBe(true);

      await act(async () => {
        root.render(
          <SurfaceHostProvider host={makeHost(false)}>
            <Harness />
          </SurfaceHostProvider>,
        );
      });
      expect(refreshing).toBe(false);
      void useProviderQuotaStore;
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });
});
