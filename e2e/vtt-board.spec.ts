import { expect, type Page, test } from '@playwright/test';

async function waitForVttSceneInIdb(
  page: Page,
  tokenName: string,
  expectedCoordsText: string,
  initActorName: string,
): Promise<void> {
  await expect
    .poll(
      async () =>
        page.evaluate(
          async ({ tokName, coordsText, actor }) =>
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
                  const scene = get.result as {
                    tokens?: Array<{ name?: string; x?: number; y?: number }>;
                    initiative?: Array<{ name?: string }>;
                  } | undefined;
                  db.close();
                  if (!scene || !Array.isArray(scene.tokens) || !Array.isArray(scene.initiative)) {
                    resolve(false);
                    return;
                  }
                  const tok = scene.tokens.find((t) => t?.name === tokName);
                  const hasInit = scene.initiative.some((e) => e?.name === actor);
                  const matchCoords = tok
                    ? coordsText.includes(`${Math.round(tok.x ?? 0)}, ${Math.round(tok.y ?? 0)}`)
                    : false;
                  resolve(Boolean(tok && hasInit && matchCoords));
                };
              };
            }),
          { tokName: tokenName, coordsText: expectedCoordsText, actor: initActorName },
        ),
      { timeout: 10_000 },
    )
    .toBe(true);
}

test.describe('GridSheet 2D VTT board, IndexedDB persistence, and eink theme', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      if (!localStorage.getItem('grid_sheet_language_v1')) {
        localStorage.setItem('grid_sheet_language_v1', 'en');
      }
    });
  });

  test('spawns token, nudges, tracks initiative, persists across reload, and switches to eink cleanly', async ({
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
    await expect(page.getByTestId('vtt-sync-badge')).toHaveText('LOCAL (OFFLINE)');

    await page.getByLabel('NPC Name').fill('Ghoul Guard');
    await page.getByLabel('NPC Max HP').fill('15');
    await page.getByTestId('vtt-spawn-npc-btn').click();
    await expect(page.getByRole('button', { name: /Ghoul Guard/ })).toBeVisible();

    const coordsBefore = (await page.getByTestId('vtt-token-coords').textContent()) ?? '';
    await page.getByTestId('vtt-nudge-right').click();
    await page.getByTestId('vtt-nudge-down').click();
    const coordsAfter = (await page.getByTestId('vtt-token-coords').textContent()) ?? '';
    expect(coordsAfter).not.toBe(coordsBefore);

    await page.getByLabel('Actor').fill('Ghoul Guard');
    await page.getByLabel('Initiative', { exact: true }).fill('17');
    await page.getByTestId('vtt-init-add-btn').click();
    await expect(page.getByTestId('vtt-init-row-0')).toContainText('17 · Ghoul Guard');

    await waitForVttSceneInIdb(page, 'Ghoul Guard', coordsAfter, 'Ghoul Guard');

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

    const tokenRow = page.locator('.vtt-token-row', { hasText: 'Ghoul Guard' });
    await expect(tokenRow).toBeVisible();
    await tokenRow.click();
    await expect(page.getByTestId('vtt-token-coords')).toHaveText(coordsAfter);
    await expect(page.getByTestId('vtt-init-row-0')).toContainText('17 · Ghoul Guard');

    const einkBtn = page.getByRole('banner').getByTestId('theme-option-eink');
    await einkBtn.click();
    await expect(einkBtn).toHaveAttribute('aria-pressed', 'true');
    await expect
      .poll(() => page.evaluate(() => document.documentElement.dataset.theme))
      .toBe('eink');
    await expect
      .poll(() => page.locator('.vtt-toolbar').evaluate((el) => getComputedStyle(el).boxShadow))
      .toBe('none');

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
    expect(failedRequests).toEqual([]);
    expect(httpErrors).toEqual([]);
  });
});
