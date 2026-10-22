// UX loop 1 (R1f) — Playwright config of the perf smoke test (not a gate: the gate config is playwright.config.ts).
// Run: `npm run test:perf -w packages/ui`. Uses the installed Google Chrome (`channel: 'chrome'`); no browser download.
import { defineConfig } from '@playwright/test';

const PORT = 5198;

export default defineConfig({
  testDir: 'test',
  testMatch: 'perf-*.pw.ts',
  timeout: 600_000,
  workers: 1,
  reporter: 'list',
  outputDir: 'node_modules/.perf-playwright',
  use: {
    channel: 'chrome',
    baseURL: `http://localhost:${PORT}`,
    viewport: { width: 1600, height: 1000 },
  },
  webServer: {
    command: `npx vite --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
