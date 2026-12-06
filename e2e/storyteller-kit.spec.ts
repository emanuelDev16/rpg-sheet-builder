import { expect, type Page, type TestInfo, test } from '@playwright/test';

async function waitForMacroInIdb(page: Page, macroLabel: string): Promise<void> {
  await expect
    .poll(
      async () =>
        page.evaluate(
          async (label) =>
            new Promise<boolean>((resolve) => {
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
                    rows.some((row: { poolMacros?: Array<{ label?: string }> }) =>
                      row?.poolMacros?.some((m) => m?.label === label),
                    ),
                  );
                };
              };
            }),
          macroLabel,
        ),
      { timeout: 10_000 },
    )
    .toBe(true);
}

async function waitForNpcInIdb(page: Page, npcName: string): Promise<void> {
  await expect
    .poll(
      async () =>
        page.evaluate(
          async (target) =>
            new Promise<boolean>((resolve) => {
              const req = indexedDB.open('gridsheet-storyteller-npcs-db');
              req.onerror = () => resolve(false);
              req.onsuccess = () => {
                const db = req.result;
                if (!db.objectStoreNames.contains('npcs')) {
                  db.close();
                  resolve(false);
                  return;
                }
                const tx = db.transaction('npcs', 'readonly');
                const getAll = tx.objectStore('npcs').getAll();
                getAll.onerror = () => {
                  db.close();
                  resolve(false);
                };
                getAll.onsuccess = () => {
                  const rows = Array.isArray(getAll.result) ? getAll.result : [];
                  db.close();
                  resolve(rows.some((row: { name?: string }) => row?.name === target));
                };
              };
            }),
          npcName,
        ),
      { timeout: 10_000 },
    )
    .toBe(true);
}

async function waitForHiddenVttTokenInIdb(page: Page, tokenName: string): Promise<void> {
  await expect
    .poll(
      async () =>
        page.evaluate(
          async (target) =>
            new Promise<boolean>((resolve) => {
              const req = indexedDB.open('gridsheet-vtt-db');
              req.onerror = () => resolve(false);
              req.onsuccess = () => {
                const db = req.result;
                if (!db.objectStoreNames.contains('scenes')) {
                  db.close();
                  resolve(false);
                  return;
                }
                const tx = db.transaction('scenes', 'readonly');
                const get = tx.objectStore('scenes').get('solo-active');
                get.onerror = () => {
                  db.close();
                  resolve(false);
                };
                get.onsuccess = () => {
                  const scene = get.result as { tokens?: Array<{ name?: string; isHidden?: boolean }> } | undefined;
                  db.close();
                  resolve(Boolean(scene?.tokens?.some((t) => t?.name === target && t?.isHidden === true)));
                };
              };
            }),
          tokenName,
        ),
      { timeout: 10_000 },
    )
    .toBe(true);
}

async function openRollSidebar(page: Page, testInfo: TestInfo) {
  const isMobile = testInfo.project.name === 'chromium-mobile';
  if (isMobile) {
    const drawer = page.getByTestId('mobile-sidebar-drawer');
    if (!(await drawer.isVisible())) {
      await page.getByTestId('mobile-drawer-fab').click();
    }
    return drawer;
  }
  return page.locator('aside');
}

async function closeMobileSidebarIfOpen(page: Page, testInfo: TestInfo) {
  if (testInfo.project.name === 'chromium-mobile') {
    const closeBtn = page.getByTestId('mobile-drawer-close');
    if (await closeBtn.isVisible()) {
      await closeBtn.click();
    }
  }
}

