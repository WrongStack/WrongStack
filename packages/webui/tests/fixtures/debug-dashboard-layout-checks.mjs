import assert from 'node:assert/strict';
import path from 'node:path';
import { expect } from '@playwright/test';

const surface = 'documentation-fixture';
const stack = `src/${'workspace-documentation-'.repeat(10)}.ts:42`;
const when = '2026-11-27T00:00:00Z';

export async function checkDebugDashboard({ page, check, openView, width, theme, output }) {
  let unavailable = false;
  let indexConnected = false;
  await page.route('**/debug/watcher-metrics', (route) => route.fulfill({ status: 503, json: {} }));
  await page.route('**/debug/system', (route) =>
    unavailable
      ? route.fulfill({ status: 503, json: {} })
      : route.fulfill({
          json: {
            pid: 72,
            timestamp: Date.parse(when),
            memoryUsage: {
              rss: 1048576,
              heapTotal: 1048576,
              heapUsed: 524288,
              external: 0,
              arrayBuffers: 0,
            },
            heapLimit: 10485760,
            uptime: 120,
            cpuUsage: { user: 0, system: 0 },
            codebaseIndexServer: indexConnected
              ? {
                  status: 'connected',
                  connected: true,
                  pid: 73,
                  health: {
                    status: 'healthy',
                    latencyMs: 0,
                    missedHeartbeats: 0,
                    server: {
                      uptimeMs: 2000,
                      memory: { rss: 0, heapUsed: 0, heapTotal: 0 },
                      clients: 1,
                      activeRequests: 0,
                      activeWrites: 0,
                      queuedWrites: 0,
                      pendingExternalFiles: 0,
                      watchingExternal: false,
                      watchingClients: 0,
                    },
                  },
                }
              : { status: 'offline', connected: false },
            processes: [
              {
                pid: 77,
                surface,
                ts: when,
                memory: { rss: 1048576, heapUsed: 524288, heapTotal: 1048576 },
                workload: { messages: 12, historyEntries: 30, historyMountedEntries: 8 },
                signal: 'stable',
                resources: { active: 3, types: 'PipeWrap=2,Timeout=1' },
                profileTopStack: stack,
                profileTopStackBytes: 2048,
              },
            ],
          },
        }),
  );
  const view = await openView('debug');
  await check('Debug Dashboard process metrics fit without horizontal scrolling', async () => {
    const table = view.getByRole('table');
    const row = table.getByRole('row').filter({ hasText: surface });
    await expect(row).toBeVisible();
    await row.scrollIntoViewIfNeeded();
    const box = await row.boundingBox();
    assert(box && box.x >= 0 && box.x + box.width <= width + 1, 'Process row fits the viewport');
    await expect(table).toHaveAccessibleName('Live WrongStack Processes');
    const hotspot = row.getByText(stack, { exact: false });
    const size = await hotspot.evaluate((el) => ({
      width: el.clientWidth,
      content: el.scrollWidth,
    }));
    assert(size.content <= size.width + 1, 'Long stack location remains readable');
    await expect(row.getByText('12 msgs', { exact: false })).toBeVisible();
    await page.screenshot({
      animations: 'disabled',
      path: path.join(output, `debug-processes-${theme}-${width}.png`),
    });
  });
  const index = view.getByRole('region', { name: 'Codebase Index Server' });
  await check(
    'Debug Dashboard distinguishes unavailable index metrics from an idle sample',
    async () => {
      const unavailable = index.getByText('Unavailable', { exact: true });
      await expect(unavailable).toHaveCount(3);
      await expect(index.getByText('0 requests', { exact: true })).toHaveCount(0);
      await unavailable.first().scrollIntoViewIfNeeded();
      for (const reading of await unavailable.all()) {
        const { width, content } = await reading.evaluate((el) => ({
          width: el.clientWidth,
          content: el.scrollWidth,
        }));
        assert(content <= width + 1, 'Unavailable reading fits the metric card');
      }
      await page.screenshot({
        animations: 'disabled',
        path: path.join(output, `debug-index-offline-${theme}-${width}.png`),
      });
      indexConnected = true;
      await view.getByRole('button', { name: 'Refresh', exact: true }).click();
      await expect(index.getByText('0 requests', { exact: true })).toBeVisible();
      await expect(index.getByText('Off', { exact: true })).toBeVisible();
      await expect(index.getByText('PID 73 · RTT 0ms', { exact: true })).toBeVisible();
      await expect(unavailable).toHaveCount(0);
    },
  );
  await check(
    'Debug Dashboard announces a metrics failure and clears it after refresh',
    async () => {
      const refresh = view.getByRole('button', { name: 'Refresh', exact: true });
      unavailable = true;
      await refresh.click();
      const alert = view.getByRole('alert');
      await expect(alert).toContainText('System metrics request failed (503)');
      if (indexConnected) await expect(index.getByText('Last successful sample')).toBeVisible();
      unavailable = false;
      await refresh.click();
      await expect(alert).toHaveCount(0);
      await expect(index.getByText('Last successful sample')).toHaveCount(0);
      await expect(view.getByRole('row').filter({ hasText: surface })).toBeVisible();
    },
  );
}
