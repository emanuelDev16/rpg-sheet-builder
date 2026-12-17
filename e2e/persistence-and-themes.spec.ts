import { expect, type Page, test } from '@playwright/test';

async function waitForSheetInIdb(page: Page, expectedName: string): Promise<void> {
  await expect
    .poll(
      async () =>
        page.evaluate(async (target) => {
          return new Promise<boolean>((resolve) => {
            const req = indexedDB.open('gridsheet-workspace-db');
            req.onerror = () => resolve(false);
            req.onsuccess = () => {
              const db = req.result;
              if (!db.objectStoreNames.contains('sheets')) {
                db.close();
                resolve(false);
                return;
              }
              const tx = db.transaction('sheets', 'readonly');
              const getAll = tx.objectStore('sheets').getAll();
              getAll.onerror = () => {
                db.close();
                resolve(false);
              };
              getAll.onsuccess = () => {
                const rows = Array.isArray(getAll.result) ? getAll.result : [];
                db.close();
                resolve(
                  rows.some(
                    (row: { characterName?: string }) => row?.characterName === target,
                  ),
                );
              };
            };
          });
        }, expectedName),
      { timeout: 10_000 },
    )
    .toBe(true);
}

test.describe('IndexedDB persistence, tri-theme invariants, and sync halt', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      if (!localStorage.getItem('grid_sheet_language_v1')) {
        localStorage.setItem('grid_sheet_language_v1', 'en');
      }
    });
  });

  test('persists edited WoD V5 sheet name in IndexedDB across page reload', async ({ page }) => {
    await page.goto('./');

    await page.getByTestId('new-sheet-btn').click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByTestId('new-sheet-system-wod').click();
    await page.getByTestId('new-sheet-wod-mode-quick').click();
    await page.getByTestId('new-sheet-wod-edition-v5').click();
    await page.getByTestId('new-sheet-name-input').fill('E2E Initial Kindred');
    await page.getByTestId('new-sheet-submit-btn').click();

    await page.getByRole('button', { name: 'EDIT MODE' }).click();
    const titleInput = page.getByLabel('Character title');
    await expect(titleInput).toBeVisible();
    await titleInput.fill('E2E Persisted Kindred');

    await waitForSheetInIdb(page, 'E2E Persisted Kindred');

    await page.reload();

    const openPersistedBtn = page.getByRole('button', { name: 'Open E2E Persisted Kindred' });
    await expect(openPersistedBtn).toBeVisible();
    await openPersistedBtn.click();
    await expect(page.getByTestId('tabnav-relmap-btn')).toBeVisible();
    await expect(page.getByText('E2E Persisted Kindred', { exact: true })).toBeVisible();
  });

  test('cycles light -> dark -> eink themes and removes box-shadow in eink', async ({ page }) => {
    await page.goto('./');
    await page.getByTestId('topbar-menu-btn').click();
    const menu = page.getByTestId('topbar-menu-popover');
    await expect(menu).toBeVisible();

    for (const mode of ['light', 'dark', 'eink'] as const) {
      const btn = menu.getByTestId(`theme-option-${mode}`);
      await btn.click();
      await expect(btn).toHaveAttribute('aria-pressed', 'true');
      await expect
        .poll(() => page.evaluate(() => document.documentElement.dataset.theme))
        .toBe(mode);
      if (mode === 'light') {
        await expect
          .poll(() =>
            page
              .locator('.bento-card')
              .first()
              .evaluate((el) => getComputedStyle(el).boxShadow),
          )
          .not.toBe('none');
      }
    }
    await page.keyboard.press('Escape');

    await expect
      .poll(() =>
        page
          .locator('.bento-card')
          .first()
          .evaluate((el) => getComputedStyle(el).boxShadow),
      )
      .toBe('none');
  });

  test('halts /api/workspace-sync polling cleanly after 404 in static preview', async ({
    page,
  }) => {
    const syncRequests: string[] = [];
    const syncStatuses: number[] = [];

    page.on('request', (req) => {
      if (req.url().includes('/api/workspace-sync')) {
        syncRequests.push(req.url());
      }
    });
    page.on('response', (res) => {
      if (res.url().includes('/api/workspace-sync')) {
        syncStatuses.push(res.status());
      }
    });

    await page.clock.install();
    const firstSyncResponse = page.waitForResponse((res) =>
      res.url().includes('/api/workspace-sync'),
    );
    await page.goto('./');
    await firstSyncResponse;
    await expect(page.getByTestId('new-sheet-btn')).toBeVisible();

    await page.getByTestId('new-sheet-btn').click();
    await page.getByTestId('new-sheet-system-wod').click();
    await page.getByTestId('new-sheet-wod-edition-v5').click();
    await page.getByTestId('new-sheet-name-input').fill('E2E Sync Probe');
    await page.getByTestId('new-sheet-submit-btn').click();

    await page.clock.runFor('05:00');

    expect(syncRequests.length).toBeGreaterThanOrEqual(1);
    expect(syncRequests.length).toBeLessThanOrEqual(3);
    expect(syncStatuses.length).toBeGreaterThanOrEqual(1);
    for (const status of syncStatuses) {
      expect([404, 405]).toContain(status);
    }
  });
});
