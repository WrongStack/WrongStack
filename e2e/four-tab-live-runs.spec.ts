import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { sidePanel } from './helpers/side-panel';
import { test } from './helpers/standalone-webui';

/**
 * The four-tab LIVE-RUNS proof — the runtime counterpart of
 * `four-tab-no-mixing.spec.ts` (which proves replay isolation). Here four
 * sessions each START A REAL RUN (agent → LLM → streamed reply → usage
 * accounting) while all four tabs sit on ONE page over ONE WebSocket:
 *
 *   1. a local OpenAI-compatible provider serves the four fixture models;
 *   2. three seeded tabs are opened beside the startup session;
 *   3. the provider holds every response until all four requests arrive;
 *   4. the isolation matrix: per tab — own transcript markers visible,
 *      every foreign marker absent from the whole DOM, the header's
 *      provider/model chip shows THIS session's model only, and the tab
 *      strip shows THIS session's token total (stub usage is per-model:
 *      1.1k / 2.2k / 3.3k / 4.4k — four distinct counters);
 *   5. a second switch cycle re-asserts persistence (nothing was parked,
 *      lost, or swapped by the round trip).
 *
 * Runs against an isolated standalone WebUI with a loopback provider.
 */

const NAMES = ['ALPHA', 'BRAVO', 'CHARLIE', 'DELTA'] as const;
type Name = (typeof NAMES)[number];

const PROVIDER_ID = 'e2e-lr-stub';
const modelFor = (name: Name): string => `e2elr-${name.toLowerCase()}`;
const seededSessionIdFor = (name: Name): string => `sess_e2elr_${name.toLowerCase()}`;

/** Seed-marker count per session (keep replay light; the run adds the rest). */
const SEED_COUNT = 2;
const seedMarker = (name: Name): string => `E2ELR-SEED-${name}`;
/** The run prompt's unique marker — sits >60 chars in, past any title cut. */
const runMarker = (name: Name): string => `E2ELR-RUN-${name}`;
const replyMarker = (name: Name): string => `E2ELR-REPLY-${name}`;

/** Per-model stub usage → four distinct token totals on the tab strip. */
const PROMPT_TOKENS: Record<Name, number> = {
  ALPHA: 1000,
  BRAVO: 2000,
  CHARLIE: 3000,
  DELTA: 4000,
};
const COMPLETION_TOKENS: Record<Name, number> = {
  ALPHA: 111,
  BRAVO: 222,
  CHARLIE: 333,
  DELTA: 444,
};
/** formatTokens(1111..4444) → '1.1k'..'4.4k' (SessionTabBar/summaries.ts). */
const TOK_LABEL: Record<Name, string> = {
  ALPHA: '1.1k tok',
  BRAVO: '2.2k tok',
  CHARLIE: '3.3k tok',
  DELTA: '4.4k tok',
};

const RUN_PROMPT = (name: Name): string =>
  `Run task for session ${name}: please echo the exact marker token ${runMarker(
    name,
  )} back to me and confirm the model in use.`;

// ── Stub provider (OpenAI-compatible, on an ephemeral loopback port) ───────

interface StubHandle {
  port: number;
  close: () => Promise<void>;
  releaseReplies: () => void;
  /** chat/completions requests seen, in order (for wire-evidence logging). */
  requests: Array<{ model: string; at: number }>;
}

