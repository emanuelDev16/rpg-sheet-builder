import { expect, type Page, test } from '@playwright/test';

async function waitForRelNodeInIdb(page: Page, expectedLabel: string): Promise<void> {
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
                  rows.some((row: { relationshipMap?: { nodes?: Array<{ label?: string }> } }) =>
                    row?.relationshipMap?.nodes?.some((n) => n?.label === target),
                  ),
                );
              };
            };
          });
        }, expectedLabel),
      { timeout: 10_000 },
    )
    .toBe(true);
}

test.describe('Multi-system flows and WoD Relationship Map', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      if (!localStorage.getItem('grid_sheet_language_v1')) {
        localStorage.setItem('grid_sheet_language_v1', 'en');
      }
    });
    await page.goto('./');
  });

  test('seeds and adds a Relationship Map node, toggles Graph <-> List, and persists after reload', async ({
    page,
  }) => {
    await page.getByTestId('new-sheet-btn').click();
    await page.getByTestId('new-sheet-system-wod').click();
    await page.getByTestId('new-sheet-wod-mode-quick').click();
    await page.getByTestId('new-sheet-wod-edition-v5').click();
    await page.getByTestId('new-sheet-name-input').fill('E2E RelMap Kindred');
    await page.getByTestId('new-sheet-submit-btn').click();

    await page.getByTestId('tabnav-relmap-btn').click();
    await expect(page.getByTestId('wod-relmap-view')).toBeVisible();

    await page.getByTestId('relmap-seed-btn').click();
    await page.getByTestId('relmap-add-node-btn').click();
    await expect(page.getByTestId('relmap-node-form')).toBeVisible();
    await page.getByLabel('Name / Label').fill('E2E Rel Node');
    await page.getByTestId('relmap-node-save').click();

    const graphBtn = page.getByTestId('relmap-mode-graph');
    const listBtn = page.getByTestId('relmap-mode-list');

    await graphBtn.click();
    await expect(graphBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(listBtn).toHaveAttribute('aria-pressed', 'false');

    await listBtn.click();
    await expect(listBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(graphBtn).toHaveAttribute('aria-pressed', 'false');
    const relMapView = page.getByTestId('wod-relmap-view');
    await expect(relMapView.getByText('E2E RELMAP KINDRED')).toBeVisible();
    await expect(relMapView.getByText('E2E Rel Node')).toBeVisible();

    await waitForRelNodeInIdb(page, 'E2E Rel Node');

    await page.reload();
    await page.getByRole('button', { name: 'Open E2E RelMap Kindred' }).click();
    await page.getByTestId('tabnav-relmap-btn').click();
    await page.getByTestId('relmap-mode-list').click();
    await expect(relMapView.getByText('E2E RELMAP KINDRED')).toBeVisible();
    await expect(relMapView.getByText('E2E Rel Node')).toBeVisible();
  });

  for (const sys of [
    { id: 'DND5E', rollExpr: '1d20' },
    { id: 'CYBERPUNK', rollExpr: '1d10' },
  ] as const) {
    test(`${sys.id} hides WoD Relationship Map and logs quick roll in RollLogSidebar`, async ({
      page,
    }, testInfo) => {
      await page.getByTestId('new-sheet-btn').click();
      await page.getByTestId(`new-sheet-system-${sys.id.toLowerCase()}`).click();
      await page.getByTestId('new-sheet-submit-btn').click();
      await expect(page.getByTestId('tabnav-relmap-btn')).toHaveCount(0);

      const isMobile = testInfo.project.name === 'chromium-mobile';
      if (isMobile) {
        await page.getByTestId('mobile-drawer-fab').click();
      }

      const rollScope = isMobile ? page.getByTestId('mobile-sidebar-drawer') : page;
      const quickInput = rollScope.getByLabel('Quick dice expression');
      await expect(quickInput).toBeVisible();
      await quickInput.fill(sys.rollExpr);
      await quickInput.press('Enter');

      await expect(rollScope.getByTestId('latest-roll-log-entry')).toBeVisible();
    });
  }
});
