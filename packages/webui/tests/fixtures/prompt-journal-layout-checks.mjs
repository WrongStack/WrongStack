import assert from 'node:assert/strict';
import path from 'node:path';
import { expect } from '@playwright/test';

const sessionId = `sess_${'workspace-documentation-artifact-'.repeat(7)}`;
const original = `Review this path:\n${'original_workspace_documentation_'.repeat(9)}`;
const refined = `Summarize this path:\n${'refined_workspace_documentation_'.repeat(9)}`;

async function assertFits(locator) {
  const { available, content } = await locator.evaluate((element) => ({
    available: element.clientWidth,
    content: element.scrollWidth,
  }));
  assert(content <= available + 1, `Journal content uses ${content}px in ${available}px`);
}

export async function checkPromptJournal({ page, check, openView, width, theme, output }) {
  const restore = await page.evaluateHandle(
    ({ sessionId, original, refined }) => {
      const { client } = window.fixture;
      const send = client.send;
      const shared = {
        timestamp: '2026-11-27T14:00:00Z',
        projectRoot: '/visual-fixture',
        role: 'user',
        sessionId,
      };
      const raw = {
        ...shared,
        id: 'journal-original',
        category: 'raw_user',
        content: original,
        metadata: { tokenEstimate: 52, characterCount: original.length, lineCount: 2 },
      };
      const entries = [
        raw,
        {
          ...raw,
          id: 'journal-refined',
          category: 'refined_user',
          content: refined,
          rawContent: original,
        },
      ];
      client.send = (message) => {
        if (message.type !== 'prompts.journal') return send.call(client, message);
        const { category } = message.payload.filter;
        queueMicrotask(() =>
          client.emit({
            type: 'prompts.journal',
            payload: {
              enabled: true,
              entries: category ? entries.filter((entry) => entry.category === category) : entries,
            },
          }),
        );
        return true;
      };
      return () => {
        client.send = send;
      };
    },
    { sessionId, original, refined },
  );
  try {
    const journal = await openView('prompts');
    const category = journal.getByRole('combobox', { name: 'Category' });
    const rawRow = journal.getByRole('button', { name: /Raw user/ });
    const refinedRow = journal.getByRole('button', { name: /Refined user/ });
    await check('Prompt Journal long session ids and expanded text fit', async () => {
      await expect(refinedRow).toBeInViewport();
      await assertFits(refinedRow);
      await refinedRow.press('Enter');
      const card = journal
        .getByRole('listitem')
        .filter({ has: page.getByText('Refined copy', { exact: true }) });
      await expect(card).toBeVisible();
      await assertFits(card.getByText(refined, { exact: true }));
      await assertFits(card.getByText(original, { exact: true }));
      const toggle = card.getByRole('button');
      await expect(toggle).toHaveAttribute('aria-expanded', 'true');
      await expect(toggle).toBeFocused();
      await page.screenshot({
        animations: 'disabled',
        path: path.join(output, `prompt-journal-expanded-${theme}-${width}.png`),
      });
      await toggle.press('Space');
      await expect(refinedRow).toHaveAttribute('aria-expanded', 'false');
    });
    await check(
      'Prompt Journal categories remain available and filtered empty state is explicit',
      async () => {
        await category.selectOption('refined_user');
        await expect(rawRow).toHaveCount(0);
        await expect(refinedRow).toBeVisible();
        await category.selectOption('raw_user');
        await expect(refinedRow).toHaveCount(0);
        await expect(rawRow).toBeVisible();
        const session = journal.getByRole('textbox', { name: 'Session' });
        await session.fill('missing-session');
        await expect(journal.getByRole('status')).toHaveText('No prompts match these filters');
        await session.clear();
        await expect(rawRow).toBeVisible();
      },
    );
  } finally {
    await restore.evaluate((reset) => reset());
    await restore.dispose();
  }
}
