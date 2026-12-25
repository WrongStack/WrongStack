import type { Dialog, Page, Request } from '@playwright/test';
import type { LiveSession } from './manager-support.js';
import { pushBounded, startScreencast } from './manager-support.js';
import { redactBrowserText, safeBrowserUrl } from './security.js';

const MAX_TABS = 10;
const MAX_EVENTS = 20;
const MAX_EVENT_TEXT = 300;
const TAB_WAIT_MS = 10_000;

export interface PageEventLimits {
  maxConsoleEntries: number;
  maxNetworkEntries: number;
}

function quote(text: string): string {
  return JSON.stringify(redactBrowserText(text).slice(0, MAX_EVENT_TEXT));
}

/**
 * Something the page did by itself. The caller that acted on the page gets it
 * with the result of its action; the console list keeps it for later readers.
 */
function record(session: LiveSession, limits: PageEventLimits, level: string, text: string): void {
  pushBounded(session.events, text, MAX_EVENTS);
  pushBounded(
    session.console,
    { level, text, at: new Date().toISOString() },
    limits.maxConsoleEntries,
  );
}

/** Make `page` the one that actions, snapshots and live viewers use. */
function followPage(session: LiveSession, page: Page): void {
  session.page = page;
  const previous = session.screencast;
  if (!previous) return;
  const next = startScreencast(session);
  session.screencast = next;
  next.catch(() => {
    if (session.screencast === next) session.screencast = undefined;
  });
  void previous
    .then(async (cdp) => {
      await cdp.send('Page.stopScreencast');
      await cdp.detach();
    })
    .catch(() => undefined);
}

async function answerDialog(
  session: LiveSession,
  limits: PageEventLimits,
  dialog: Dialog,
): Promise<void> {
  const type = dialog.type();
  // What Playwright does when nobody listens: leave the page, refuse the rest.
  if (type === 'beforeunload') {
    await dialog.accept().catch(() => undefined);
    return;
  }
  const asked = `${type}(${quote(dialog.message())})`;
  record(
    session,
    limits,
    'dialog',
    type === 'alert'
      ? `The page showed ${asked}; it was closed.`
      : `The page asked ${asked} and got Cancel. To accept, first run browser_evaluate with ` +
          `${type === 'prompt' ? 'window.prompt = () => "answer"' : 'window.confirm = () => true'}, then repeat the action.`,
  );
  await dialog.dismiss().catch(() => undefined);
}

function watchPage(
  session: LiveSession,
  limits: PageEventLimits,
  page: Page,
  refused: WeakSet<Request>,
): void {
  const now = () => new Date().toISOString();
  page.on('console', (message) => {
    pushBounded(
      session.console,
      {
        level: message.type(),
        text: redactBrowserText(message.text()).slice(0, 4_096),
        at: now(),
      },
      limits.maxConsoleEntries,
    );
  });
  page.on('pageerror', (error) => {
    record(session, limits, 'error', `Uncaught error in the page: ${quote(String(error))}`);
  });
  page.on('dialog', (dialog) => void answerDialog(session, limits, dialog));
  page.on('download', (download) => {
    record(
      session,
      limits,
      'download',
      `The page started a download (${quote(download.suggestedFilename())}); downloads are off in this browser, so no file was saved.`,
    );
  });
  page.on('response', (response) => {
    pushBounded(
      session.network,
      {
        method: response.request().method(),
        url: safeBrowserUrl(response.url()),
        status: response.status(),
        at: now(),
      },
      limits.maxNetworkEntries,
    );
  });
  page.on('requestfailed', (request) => {
    // The network policy already listed it, with the reason.
    if (refused.has(request)) return;
    const reason = request.failure?.()?.errorText;
    pushBounded(
      session.network,
      {
        method: request.method(),
        url: safeBrowserUrl(request.url()),
        failed: true,
        ...(reason ? { error: redactBrowserText(reason) } : {}),
        at: now(),
      },
      limits.maxNetworkEntries,
    );
  });
  page.on('close', () => {
    if (session.page !== page) return;
    const previous = session.context.pages().at(-1);
    if (!previous) return;
    followPage(session, previous);
    record(
      session,
      limits,
      'tab',
      `The tab closed; this session is back on ${safeBrowserUrl(previous.url())}.`,
    );
  });
}

function isFirstRequestOfNewTab(request: Request): boolean {
  if (!request.isNavigationRequest() || request.redirectedFrom()) return false;
  try {
    request.frame();
    return false;
  } catch {
    // Playwright throws while the page of the request does not exist yet.
    return true;
  }
}

/**
 * What the page did by itself since the last call. Playwright announces a new
 * tab only when its server answers, long after the click returned, but its
 * request is out by then: wait for the tab only when there is one.
 */
export async function takeEvents(session: LiveSession): Promise<string[]> {
  const deadline = Date.now() + TAB_WAIT_MS;
  while (session.openingTabs > 0) {
    const timeout = deadline - Date.now();
    const arrived =
      timeout > 0 &&
      (await session.context.waitForEvent('page', { timeout }).then(
        () => true,
        () => false,
      ));
    if (!arrived) session.openingTabs = 0;
  }
  if (session.events.length > 0) {
    await session.page
      .waitForLoadState('domcontentloaded', { timeout: TAB_WAIT_MS })
      .catch(() => undefined);
  }
  return session.events.splice(0);
}

/**
 * Collect what the session's pages report, and follow a tab the page opens
 * (a `target=_blank` link, `window.open`), as a person's browser does.
 * Returns the set that takes requests the network policy refused.
 */
export function watchSession(session: LiveSession, limits: PageEventLimits): WeakSet<Request> {
  const refused = new WeakSet<Request>();
  watchPage(session, limits, session.page, refused);
  session.context.on('request', (request) => {
    if (isFirstRequestOfNewTab(request)) session.openingTabs++;
  });
  session.context.on('page', (page) => {
    session.openingTabs = Math.max(0, session.openingTabs - 1);
    if (session.context.pages().length > MAX_TABS) {
      record(session, limits, 'tab', `The page opened more than ${MAX_TABS} tabs; one was closed.`);
      void page.close().catch(() => undefined);
      return;
    }
    watchPage(session, limits, page, refused);
    followPage(session, page);
    record(
      session,
      limits,
      'tab',
      'The page opened a new tab, and this session is now on it. browser_close with tab: true closes it and goes back.',
    );
  });
  return refused;
}
