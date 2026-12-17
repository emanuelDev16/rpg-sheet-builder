import { expect, type Page, test } from '@playwright/test';

interface E2eVttWorkspace {
  activeSceneId?: string;
  scenes?: Array<{
    id?: string;
    name?: string;
    tokens?: Array<{ name?: string; conditions?: string[] }>;
  }>;
}

async function readVttWorkspaceFromIdb(page: Page): Promise<E2eVttWorkspace | null> {
  return page.evaluate(
    () =>
      new Promise<E2eVttWorkspace | null>((resolve) => {
        const req = indexedDB.open('gridsheet-vtt-db');
        req.onerror = () => resolve(null);
        req.onsuccess = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains('scenes')) {
            db.close();
            resolve(null);
            return;
          }
          const tx = db.transaction('scenes', 'readonly');
          const get = tx.objectStore('scenes').get('solo-active');
          get.onerror = () => {
            db.close();
            resolve(null);
          };
          get.onsuccess = () => {
            const raw = get.result as E2eVttWorkspace | undefined;
            db.close();
            resolve(raw && typeof raw === 'object' ? raw : null);
          };
        };
      }),
  );
}

async function waitForPageReady(page: Page, isReload = false): Promise<void> {
  const syncProbe = page
    .waitForResponse((res) => res.url().includes('/api/workspace-sync'), { timeout: 10_000 })
    .catch(() => null);
  if (isReload) await page.reload();
  else await page.goto('./');
  await syncProbe;
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 100)));
}

