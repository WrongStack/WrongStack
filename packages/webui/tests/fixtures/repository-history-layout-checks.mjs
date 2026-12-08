import assert from 'node:assert/strict';
import path from 'node:path';
import { expect } from '@playwright/test';

const subjects = ['Improve search shortcuts', 'Update documentation index', 'Add docs navigation'];
const hashes = ['a'.repeat(40), 'b'.repeat(40), 'c'.repeat(40)];
const branch = `docs/${'workspace-documentation-'.repeat(10)}`;
const file = `docs/${'workspace-documentation-'.repeat(12)}.md`;

export async function checkRepositoryHistory({ page, check, openView, width, theme, output }) {
  const restore = await page.evaluateHandle(
    ({ subjects, hashes, branch, file }) => {
      const { client } = window.fixture;
      const send = client.send;
      const commits = subjects.map((subject, index) => ({
        subject,
        hash: hashes[index],
        parents: hashes.slice(index + 1, index + 2),
        author: 'Fixture contributor',
        email: 'fixture@example.test',
        authoredAt: '2026-11-27T14:00:00Z',
        refs: index === 0 ? [branch] : [],
      }));
      client.send = (message) => {
        let payload;
        if (message.type === 'git.history') {
          payload = {
            commits,
            refs: [
              { name: branch, shortName: branch, kind: 'local', hash: hashes[0], current: true },
            ],
            currentBranch: branch,
            repoRoot: '/visual-fixture',
            hasMore: false,
            skip: 0,
          };
        } else if (message.type === 'git.commit_detail') {
          payload = { hash: message.payload.hash, files: [{ path: file, added: 2, deleted: 1 }] };
        } else {
          return send.call(client, message);
        }
        queueMicrotask(() => client.emit({ type: message.type, payload }));
        return true;
      };
      return () => {
        client.send = send;
      };
    },
    { subjects, hashes, branch, file },
  );
  try {
    const history = await openView('history');
    const rows = subjects.map((name) => history.getByRole('button', { name: new RegExp(name) }));
    await check('Repository History shows commit hashes without horizontal scrolling', async () => {
      const row = rows[0];
      await expect(row).toBeVisible();
      const box = await row.boundingBox();
      assert(box && box.x >= 0 && box.x + box.width <= width + 1, 'Commit row fits the viewport');
      await expect(row.getByText('aaaaaaa', { exact: true })).toBeInViewport();
      await expect(history.getByText('Contributors', { exact: true })).toBeVisible();
      const header = history.locator('header');
      if (width < 1280)
        await expect(header.getByRole('combobox', { name: 'Filter branches' })).toBeInViewport();
      await expect(
        header.getByRole('searchbox', { name: 'Search commits, authors, hashes' }),
      ).toBeInViewport();
      await page.screenshot({
        animations: 'disabled',
        path: path.join(output, `repository-history-${theme}-${width}.png`),
      });
    });
    await check(
      'Repository History arrow keys move focus and revision details together',
      async () => {
        await rows[1].press('ArrowDown');
        await expect(rows[2]).toBeFocused();
        await expect(rows[2]).toHaveAttribute('aria-current', 'true');
        await expect(
          history.getByRole('heading', { name: subjects[2], exact: true }),
        ).toBeVisible();
        await page.keyboard.press('k');
        await expect(rows[1]).toBeFocused();
        const pathText = history
          .getByRole('button', { name: new RegExp(file) })
          .getByText(file, { exact: true });
        await expect(pathText).toBeVisible();
        const size = await pathText.evaluate((el) => ({
          width: el.clientWidth,
          content: el.scrollWidth,
        }));
        assert(size.content <= size.width + 1, 'Long changed-file paths fit the detail panel');
      },
    );
  } finally {
    await restore.evaluate((reset) => reset());
    await restore.dispose();
  }
}
