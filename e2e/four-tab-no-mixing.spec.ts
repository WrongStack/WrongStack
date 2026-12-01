import { expect, type Page, type WebSocket as PlaywrightWebSocket } from '@playwright/test';
import { closeStartupTab } from './helpers/session-tabs';
import { sidePanel } from './helpers/side-panel';
import { test } from './helpers/standalone-webui';

/**
 * The four-tab no-mixing proof — the last missing piece of the session
 * isolation guarantee.
 *
 * Four sessions, each seeded with uniquely-tagged transcript messages, are
 * opened as four WebUI session tabs in ONE browser page — which means ONE
 * WebSocket socket carries all four sessions' replay streams interleaved
 * with every other frame. For every tab we then assert:
 *
 *   - every OWN marker is rendered in the transcript (positive), and
 *   - EVERY other session's markers appear NOWHERE in the DOM
 *     (4 tabs × 3 foreigners × 8 markers = 96 negative assertions — the
 *     all-pairs matrix).
 *
 * Plus structural evidence captured from the wire: exactly one socket for
 * all four tabs, and replay frames for all four sessions observed on it.
 *
 * Streams without an LLM: each tab's opening `session.resume` triggers a
 * server-side replay burst of that session's journal (up to the replay cap)
 * — session-tagged frames delivered over the shared socket while the other
 * tabs' UI traffic flows. Seeding goes through `DefaultSessionStore.create`
 * + writer appends (NOT raw file drops: the store's list() is index-driven
 * with tombstone semantics, and only `create()` writes the durable
 * `{action:'create'}` row that makes a session discoverable).
 *
 * Each test seeds its own project and starts a cold standalone WebUI.
 */

const NAMES = ['ALPHA', 'BRAVO', 'CHARLIE', 'DELTA'] as const;
type Name = (typeof NAMES)[number];

const MARKER_COUNT = 8;
const marker = (name: Name, i: number): string => `E2E4T-${name}-${String(i + 1).padStart(2, '0')}`;
const sessionIdFor = (name: Name): string => `sess_e2e4t_${name.toLowerCase()}`;
const titleFor = (name: Name): string => `E2E4T ${name}`;

function transcriptSeeds() {
  return NAMES.map((name) => ({
    id: sessionIdFor(name),
    title: titleFor(name),
    prompts: Array.from(
      { length: MARKER_COUNT },
      (_, i) =>
        `E2E4T ${name} fixture ${i + 1}/${MARKER_COUNT}. Padding so the unique stream marker sits beyond the History title truncation: ${marker(name, i)}`,
    ),
  }));
}

async function tabTitles(page: Page): Promise<string[]> {
  return page
    .getByRole('tablist', { name: 'Open session tabs' })
    .getByRole('tab')
    .evaluateAll((els) => els.map((el) => el.getAttribute('title') ?? ''));
}

function sessionFromTitle(title: string): string | undefined {
  return title.split('\n')[2]?.trim() || undefined;
}

async function openTabIds(page: Page): Promise<string[]> {
  const ids = (await tabTitles(page)).map(sessionFromTitle).filter(Boolean) as string[];
  return ids;
}

async function switchToSession(page: Page, sessionId: string): Promise<void> {
  const titles = await tabTitles(page);
  const slot = titles.findIndex((t) => sessionFromTitle(t) === sessionId);
  if (slot === -1) {
    throw new Error(`no tab holds session ${sessionId}; strip holds: ${titles.join(' | ')}`);
  }
  const tab = page.getByRole('tablist', { name: 'Open session tabs' }).getByRole('tab').nth(slot);
  await tab.click();
  await expect(tab).toHaveAttribute('aria-selected', 'true', { timeout: 20_000 });
}

async function openFixtureTab(page: Page, name: Name): Promise<void> {
  await sidePanel(page)
    .getByRole('button', { name: new RegExp(titleFor(name)) })
    .click();
  await expect(page.getByText(marker(name, MARKER_COUNT - 1))).toBeVisible({ timeout: 20_000 });
}