test.describe('Storyteller Kit: Favorite Macros, End of Session, and GM NPC Kit', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      if (!localStorage.getItem('grid_sheet_language_v1')) {
        localStorage.setItem('grid_sheet_language_v1', 'en');
      }
    });
  });

  test('persists Favorite Pool Macro, runs V5 End of Session, spawns/rolls NPC, and bridges to VTT across reloads', async ({
    page,
  }, testInfo) => {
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

    // 1. Create WoD V5 sheet & save a Favorite Macro in WodPoolComposer
    await page.getByTestId('home-create-wod-v5').click();
    await page.getByTestId('home-wod-mode-quick').click();
    await page.getByTestId('home-wod-name-input').fill('E2E Storyteller Kindred');
    await page.getByTestId('home-wod-submit-btn').click();

    let sidebar = await openRollSidebar(page, testInfo);
    await sidebar.getByTestId('wod-pool-composer-toggle').click();
    await sidebar.getByTestId('wod-macro-save-toggle').click();
    await sidebar.getByTestId('wod-macro-label-input').fill('Hunt Bite');
    await sidebar.getByTestId('wod-macro-save-confirm').click();
    await expect(sidebar.getByText('Hunt Bite')).toBeVisible();

    await waitForMacroInIdb(page, 'Hunt Bite');

    captureRuntimeErrors = false;
    const macroReloadProbe = page
      .waitForResponse((res) => res.url().includes('/api/workspace-sync'), { timeout: 10_000 })
      .catch(() => null);
    await page.reload();
    await macroReloadProbe;
    await page.waitForLoadState('networkidle');
    captureRuntimeErrors = true;

    await page.getByRole('button', { name: 'Open E2E Storyteller Kindred' }).click();
    sidebar = await openRollSidebar(page, testInfo);
    await sidebar.getByTestId('wod-pool-composer-toggle').click();
    await expect(sidebar.getByText('Hunt Bite')).toBeVisible();

    // 2. End of Session modal & XP award
    await sidebar.getByTestId('wod-end-session-btn').click();
    await expect(page.getByTestId('wod-end-session-dialog')).toBeVisible();
    await page.getByTestId('end-session-xp-inc').click();
    await expect(page.getByTestId('end-session-xp-value')).toHaveText('2');
    await page.getByTestId('end-session-confirm-btn').click();
    await expect(page.getByTestId('wod-end-session-dialog')).toHaveCount(0);
    await expect(page.getByText(/\+2 XP/)).toBeVisible();

    // 3. Open // GM_KIT, spawn starter NPC, trigger Physical roll, send to VTT, and persist across reload
    await closeMobileSidebarIfOpen(page, testInfo);
    await page.getByTestId('topbar-storyteller-btn').click();
    await expect(page.getByTestId('storyteller-npc-view')).toBeVisible();

    await page.getByTestId('gm-spawn-vampire_neonate').click();
    await expect(page.getByRole('heading', { name: 'Vampire Neonate' })).toBeVisible();
    await page.locator('[data-testid^="npc-roll-physical-"]').first().click();
    await expect(page.getByTestId('gm-npc-status')).toContainText('Vampire Neonate');

    await page.locator('[data-testid^="npc-send-vtt-"]').first().click();
    await expect(page.getByTestId('gm-npc-status')).toContainText('sent hidden to VTT');
    await waitForHiddenVttTokenInIdb(page, 'Vampire Neonate');

    await page.getByTestId('gm-npc-back-btn').click();
    sidebar = await openRollSidebar(page, testInfo);
    await expect(sidebar.getByTestId('latest-roll-log-entry')).toContainText('Vampire Neonate');

    await closeMobileSidebarIfOpen(page, testInfo);
    await page.getByTestId('topbar-storyteller-btn').click();
    await waitForNpcInIdb(page, 'Vampire Neonate');

    captureRuntimeErrors = false;
    const npcReloadProbe = page
      .waitForResponse((res) => res.url().includes('/api/workspace-sync'), { timeout: 10_000 })
      .catch(() => null);
    await page.reload();
    await npcReloadProbe;
    await page.waitForLoadState('networkidle');
    captureRuntimeErrors = true;

    await page.getByTestId('topbar-storyteller-btn').click();
    await expect(page.getByTestId('storyteller-npc-view')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Vampire Neonate' })).toBeVisible();

    expect(pageErrors).toEqual([]);
    expect(failedRequests).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(httpErrors).toEqual([]);
  });
});
