import { expect, test } from '@playwright/test';

test.describe('GridSheet Online graceful offline mode', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      if (!localStorage.getItem('grid_sheet_language_v1')) {
        localStorage.setItem('grid_sheet_language_v1', 'en');
      }
    });
  });

  test('renders localized offline-first notice in // ONLINE without console or network errors', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    const failedRequests: string[] = [];
    const onlineConsoleErrors: string[] = [];
    const onlineHttpErrors: Array<{ url: string; status: number }> = [];
    let captureOnlineErrors = false;

    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('requestfailed', (req) => failedRequests.push(`${req.method()} ${req.url()}`));
    page.on('console', (msg) => {
      if (captureOnlineErrors && msg.type() === 'error') {
        onlineConsoleErrors.push(msg.text());
      }
    });
    page.on('response', (res) => {
      if (captureOnlineErrors && res.status() >= 400) {
        onlineHttpErrors.push({ url: res.url(), status: res.status() });
      }
    });

    const initialSyncProbe = page
      .waitForResponse((res) => res.url().includes('/api/workspace-sync'), { timeout: 10_000 })
      .catch(() => null);

    await page.goto('./');
    await initialSyncProbe;
    await page.waitForLoadState('networkidle');
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 100)));

    captureOnlineErrors = true;
    await page.getByTestId('topbar-online-btn').click();

    await expect(
      page.getByRole('heading', { name: 'OFFLINE / LOCAL MODE ACTIVE' }),
    ).toBeVisible();
    await expect(page.getByText(/100% locally in your browser \(IndexedDB\)/i)).toBeVisible();
    await expect(page.getByRole('link', { name: /docs\/supabase-setup\.md/i })).toBeVisible();

    await page.getByRole('button', { name: /BACK TO SHEET/i }).click();
    await expect(page.getByTestId('topbar-online-btn')).toBeVisible();

    expect(onlineConsoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
    expect(failedRequests).toEqual([]);
    expect(onlineHttpErrors).toEqual([]);
  });
});