async function startStubProvider(): Promise<StubHandle> {
  const requests: StubHandle['requests'] = [];
  const replies = Promise.withResolvers<void>();
  const server = http.createServer((req, res) => {
    const url = req.url ?? '';
    if (req.method === 'GET' && url.endsWith('/models')) {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          object: 'list',
          data: NAMES.map((n) => ({ id: modelFor(n), object: 'model' })),
        }),
      );
      return;
    }
    if (req.method === 'POST' && url.endsWith('/chat/completions')) {
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => {
        let body: { model?: string; messages?: Array<{ content?: unknown }> } = {};
        try {
          body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        } catch {
          // fall through with defaults
        }
        const model = typeof body.model === 'string' ? body.model : 'unknown';
        const name = NAMES.find((n) => model === modelFor(n)) ?? ('ALPHA' as Name);

        const lastText = [...(body.messages ?? [])]
          .reverse()
          .map((m) =>
            typeof m.content === 'string'
              ? m.content
              : Array.isArray(m.content)
                ? m.content
                    .map((p) =>
                      p && typeof p === 'object' && 'text' in p
                        ? String((p as { text?: unknown }).text ?? '')
                        : '',
                    )
                    .join(' ')
                : '',
          )
          .find((t) => t.includes(runMarker(name)));
        // Marker-gated reply: readiness probes (no marker in the prompt)
        // must not produce E2ELR markers or usage — they would satisfy the
        // isolation assertions and shift the token counters this spec
        // asserts exact values for.
        const isRealPrompt = Boolean(lastText);
        if (isRealPrompt) requests.push({ model, at: Date.now() });
        const echoed = lastText?.match(new RegExp(runMarker(name)))?.[0] ?? '';
        const reply = isRealPrompt
          ? `${replyMarker(name)} acknowledged ${echoed} on model ${model}`
          : 'probe acknowledged';

        res.writeHead(200, {
          'content-type': 'text/event-stream',
          'cache-control': 'no-cache',
        });
        const ready = isRealPrompt ? replies.promise : Promise.resolve();
        void ready.then(() => {
          if (res.destroyed) return;
          const mid = Math.floor(reply.length / 2);
          for (const piece of [reply.slice(0, mid), reply.slice(mid)]) {
            res.write(
              `data: ${JSON.stringify({
                id: `chatcmpl-e2elr-${name}`,
                object: 'chat.completion.chunk',
                choices: [{ index: 0, delta: { content: piece }, finish_reason: null }],
              })}\n\n`,
            );
          }
          res.write(
            `data: ${JSON.stringify({
              id: `chatcmpl-e2elr-${name}`,
              object: 'chat.completion.chunk',
              choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
              usage: isRealPrompt
                ? {
                    prompt_tokens: PROMPT_TOKENS[name],
                    completion_tokens: COMPLETION_TOKENS[name],
                  }
                : { prompt_tokens: 0, completion_tokens: 0 },
            })}\n\n`,
          );
          res.write('data: [DONE]\n\n');
          res.end();
        });
      });
      return;
    }
    res.writeHead(404, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: { message: `no route ${url}` } }));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  return {
    port,
    releaseReplies: () => replies.resolve(),
    requests,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
        replies.resolve();
      }),
  };
}

// ── Tab strip helpers (from four-tab spec) ─────────────────────────────────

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

async function tabStrip(page: Page) {
  return page.getByRole('tablist', { name: 'Open session tabs' });
}

async function switchToSession(page: Page, sessionId: string): Promise<void> {
  const titles = await tabTitles(page);
  const slot = titles.findIndex((t) => sessionFromTitle(t) === sessionId);
  if (slot === -1) {
    throw new Error(`no tab holds session ${sessionId}; strip holds: ${titles.join(' | ')}`);
  }
  const tab = (await tabStrip(page)).getByRole('tab').nth(slot);
  await tab.click();
  await expect(tab).toHaveAttribute('aria-selected', 'true', { timeout: 20_000 });
}

async function openFixtureTab(page: Page, name: Name): Promise<void> {
  await sidePanel(page)
    .getByRole('button', { name: new RegExp(`E2ELR ${name} fixture`) })
    .click();
  await expect(page.getByText(seedMarker(name)).first()).toBeVisible({ timeout: 20_000 });
}

async function selectFixtureModel(page: Page, name: Name): Promise<void> {
  const model = modelFor(name);
  const chip = page.getByTestId('composer-model-chip');
  if ((await chip.textContent())?.includes(model)) return;
  await chip.click();
  const picker = page.getByTestId('composer-model-popover');
  const provider = picker.getByRole('button', { name: new RegExp(`^${PROVIDER_ID}`) });
  await expect(provider).toBeVisible();
  if ((await provider.getAttribute('aria-expanded')) !== 'true') await provider.click();
  await picker.getByRole('button', { name: new RegExp(`^${model}\\b`) }).click();
  await expect(chip).toContainText(model);
  await expect(picker).toBeHidden();
}

async function expectUsageMap(page: Page, sessionIdFor: (name: Name) => string): Promise<void> {
  const trigger = page.getByTitle('What is in each tab');
  await expect(trigger).toContainText('4/4');
  await trigger.click();
  const map = page.getByRole('menu');
  for (const name of NAMES) {
    const card = map.getByRole('button').filter({ hasText: sessionIdFor(name) });
    await expect(card).toContainText(TOK_LABEL[name]);
    for (const other of NAMES) {
      if (other !== name) await expect(card).not.toContainText(TOK_LABEL[other]);
    }
  }
  await page.keyboard.press('Escape');
  await expect(map).toBeHidden();
}

