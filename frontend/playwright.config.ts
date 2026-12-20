import { defineConfig } from '@playwright/test';

const PORT = 5056;

// E2E tests run against the PRODUCTION build (npm run build first), served by a tiny static server,
// in the locally installed Chrome (no browser download needed).
export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  globalSetup: './e2e/global-setup.ts',
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    channel: 'chrome',
    headless: true,
  },
  webServer: {
    command: `node scripts/serve-static.cjs build ${PORT}`,
    url: `http://127.0.0.1:${PORT}`,
    reuseExistingServer: false,
  },
});
