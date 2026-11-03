import { defineConfig } from '@playwright/test';

// Intake regression checks are independent from the phase gate and its fixtures.
const PORT = 5198;
export default defineConfig({
  testDir: 'test',
  testMatch: 'pdf-intake.pw.ts',
  timeout: 120_000,
  workers: 1,
  reporter: 'list',
  outputDir: 'node_modules/.pdf-playwright',
  use: {
    channel: 'chrome',
    baseURL: `http://localhost:${PORT}`,
    viewport: { width: 1440, height: 1000 },
    deviceScaleFactor: 1,
    trace: 'retain-on-failure',
  },
  webServer: {
    command: `node ../../node_modules/vite/bin/vite.js --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
