import assert from 'node:assert/strict';
import path from 'node:path';
import { expect } from '@playwright/test';

const longPath = `/workspace/${'documentation-fixture-'.repeat(10)}`;
const preview = 'documentationfixture'.repeat(4);
const missing = 'One or more restoration markers are missing.';

export async function checkRefreshDiagnostics({ page, check, openView, width, theme, output }) {
  const restore = await page.evaluateHandle(
    ({ longPath, preview }) => {
      const { session, chat } = window.fixture;
      const { cwd, projectName } = session.getState();
      const { messages } = chat.getState();
      const originalSession = window.__wrongstackSessionRehydrated;
      const originalChat = window.__wrongstackChatRehydrated;
      window.__wrongstackSessionRehydrated = true;
      window.__wrongstackChatRehydrated = false;
      session.setState({ cwd: longPath, projectName: 'Documentation fixture' });
      chat.setState({
        messages: [
          { id: 'refresh-first', role: 'user', content: preview, timestamp: 1 },
          {
            id: 'refresh-last',
            role: 'assistant',
            content: 'Documentation reviewed.',
            timestamp: 2,
          },
        ],
      });
      return () => {
        session.setState({ cwd, projectName });
        chat.setState({ messages });
        window.__wrongstackSessionRehydrated = originalSession;
        window.__wrongstackChatRehydrated = originalChat;
      };
    },
    { longPath, preview },
  );
  try {
    const view = await openView('refresh-debug');
    await check('Refresh diagnostics wrap long paths and transcript previews', async () => {
      for (const locator of [
        view.getByText(longPath, { exact: true }),
        view.getByText(`[user] ${preview}`, { exact: false }),
      ]) {
        await expect(locator).toBeVisible();
        const { width, content } = await locator.evaluate((el) => ({
          width: el.clientWidth,
          content: el.scrollWidth,
        }));
        assert(content <= width + 1, `Diagnostic text uses ${content}px in ${width}px`);
      }
    });
    await check('Refresh probe reports missing restoration markers beside the action', async () => {
      const button = view.getByRole('button', { name: 'Record probe' });
      await button.press('Enter');
      const latest = view.getByRole('status');
      await expect(latest).toHaveText(missing);
      await expect(latest).toBeInViewport();
      await expect(button).toBeFocused();
      if (width < 640)
        assert((await button.boundingBox()).height >= 44, 'Probe button has a 44px touch target');
      await page.screenshot({
        animations: 'disabled',
        path: path.join(output, `refresh-diagnostics-${theme}-${width}.png`),
      });
      const entry = view.getByRole('listitem').filter({ hasText: missing });
      await entry.scrollIntoViewIfNeeded();
      await expect(entry).toBeInViewport();
    });
  } finally {
    await restore.evaluate((reset) => reset());
    await restore.dispose();
  }
}
