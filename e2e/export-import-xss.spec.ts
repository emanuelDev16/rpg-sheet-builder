/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { expect, test } from '@playwright/test';

const XSS_PAYLOAD = '<img src=x onerror="window.__xss=1">';

test.describe('Standalone HTML XSS defense and JSON export/import round-trip', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      if (!localStorage.getItem('grid_sheet_language_v1')) {
        localStorage.setItem('grid_sheet_language_v1', 'en');
      }
    });
  });

  test('neutralizes XSS payloads in standalone HTML export and enforces strict CSP', async ({
    page,
    context,
  }, testInfo) => {
    await page.goto('./');

    await page.getByTestId('new-sheet-btn').click();
    await page.getByTestId('new-sheet-system-wod').click();
    await page.getByTestId('new-sheet-wod-mode-quick').click();
    await page.getByTestId('new-sheet-wod-edition-v5').click();
    await page.getByTestId('new-sheet-name-input').fill(XSS_PAYLOAD);
    await page.getByTestId('new-sheet-submit-btn').click();

    await page.getByTestId('tabnav-relmap-btn').click();
    await page.getByTestId('relmap-add-node-btn').click();
    await page.getByLabel('Name / Label').fill(XSS_PAYLOAD);
    await page.getByTestId('relmap-node-save').click();

    expect(await page.evaluate(() => (window as { __xss?: unknown }).__xss)).toBeUndefined();

    await page.getByTestId('topbar-menu-btn').click();
    await page.getByTestId('topbar-menu-save-btn').click();
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: /EXPORT STANDALONE HTML/i }).click();
    const download = await downloadPromise;
    const htmlPath = testInfo.outputPath('exported-sheet.html');
    await download.saveAs(htmlPath);

    const exportedPage = await context.newPage();
    await exportedPage.goto(pathToFileURL(htmlPath).href);

    expect(
      await exportedPage.evaluate(() => (window as { __xss?: unknown }).__xss),
    ).toBeUndefined();
    await expect(exportedPage.locator('img[onerror]')).toHaveCount(0);

    const cspMeta = exportedPage.locator('meta[http-equiv="Content-Security-Policy"]');
    await expect(cspMeta).toHaveCount(1);
    const cspContent = await cspMeta.getAttribute('content');
    expect(cspContent).toContain("default-src 'none'");
    expect(cspContent).not.toContain('script-src');
    await expect(exportedPage.locator('body')).toContainText(XSS_PAYLOAD);
    await exportedPage.close();
  });

  test('exports JSON and re-imports cleanly without runtime or console errors', async ({
    page,
  }, testInfo) => {
    const pageErrors: string[] = [];
    const consoleErrors: string[] = [];

    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const locUrl = msg.location()?.url ?? '';
        if (!locUrl.includes('/api/')) {
          consoleErrors.push(msg.text());
        }
      }
    });

    await page.goto('./');
    await page.getByTestId('new-sheet-btn').click();
    await page.getByTestId('new-sheet-system-wod').click();
    await page.getByTestId('new-sheet-wod-mode-quick').click();
    await page.getByTestId('new-sheet-wod-edition-v5').click();
    await page.getByTestId('new-sheet-name-input').fill('E2E RoundTrip Kindred');
    await page.getByTestId('new-sheet-submit-btn').click();

    await page.getByTestId('topbar-menu-btn').click();
    await page.getByTestId('topbar-menu-save-btn').click();
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: /DOWNLOAD SHEET \(\.JSON\)/i }).click();
    const download = await downloadPromise;
    const jsonPath = testInfo.outputPath('exported-sheet.json');
    await download.saveAs(jsonPath);

    const parsed = JSON.parse(readFileSync(jsonPath, 'utf8')) as { characterName?: string };
    expect(parsed.characterName).toBe('E2E ROUNDTRIP KINDRED');

    await page.getByRole('button', { name: 'Close modal' }).click();

    await page.getByRole('button', { name: 'EDIT MODE' }).click();
    await page.getByLabel('Character title').fill('E2E MUTATED BEFORE IMPORT');
    await page.getByRole('button', { name: 'PLAY MODE' }).click();
    await expect(page.getByText('E2E MUTATED BEFORE IMPORT', { exact: true })).toBeVisible();

    await page.getByTestId('topbar-menu-btn').click();
    await page.getByTestId('topbar-menu-open-btn').click();

    await page.locator('input[type="file"][accept*="json"]').setInputFiles(jsonPath);

    await expect(page.getByTestId('import-snapshot-banner')).toBeVisible();
    await page.getByRole('button', { name: 'Close modal' }).click();

    await expect(page.getByText('E2E ROUNDTRIP KINDRED', { exact: true })).toBeVisible();
    await expect(page.getByText('E2E MUTATED BEFORE IMPORT', { exact: true })).toHaveCount(0);
    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });
});