test.describe('four-tab no-mixing', () => {
  // The transcript virtualizes: only messages near the viewport stay mounted
  // (run 10's DOM scan showed exactly the newest 3 of 8 at 720px). A tall
  // viewport mounts all eight fixture bubbles so every own-marker assertion
  // is checkable without coupling the spec to the virtualizer's window.
  test.use({ viewport: { width: 1280, height: 2400 } });

  test('four tabs on one socket render only their own uniquely-tagged streams', async ({
    page,
    webui,
  }) => {
    test.setTimeout(150_000);

    // ── Wire capture: register BEFORE any navigation so the first socket,
    // and every replay frame on it, is recorded.
    const replayFrames: Array<{
      socket: PlaywrightWebSocket;
      sessionId: string;
    }> = [];
    page.on('websocket', (ws) => {
      ws.on('framereceived', (frame) => {
        try {
          const msg = JSON.parse(String(frame.payload ?? '{}')) as {
            payload?: { sessionId?: string; replayMessages?: unknown[] };
          };
          if (Array.isArray(msg.payload?.replayMessages) && msg.payload?.sessionId) {
            replayFrames.push({
              socket: ws,
              sessionId: msg.payload.sessionId,
            });
          }
        } catch {
          // non-JSON frame
        }
      });
    });

    // ── Seed + cold server: the fixture sessions must come from the store ──
    await webui.seedSessions(transcriptSeeds());
    const origin = await webui.start();

    await webui.open(page, origin);
    await page.locator('textarea').first().waitFor({ timeout: 20_000 });

    for (const [index, name] of NAMES.entries()) {
      if (index > 0) await closeStartupTab(page);
      await openFixtureTab(page, name);
    }
    const stripIds = await openTabIds(page);
    expect(new Set(stripIds).size, 'exactly the four fixture tabs').toBe(4);
    for (const name of NAMES) {
      expect(stripIds).toContain(sessionIdFor(name));
    }

    // ── Wire evidence: every session's replay arrived over ONE SAME socket ──
    // Total socket COUNT is a brittle proxy — auxiliary control connections
    // are legitimate. The property that matters: all four sessions' streams
    // demultiplexed over a single shared connection, and that connection is
    // still live at proof time.
    const replaySockets = new Set(replayFrames.map((f) => f.socket));
    expect(replaySockets.size, 'all four sessions replayed over one shared socket').toBe(1);
    const sharedSocket = [...replaySockets][0];
    expect(Boolean(sharedSocket && !sharedSocket.isClosed()), 'shared socket is live').toBe(true);
    const replayedSessions = new Set(replayFrames.map((f) => f.sessionId));
    for (const name of NAMES) {
      expect(replayedSessions, `replay observed for ${name}`).toContain(sessionIdFor(name));
    }
    // ── The all-pairs matrix: for each tab, own markers present, every
    // foreign marker absent from the ENTIRE DOM ──
    for (const selfName of NAMES) {
      await switchToSession(page, sessionIdFor(selfName));
      for (let i = 0; i < MARKER_COUNT; i++) {
        await expect(page.getByText(marker(selfName, i))).toBeVisible({ timeout: 20_000 });
      }
      for (const otherName of NAMES) {
        if (otherName === selfName) continue;
        for (let i = 0; i < MARKER_COUNT; i++) {
          await expect(page.getByText(marker(otherName, i))).toHaveCount(0);
        }
      }
    }

    // ── Round trip: the matrix survives a full switching cycle ──
    await switchToSession(page, sessionIdFor('ALPHA'));
    await expect(page.getByText(marker('ALPHA', 1))).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(marker('DELTA', 1))).toHaveCount(0);
    // marker(i) renders i+1 (e.g. 7 -> 'E2E4T-CHARLIE-08'); indices >= 8 are
    // never seeded, so asserting on them would be vacuously true.
    await expect(page.getByText(marker('CHARLIE', 7))).toHaveCount(0);
  });
});
