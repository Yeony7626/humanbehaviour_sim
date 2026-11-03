import { defineConfig } from '@playwright/test';
// Non-gate browser checks use the built app and native connector fixture outputs.
const port = 5201;
export default defineConfig({
  testDir: '.', testMatch: 'native-intake.pw.ts', timeout: 120_000, workers: 1, reporter: 'list',
  outputDir: '../node_modules/.native-playwright',
  use: { channel: 'chrome', baseURL: `http://127.0.0.1:${port}`, viewport: { width: 1440, height: 1000 }, trace: 'retain-on-failure' },
  webServer: { command: `node ../../node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port ${port} --strictPort`,
    url: `http://127.0.0.1:${port}`, reuseExistingServer: false, timeout: 120_000, cwd: process.cwd() },
});
