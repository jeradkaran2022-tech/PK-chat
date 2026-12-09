import fs from 'node:fs';
import { defineConfig, devices } from '@playwright/test';

const APP_URL = process.env.APP_URL || 'http://localhost:3000';

const CONTAINER_CHROMIUM_PATH =
  '/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell';

const resolvedExecutablePath =
  process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ||
  (fs.existsSync(CONTAINER_CHROMIUM_PATH) ? CONTAINER_CHROMIUM_PATH : undefined);

export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.ts',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  timeout: 45_000,
  expect: {
    timeout: 10_000,
  },
  reporter: [['list']],
  use: {
    baseURL: APP_URL,
    trace: 'on-first-retry',
    headless: true,
    launchOptions: {
      ...(resolvedExecutablePath ? { executablePath: resolvedExecutablePath } : {}),
      args: [
        '--use-fake-ui-for-media-stream',
        '--use-fake-device-for-media-stream',
        '--autoplay-policy=no-user-gesture-required',
        '--no-sandbox',
      ],
    },
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Pixel 7'],
        viewport: { width: 412, height: 915 },
      },
    },
  ],
});
