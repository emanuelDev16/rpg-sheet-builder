import { expect, type Page, test } from '@playwright/test';
import { readActiveVttSceneFromIdb } from './vttIdbHelper';

async function waitForFogInIdb(
  page: Page,
  expectedEnabled: boolean,
  expectedDefaultCovered: boolean,
): Promise<void> {
  await expect
    .poll(
      async () => {
        const scene = await readActiveVttSceneFromIdb(page);
        return (
          scene?.fogOfWar?.enabled === expectedEnabled
          && scene?.fogOfWar?.defaultCovered === expectedDefaultCovered
        );
      },
      { timeout: 10_000 },
    )
    .toBe(true);
}

test.describe('VTT MVP E2E: Fog of War persistence, Map Ping, and eink theme', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      if (!localStorage.getItem('grid_sheet_language_v1')) {
        localStorage.setItem('grid_sheet_language_v1', 'en');
      }
    });
  });

  test('toggles Fog of War, reveals/resets, triggers Ping, persists across reload, and switches to eink cleanly', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    const failedRequests: string[] = [];
    const consoleErrors: string[] = [];
    const httpErrors: Array<{ url: string; status: number }> = [];
    let captureRuntimeErrors = false;

    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('requestfailed', (req) => failedRequests.push(`${req.method()} ${req.url()}`));
    page.on('console', (msg) => {
      if (captureRuntimeErrors && msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });
    page.on('response', (res) => {
      if (captureRuntimeErrors && res.status() >= 400) {
        httpErrors.push({ url: res.url(), status: res.status() });
      }
    });

    const initialSyncProbe = page
      .waitForResponse((res) => res.url().includes('/api/workspace-sync'), { timeout: 10_000 })
      .catch(() => null);
    await page.goto('./');
    await initialSyncProbe;
    await page.waitForLoadState('networkidle');
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 100)));
    captureRuntimeErrors = true;

    await page.getByTestId('topbar-vtt-btn').click();
    await expect(page.getByTestId('vtt-board-view')).toBeVisible();
    await expect(page.getByTestId('vtt-fog-toolbar')).toBeVisible();
    await expect(page.getByTestId('vtt-fog-status')).toHaveText('OFF');

    // Enable Fog of War
    await page.getByTestId('vtt-fog-toggle').click();
    await expect(page.getByTestId('vtt-fog-toggle')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('vtt-fog-status')).toHaveText('ON · 0 op(s)');
    await waitForFogInIdb(page, true, true);

    // Reveal All -> Reset Fog
    await page.getByTestId('vtt-fog-reveal-all').click();
    await expect(page.getByTestId('vtt-fog-status')).toHaveText('REVEALED · 0 op(s)');
    await waitForFogInIdb(page, true, false);

    await page.getByTestId('vtt-fog-reset').click();
    await expect(page.getByTestId('vtt-fog-status')).toHaveText('ON · 0 op(s)');
    await waitForFogInIdb(page, true, true);

    // Trigger Map Ping
    await page.getByTestId('vtt-tool-ping').click();
    await expect(page.getByTestId('vtt-tool-ping')).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('vtt-canvas').click({ position: { x: 80, y: 80 } });
    await expect(page.getByTestId('vtt-ping-status')).toContainText('Map ping from');

    // Reload and verify Fog of War persistence from IndexedDB
    captureRuntimeErrors = false;
    const reloadSyncProbe = page
      .waitForResponse((res) => res.url().includes('/api/workspace-sync'), { timeout: 10_000 })
      .catch(() => null);
    await page.reload();
    await reloadSyncProbe;
    await page.waitForLoadState('networkidle');
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 100)));
    captureRuntimeErrors = true;

    await page.getByTestId('topbar-vtt-btn').click();
    await expect(page.getByTestId('vtt-board-view')).toBeVisible();
    await expect(page.getByTestId('vtt-fog-toggle')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('vtt-fog-status')).toHaveText('ON · 0 op(s)');

    // Switch to eink theme and verify zero box-shadows on VTT toolbars
    await page.getByTestId('topbar-menu-btn').click();
    const einkBtn = page.getByTestId('topbar-menu-popover').getByTestId('theme-option-eink');
    await einkBtn.click();
    await expect(einkBtn).toHaveAttribute('aria-pressed', 'true');
    await expect
      .poll(() => page.evaluate(() => document.documentElement.dataset.theme))
      .toBe('eink');
    await expect
      .poll(() => page.locator('.vtt-fog-toolbar').evaluate((el) => getComputedStyle(el).boxShadow))
      .toBe('none');
    await expect
      .poll(() => page.locator('.vtt-toolbar').evaluate((el) => getComputedStyle(el).boxShadow))
      .toBe('none');

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
    expect(failedRequests).toEqual([]);
    expect(httpErrors).toEqual([]);
  });
});
