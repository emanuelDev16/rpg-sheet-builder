/// <reference types="node" />
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: 'http://127.0.0.1:4173/rpg-sheet-builder/',
    trace: 'on-first-retry',
    serviceWorkers: 'block',
    locale: 'en-US',
  },
  projects: [
    {
      name: 'chromium-desktop',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 800 },
      },
    },
    {
      name: 'chromium-mobile',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
      },
    },
  ],
  webServer: {
    command:
      'npx vite build --base=/rpg-sheet-builder/ && npx vite preview --host 127.0.0.1 --port 4173 --base=/rpg-sheet-builder/',
    url: 'http://127.0.0.1:4173/rpg-sheet-builder/',
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
});