test.describe('VTT v5.2 table QoL: multi-scene isolation, conditions, ruler shortcuts, and eink', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      if (!localStorage.getItem('grid_sheet_language_v1')) {
        localStorage.setItem('grid_sheet_language_v1', 'en');
      }
    });
  });

  test('persists multi-scene workspace and token conditions, measures with R/Escape ruler, and switches to eink', async ({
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
      if (captureRuntimeErrors && msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('response', (res) => {
      if (captureRuntimeErrors && res.status() >= 400) {
        httpErrors.push({ url: res.url(), status: res.status() });
      }
    });

    await waitForPageReady(page, false);
    captureRuntimeErrors = true;

    await page.getByTestId('topbar-vtt-btn').click();
    await expect(page.getByTestId('vtt-board-view')).toBeVisible();
    await expect(page.getByTestId('vtt-sync-badge')).toHaveText('LOCAL (OFFLINE)');

    // Flow 1: create Scene 2 ("Tavern Basement"), spawn token, verify isolation from Scene 1
    await page.getByTestId('vtt-scene-trigger').click();
    await expect(page.getByTestId('vtt-scene-popover')).toBeVisible();
    await page.getByTestId('vtt-scene-create-btn').click();
    await page.getByRole('button', { name: 'Rename Scene 2' }).click();
    await page.getByTestId('vtt-scene-rename-input').fill('Tavern Basement');
    await page.getByTestId('vtt-scene-rename-save').click();
    await expect(page.getByTestId('vtt-scene-trigger')).toContainText('Tavern Basement');
    await page.locator('.vtt-scene-item', { hasText: 'Tavern Basement' }).click();

    await page.getByLabel('NPC Name').fill('Cellar Ghoul');
    await page.getByLabel('NPC Max HP').fill('12');
    await page.getByTestId('vtt-spawn-npc-btn').click();
    await expect(page.locator('.vtt-token-row', { hasText: 'Cellar Ghoul' })).toBeVisible();

    await page.getByTestId('vtt-scene-trigger').click();
    await page.getByTestId('vtt-scene-item-scene-1').click();
    await expect(page.getByTestId('vtt-scene-trigger')).toContainText('Battlemap');
    await expect(page.locator('.vtt-token-row', { hasText: 'Cellar Ghoul' })).toHaveCount(0);
    await expect(page.getByText('No tokens on board yet.')).toBeVisible();

    await page.getByTestId('vtt-scene-trigger').click();
    await page.locator('.vtt-scene-item', { hasText: 'Tavern Basement' }).click();
    await expect(page.locator('.vtt-token-row', { hasText: 'Cellar Ghoul' })).toBeVisible();

    await expect
      .poll(
        async () => {
          const ws = await readVttWorkspaceFromIdb(page);
          const active = ws?.scenes?.find((s) => s.id === ws.activeSceneId);
          return Boolean(
            ws?.scenes?.length === 2
              && active?.name === 'Tavern Basement'
              && active?.tokens?.some((t) => t.name === 'Cellar Ghoul'),
          );
        },
        { timeout: 10_000 },
      )
      .toBe(true);

    captureRuntimeErrors = false;
    await waitForPageReady(page, true);
    captureRuntimeErrors = true;

    await page.getByTestId('topbar-vtt-btn').click();
    await expect(page.getByTestId('vtt-board-view')).toBeVisible();
    await expect(page.getByTestId('vtt-scene-trigger')).toContainText('Tavern Basement');
    await page.getByTestId('vtt-scene-trigger').click();
    await expect(page.getByText('SCENES (2)')).toBeVisible();
    await expect(page.locator('.vtt-scene-item', { hasText: 'Battlemap' })).toBeVisible();
    await expect(page.locator('.vtt-scene-item', { hasText: 'Tavern Basement' })).toBeVisible();
    await page.locator('.vtt-scene-item', { hasText: 'Tavern Basement' }).click();
    await expect(page.locator('.vtt-token-row', { hasText: 'Cellar Ghoul' })).toBeVisible();

    // Flow 2: select token, toggle Impaired + Prone, reload and assert persistence
    await page.locator('.vtt-token-row', { hasText: 'Cellar Ghoul' }).click();
    await page.getByTestId('vtt-cond-btn-impaired').click();
    await page.getByTestId('vtt-cond-btn-prone').click();
    await expect(page.getByTestId('vtt-cond-btn-impaired')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('vtt-cond-btn-prone')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('vtt-cond-counter')).toContainText('CONDITIONS (2/8)');

    await expect
      .poll(
        async () => {
          const ws = await readVttWorkspaceFromIdb(page);
          const active = ws?.scenes?.find((s) => s.id === ws.activeSceneId);
          const tok = active?.tokens?.find((t) => t.name === 'Cellar Ghoul');
          return Boolean(tok?.conditions?.includes('impaired') && tok?.conditions?.includes('prone'));
        },
        { timeout: 10_000 },
      )
      .toBe(true);

    captureRuntimeErrors = false;
    await waitForPageReady(page, true);
    captureRuntimeErrors = true;

    await page.getByTestId('topbar-vtt-btn').click();
    await expect(page.getByTestId('vtt-board-view')).toBeVisible();
    await page.locator('.vtt-token-row', { hasText: 'Cellar Ghoul' }).click();
    await expect(page.getByTestId('vtt-cond-btn-impaired')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('vtt-cond-btn-prone')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('vtt-cond-counter')).toContainText('CONDITIONS (2/8)');

    // Flow 3: R shortcut -> drag ruler -> Escape -> eink theme -> zero errors
    await page.keyboard.press('r');
    await expect(page.getByTestId('vtt-tool-ruler')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('vtt-ruler-snap-group')).toBeVisible();

    const canvas = page.getByTestId('vtt-canvas');
    await canvas.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'center' }));
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    const startX = box!.x + Math.round(box!.width * 0.2);
    const startY = box!.y + Math.round(box!.height * 0.5);
    const endX = box!.x + Math.round(box!.width * 0.8);
    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(endX, startY, { steps: 6 });
    await page.mouse.up();
    await expect(page.getByTestId('vtt-ruler-readout')).toBeVisible();
    await expect(page.getByTestId('vtt-ruler-readout')).toContainText('ft');

    await page.keyboard.press('Escape');
    await expect(page.getByTestId('vtt-ruler-readout')).toHaveCount(0);
    await expect(page.getByTestId('vtt-tool-select')).toHaveAttribute('aria-pressed', 'true');

    await page.getByTestId('topbar-menu-btn').click();
    const einkBtn = page.getByTestId('topbar-menu-popover').getByTestId('theme-option-eink');
    await einkBtn.click();
    await expect(einkBtn).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => page.evaluate(() => document.documentElement.dataset.theme)).toBe('eink');
    await expect
      .poll(() => page.locator('.vtt-toolbar').evaluate((el) => getComputedStyle(el).boxShadow))
      .toBe('none');

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
    expect(failedRequests).toEqual([]);
    expect(httpErrors).toEqual([]);
  });
});
