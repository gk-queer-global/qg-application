import { defineConfig, devices } from '@playwright/test';

/**
 * Browser end-to-end tests (CI only: browser downloads are not available in
 * every environment). Starts the production build under `wrangler dev` with
 * a fresh local D1 and a fixed ADMIN_TOKEN, then drives Chromium.
 */
const PORT = Number(process.env['PLAYWRIGHT_PORT'] ?? 8788);
export const PLAYWRIGHT_ADMIN_TOKEN = 'playwright-admin-token-0123456789';

export default defineConfig({
  testDir: 'test/browser',
  fullyParallel: false,
  forbidOnly: Boolean(process.env['CI']),
  retries: process.env['CI'] ? 1 : 0,
  reporter: process.env['CI'] ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: { baseURL: `http://localhost:${PORT}`, trace: 'retain-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: `npm run build && rm -rf .wrangler/playwright && wrangler d1 migrations apply DB --local --persist-to .wrangler/playwright && wrangler dev --port ${PORT} --persist-to .wrangler/playwright --var ADMIN_TOKEN:${PLAYWRIGHT_ADMIN_TOKEN}`,
    url: `http://localhost:${PORT}/health`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: { CI: 'true', WRANGLER_SEND_METRICS: 'false' },
  },
});
