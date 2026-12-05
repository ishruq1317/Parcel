import { defineConfig, devices } from '@playwright/test'

try {
  process.loadEnvFile('.env.e2e.local')
} catch {
  // No local stack: only the smoke tests against LIVE_URL can run.
}

// LIVE_URL=https://… npm run test:smoke runs the smoke tests against the deployed site.
const live = process.env.LIVE_URL
const port = 4173

export default defineConfig({
  testDir: 'tests/e2e',
  testMatch: live ? /smoke\.spec\.ts/ : /.*\.spec\.ts/,
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  timeout: 45_000,
  use: {
    baseURL: live ?? `http://127.0.0.1:${port}`,
    locale: 'en-GB',
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: live
    ? undefined
    : {
        command: `npm run build:e2e && npx vite preview --port ${port} --strictPort --host 127.0.0.1`,
        url: `http://127.0.0.1:${port}`,
        reuseExistingServer: !process.env.CI,
        timeout: 180_000,
      },
})
