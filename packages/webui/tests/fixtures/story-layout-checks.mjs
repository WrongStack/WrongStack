import assert from 'node:assert/strict';
import path from 'node:path';
import { expect } from '@playwright/test';

const longTool = `workspace_${'documentation_capture_'.repeat(5)}`;
const file = `docs/${'WorkspaceDocumentationArtifact'.repeat(5)}.md`;

export async function checkSessionStory({ page, check, openView, output, theme, width }) {
  await page.evaluate(
    ({ longTool, file }) => {
      const { client, lanes } = window.fixture;
      const sessionId = 'fixture-story-docs';
      const previousSession = lanes.getState().activeSessionId;
      const send = client.send;
      const supports = client.supportsCapability;
      lanes.setState({ activeSessionId: sessionId });
      client.supportsCapability = (key) => key === 'chronicle.query' || supports.call(client, key);
      client.send = (message) => {
        const sent = send(message);
        if (
          message.type !== 'chronicle.query' ||
          !message.payload.requestId.startsWith('session-story:')
        )
          return sent;
        const observedAt = '2026-10-29T12:00:00Z';
        const base = {
          schemaVersion: 1,
          hash: '',
          previousHash: '',
          observedAt,
          persistedAt: observedAt,
          scope: { sessionId, agentId: 'fixture-docs-agent' },
          outcome: 'success',
        };
        queueMicrotask(() =>
          client.emit({
            type: 'chronicle.query_result',
            payload: {
              requestId: message.payload.requestId,
              total: 2,
              summary: {},
              events: [
                {
                  ...base,
                  eventId: 'story-control',
                  eventType: 'tool.executed',
                  sequence: 1,
                  correlation: { toolCallId: 'read-docs' },
                  attributes: { toolName: 'read', filePath: 'docs/quick-start.md' },
                },
                {
                  ...base,
                  eventId: 'story-long',
                  eventType: 'tool.executed',
                  sequence: 2,
                  correlation: { toolCallId: 'capture-docs' },
                  attributes: { toolName: longTool, filePath: file },
                },
              ],
            },
          }),
        );
        return sent;
      };
      window.fixture.restoreStoryTransport = () => {
        client.send = send;
        client.supportsCapability = supports;
        lanes.setState({ activeSessionId: previousSession });
      };
    },
    { longTool, file },
  );

  try {
    const story = await openView('session-story');
    const tab = (name) => story.getByRole('tab', { name, exact: true });
    const contextPanel = story.locator('#story-context-timeline');
    await check('Session Story keyboard navigation continues through Context', async () => {
      await tab('timeline').focus();
      await page.keyboard.press('ArrowRight');
      await expect(tab('Context')).toHaveAttribute('aria-selected', 'true');
      await expect(tab('Context')).toBeFocused({ timeout: 1000 });
      await page.keyboard.press('ArrowRight');
      await expect(tab('models')).toHaveAttribute('aria-selected', 'true');
      await expect(tab('models')).toBeFocused();
    });
    await check('Session Story Context shortcut still focuses its destination', async () => {
      await tab('Overview').click();
      await page.evaluate(() => window.fixture.ui.setState({ storyContextRequested: true }));
      await expect(tab('Context')).toHaveAttribute('aria-selected', 'true');
      await expect(contextPanel).toBeFocused();
      await expect
        .poll(() => page.evaluate(() => window.fixture.ui.getState().storyContextRequested))
        .toBe(false);
    });
    await check('Session Story event titles read in full and open their evidence', async () => {
      await tab('timeline').click();
      const stream = story
        .getByRole('heading', { name: 'Event stream', exact: true })
        .locator('../..');
      await expect(stream.getByText('read', { exact: true })).toBeVisible();
      const title = stream.getByText(longTool, { exact: true });
      const size = await title.evaluate((el) => ({
        width: el.clientWidth,
        content: el.scrollWidth,
      }));
      assert(
        size.content <= size.width + 1,
        `EXPECTED long title readable in the event stream; ACTUAL ${JSON.stringify(size)}`,
      );
      const event = stream.getByRole('button', { name: new RegExp(longTool) });
      await event.press('Enter');
      await expect(event).toHaveAttribute('aria-pressed', 'true');
      const evidence = story.getByText(`tool.executed · success · ${file}`, { exact: true });
      await expect(evidence).toBeVisible();
      await evidence.scrollIntoViewIfNeeded();
      for (const element of [story.getByTestId('session-story'), evidence]) {
        const size = await element.evaluate((el) => ({
          width: el.clientWidth,
          content: el.scrollWidth,
        }));
        assert(
          size.content <= size.width + 1,
          `EXPECTED selected evidence to fit without horizontal scrolling; ACTUAL ${JSON.stringify(size)}`,
        );
      }
      await page.screenshot({
        animations: 'disabled',
        path: path.join(output, `story-event-evidence-${theme}-${width}.png`),
      });
    });
  } finally {
    await page.evaluate(() => window.fixture?.restoreStoryTransport?.());
  }
}
