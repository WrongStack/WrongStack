import assert from 'node:assert/strict';
import path from 'node:path';
import { expect } from '@playwright/test';

const long = 'workbench-documentation-theme-'.repeat(7);
const failure = `Permission denied for themes/${long}.css`;

async function assertFits(locator) {
  const { available, content } = await locator.evaluate((element) => ({
    available: element.clientWidth,
    content: element.scrollWidth,
  }));
  assert(content <= available + 1, `Gallery content uses ${content}px in ${available}px`);
}

export async function checkDesignGallery({ page, check, openView, width, theme, output }) {
  const restore = await page.evaluateHandle(
    ({ long, failure }) => {
      const { client } = window.fixture;
      const send = client.send;
      const kit = {
        id: long,
        name: `Editorial ${long}`,
        aesthetic: 'Neutral surfaces and a blue accent.',
        bestFor: 'Documentation',
        stacks: ['web'],
        tags: ['editorial'],
        light: { bg: '#f5f3ed', fg: '#1e2832', primary: '#184d8e' },
        dark: { bg: '#121a20', fg: '#eeeae3', primary: '#81b8fb' },
      };
      client.send = (message) => {
        const { sessionId } = message.payload ?? {};
        let payload;
        if (message.type === 'design.list') {
          payload = { kits: [kit], activeKit: kit.id, overrides: {} };
        } else if (message.type === 'design.materialize') {
          payload = { ok: false, error: failure };
        } else {
          return send.call(client, message);
        }
        queueMicrotask(() =>
          client.emit({ type: message.type, payload: { ...payload, sessionId } }),
        );
        return true;
      };
      return () => {
        client.send = send;
      };
    },
    { long, failure },
  );
  try {
    const gallery = await openView('design-gallery');
    await check(
      'Design Studio search, kit labels and materialize errors are readable',
      async () => {
        const search = gallery.getByRole('searchbox', { name: 'Search kits…' });
        await search.fill('no-matching-kit');
        const heading = gallery.getByRole('heading', { name: `Editorial ${long}`, exact: true });
        await expect(heading).toHaveCount(0);
        await search.fill('editorial');
        await expect(heading).toBeVisible();
        await assertFits(heading);
        const stack = gallery.getByRole('combobox', { name: 'Stack for Use + Materialize' });
        await expect(stack).toBeInViewport();
        const materialize = gallery.getByRole('button', { name: 'Materialize', exact: true });
        await materialize.press('Enter');
        const status = gallery.getByRole('status');
        await expect(status).toContainText(failure);
        await assertFits(status);
        await expect(status).toBeInViewport();
        await expect(materialize).toBeFocused();
        await page.screenshot({
          animations: 'disabled',
          path: path.join(output, `design-gallery-status-${theme}-${width}.png`),
        });
      },
    );
  } finally {
    await restore.evaluate((reset) => reset());
    await restore.dispose();
  }
}