test.describe('four-tab live runs', () => {
  // Tall viewport: the transcript virtualizes, and every marker assertion
  // must find its bubble mounted (same constraint as four-tab-no-mixing).
  test.use({ viewport: { width: 1280, height: 2400 } });

  test('four concurrent runs stay on their own tabs end to end', async ({ page, webui }) => {
    test.setTimeout(180_000);

    const stub = await startStubProvider();
    try {
      await webui.seedSessions(
        NAMES.slice(1).map((name) => ({
          id: seededSessionIdFor(name),
          title: `E2ELR ${name}`,
          provider: PROVIDER_ID,
          model: modelFor(name),
          prompts: Array.from(
            { length: SEED_COUNT },
            (_, i) =>
              `E2ELR ${name} fixture prompt ${i + 1}/${SEED_COUNT}. Padding so the unique seed marker sits beyond the History title truncation: ${seedMarker(name)}`,
          ),
        })),
      );
      const baseURL = await webui.start({
        id: PROVIDER_ID,
        models: NAMES.map(modelFor),
        baseUrl: `http://127.0.0.1:${stub.port}/v1`,
      });
      // Observe the browser socket before navigation so no replay/run frame is missed.
      const runResults: Array<{ sessionId: string; at: number }> = [];
      const sessionFrames: Array<{ type: string; sessionId: string | null; at: number }> = [];
      const errorFrames: string[] = [];
      page.on('websocket', (ws) => {
        ws.on('framereceived', (frame) => {
          try {
            const msg = JSON.parse(String(frame.payload ?? '{}')) as {
              type?: string;
              payload?: { sessionId?: string; message?: string };
            };
            if (msg.type === 'run.result' && msg.payload?.sessionId) {
              runResults.push({ sessionId: msg.payload.sessionId, at: Date.now() });
            }
            if (
              typeof msg.type === 'string' &&
              msg.type.startsWith('session.') &&
              sessionFrames.length < 200
            ) {
              sessionFrames.push({
                type: msg.type,
                sessionId: msg.payload?.sessionId ?? null,
                at: Date.now(),
              });
            }
            if (msg.type === 'error' && errorFrames.length < 10) {
              errorFrames.push(String(msg.payload?.message ?? '(no message)'));
            }
          } catch {
            // non-JSON frame
          }
        });
      });
      await webui.open(page, baseURL);

      const startupTab = (await tabStrip(page)).getByRole('tab', { selected: true });
      await expect(startupTab).toBeVisible();
      const startupId = sessionFromTitle((await startupTab.getAttribute('title')) ?? '');
      if (!startupId) throw new Error('The startup session has no tab identity');
      const sessionIdFor = (name: Name) =>
        name === 'ALPHA' ? startupId : seededSessionIdFor(name);
      for (const name of NAMES.slice(1)) await openFixtureTab(page, name);
      expect((await openTabIds(page)).sort()).toEqual(NAMES.map(sessionIdFor).sort());

      for (const name of NAMES) {
        await switchToSession(page, sessionIdFor(name));
        await selectFixtureModel(page, name);
      }

      // The composer's Enter path routes through the prompt-refine panel
      // when Enhance is enabled (a PERSISTED local pref — the browser
      // profile this spec runs in may have it on): the composer clears,
      // the panel opens, and nothing is ever sent. Disable it — it is one
      // shared pref, so one click covers all four tabs.
      const refineOn = page.locator('button[title="Refining enabled — click to disable"]');
      if ((await refineOn.count()) > 0) {
        await refineOn.first().click();
        await expect(
          page.locator('button[title="Refining disabled — click to enable"]').first(),
        ).toBeVisible({ timeout: 5_000 });
      }

      // A tab whose session.resume never completed server-side opens
      // client-side but has NO agent behind it — every user_message then
      // bounces with "not open in this runtime yet". Gate the sends on
      // all four session.start confirmations instead of assuming them.
      {
        const hasStart = (n: Name) =>
          sessionFrames.some((f) => f.type === 'session.start' && f.sessionId === sessionIdFor(n));
        const deadline = Date.now() + 60_000;
        while (Date.now() < deadline && NAMES.filter(hasStart).length < NAMES.length) {
          await page.waitForTimeout(1_000);
        }
        const missing = NAMES.filter((n) => !hasStart(n));
        if (missing.length > 0) {
          throw new Error(
            `session.resume never completed for ${missing.join(', ')}; ` +
              `session frames seen: ${JSON.stringify(sessionFrames.slice(0, 40))}`,
          );
        }
      }

      // ── Fire four runs back-to-back, no waiting between sends ─────────
      const sendTimes: Record<Name, number> = {
        ALPHA: 0,
        BRAVO: 0,
        CHARLIE: 0,
        DELTA: 0,
      };
      // Per-tab agent-state log: opening a fixture whose journal ends
      // mid-turn (user_input with no reply) can leave the lane's spinner
      // stuck on — Enter then takes the btw/enqueue branch and no run ever
      // starts. Clearing via the composer's Stop button resets the lane.
      const agentChip = page.locator('header span[title^="Agent state:"]');
      const readAgentState = async (): Promise<string> =>
        (
          await agentChip
            .first()
            .textContent({ timeout: 5_000 })
            .catch(() => null)
        )?.trim() ?? 'unknown';

      for (const name of NAMES) {
        await switchToSession(page, sessionIdFor(name));
        // The shared composer's [sessionId] effect resets the whole unsent
        // draft (text included) the moment the tab changes — settle first.
        await page.waitForTimeout(400);
        const state = await readAgentState();
        if (state !== 'idle') {
          // Stop clears the lane's isLoading client-side (handleAbort →
          // setLoading(false)); the server-side abort of a non-existent
          // run is a harmless no-op.
          await page.locator('button[title="Abort the current run"]').first().click();
          await expect.poll(readAgentState, { timeout: 10_000 }).toBe('idle');
        }
        const composer = page.locator('textarea').first();
        await composer.fill(RUN_PROMPT(name));
        await composer.press('Enter');
        // A successful submit clears the composer; text still sitting there
        // means the send never happened — fail loudly instead of waiting
        // 120s for run.results that can never arrive.
        await expect.poll(async () => composer.inputValue(), { timeout: 5_000 }).toBe('');
        sendTimes[name] = Date.now();
        // Small settle so the user_message is on the wire before we switch.
        await page.waitForTimeout(500);
      }
      const lastSend = Math.max(...Object.values(sendTimes));

      await expect
        .poll(() => [...new Set(stub.requests.map(({ model }) => model))].sort(), {
          timeout: 45_000,
          message: 'all four model requests must reach the provider before any reply is sent',
        })
        .toEqual(NAMES.map(modelFor).sort());
      expect(runResults).toHaveLength(0);
      stub.releaseReplies();
      await expect
        .poll(() => [...new Set(runResults.map(({ sessionId }) => sessionId))].sort(), {
          timeout: 30_000,
          message: `all four sessions finish; errors: ${JSON.stringify(errorFrames)}`,
        })
        .toEqual(NAMES.map(sessionIdFor).sort());
      const firstResult = Math.min(...runResults.map(({ at }) => at));
      expect(firstResult, 'all four runs were in flight at the last send').toBeGreaterThan(
        lastSend,
      );

      // ── The isolation matrix: per tab, own everything; foreign nothing ─
      for (const name of NAMES) {
        await switchToSession(page, sessionIdFor(name));

        // Transcript — positives (seed replay + own run + own reply).
        await expect(page.getByText(runMarker(name)).first()).toBeVisible({
          timeout: 20_000,
        });
        await expect(page.getByText(replyMarker(name)).first()).toBeVisible();
        if (name !== 'ALPHA') await expect(page.getByText(seedMarker(name)).first()).toBeVisible();

        // Transcript — negatives: no foreign marker anywhere in the DOM.
        for (const other of NAMES) {
          if (other === name) continue;
          await expect(page.getByText(runMarker(other))).toHaveCount(0);
          await expect(page.getByText(replyMarker(other))).toHaveCount(0);
          await expect(page.getByText(seedMarker(other))).toHaveCount(0);
        }

        // Menu — the header's provider/model chip is THIS session's.
        const chip = page.getByRole('button', { name: new RegExp(`^${PROVIDER_ID} `) });
        await expect(chip).toBeVisible();
        await expect(chip).toContainText(modelFor(name));
        for (const other of NAMES) {
          if (other === name) continue;
          await expect(chip).not.toContainText(modelFor(other));
        }
      }
      await expectUsageMap(page, sessionIdFor);

      await expect(page.getByTestId('agent-tabs')).toBeVisible();

      // ── Second switch cycle: nothing parked, lost, or swapped ─────────
      for (const name of [...NAMES].reverse()) {
        await switchToSession(page, sessionIdFor(name));
        await expect(page.getByText(replyMarker(name)).first()).toBeVisible();
        await expect(page.getByText(runMarker(name)).first()).toBeVisible();
      }
      await expectUsageMap(page, sessionIdFor);

      console.log(
        JSON.stringify({
          event: 'e2elr.done',
          stubRequests: stub.requests.length,
          runResults: runResults.length,
          lastSend,
          firstResult,
        }),
      );
    } finally {
      await stub.close();
    }
  });
});
